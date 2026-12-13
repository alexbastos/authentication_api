import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../../app.js";
import { ConfigSnapshotService } from "../../../application/services/config-snapshot.service.js";
import {
	ApplicationConfigHistoryUseCase,
	CreateApplicationConfigUseCase,
	GetApplicationConfigUseCase,
	ListApplicationConfigsUseCase,
	UpdateApplicationConfigUseCase,
	type ApplicationConfigDeps,
} from "../../../application/use-cases/admin/manage-application-config.use-case.js";
import type { AuditInput } from "../../../application/ports/admin-config.repository.port.js";
import type { ApplicationContext } from "../../../application/ports/application-registry.port.js";
import type { AdminAuditEvent, ApplicationConfig, ApplicationConfigPatch, NewApplicationConfig } from "../../../domain/entities/index.js";
import { ConfigAlreadyExistsError, ConfigNotFoundError, VersionConflictError } from "../../../domain/errors/domain-errors.js";
import { EnvApplicationRegistry } from "../../../infrastructure/config/env-application-registry.js";
import { LayeredApplicationRegistry } from "../../../infrastructure/config/layered-application-registry.js";
import { PreviewApplicationEmailUseCase } from "../../../application/use-cases/admin/preview-application-email.use-case.js";
import { TemplateEmailPreviewRenderer } from "../../../infrastructure/email/template-email-preview.renderer.js";
import { AdminApplicationController } from "../controllers/admin-application.controller.js";
import { createMfaRequiredMiddleware } from "../middlewares/mfa-required.middleware.js";

const BASE = "/authentication_api/api/v1/admin/applications";
let app: FastifyInstance;
let claims: Record<string, unknown> = {};
let rows: Map<string, ApplicationConfig>;
let events: Array<AdminAuditEvent>;
let registry: LayeredApplicationRegistry;

const fakeRepo = {
	listApplications: async () => [...rows.values()],
	listProducts: async () => [],
	getApplication: async (id: string) => rows.get(id) ?? null,
	createApplication: async (cfg: NewApplicationConfig, audit: AuditInput) => {
		if (rows.has(cfg.applicationId)) throw new ConfigAlreadyExistsError("application", cfg.applicationId);
		const row = { ...cfg, clientAppId: cfg.clientAppId ?? null, logoUrl: cfg.logoUrl ?? null, version: 1, createdAt: new Date(), updatedAt: new Date(), updatedBy: audit.actorId };
		rows.set(cfg.applicationId, row);
		events.push({ id: String(events.length), actorId: audit.actorId, action: audit.action, targetType: "application", targetId: cfg.applicationId, changes: audit.changes, createdAt: new Date() });
		return row;
	},
	updateApplication: async (id: string, expected: number, patch: ApplicationConfigPatch, audit: AuditInput) => {
		const cur = rows.get(id);
		if (!cur) throw new ConfigNotFoundError("application", id);
		if (cur.version !== expected) throw new VersionConflictError();
		const row = { ...cur, ...patch, version: cur.version + 1, updatedBy: audit.actorId };
		rows.set(id, row);
		events.unshift({ id: String(events.length), actorId: audit.actorId, action: audit.action, targetType: "application", targetId: id, changes: audit.changes, createdAt: new Date() });
		return row;
	},
	listAuditEvents: async (_t: string, id: string, limit: number) => events.filter((e) => e.targetId === id).slice(0, limit),
};

const validBody = {
	applicationId: "captagov",
	appUrl: "https://captagov.example.com",
	productName: "CaptaGov",
	fromAddress: "no-reply@captagov.example.com",
	products: ["vetorthoplan"],
};

beforeAll(async () => {
	const unused = new Proxy({}, { get: () => vi.fn() });
	const snapshot = new ConfigSnapshotService(fakeRepo as never, { error: () => undefined }, { enabled: true });
	registry = new LayeredApplicationRegistry(
		snapshot,
		new EnvApplicationRegistry({
			applications: { envonly: { appUrl: "https://env.example.com", productName: "Env" } },
			legacyAppUrls: {},
			defaultAppUrl: "https://default.example.com",
			defaultFromAddress: "d@example.com",
			defaultProductName: "Default",
		}),
	);
	const envRegistry = new EnvApplicationRegistry({
		applications: { envonly: { appUrl: "https://env.example.com", productName: "Env" } },
		legacyAppUrls: {},
		defaultAppUrl: "https://default.example.com",
		defaultFromAddress: "d@example.com",
		defaultProductName: "Default",
	});
	const deps: ApplicationConfigDeps = {
		repo: fakeRepo as never,
		clientApps: { findById: async (id: string) => (id === "ca1" || id === "ca2" ? ({ id } as never) : null) },
		validation: { production: false, allowedSenderDomains: [], productExists: (id) => id === "vetorthoplan" },
		envApplications: () => [envRegistry.resolve("envonly") as ApplicationContext],
		refreshSnapshot: () => snapshot.refresh(),
	};
	const controller = new AdminApplicationController(
		new ListApplicationConfigsUseCase(deps),
		new GetApplicationConfigUseCase(deps),
		new CreateApplicationConfigUseCase(deps),
		new UpdateApplicationConfigUseCase(deps),
		new ApplicationConfigHistoryUseCase(deps),
		new PreviewApplicationEmailUseCase({
			repo: fakeRepo as never,
			registry,
			validation: deps.validation,
			renderer: new TemplateEmailPreviewRenderer(),
		}),
	);
	const authMiddleware = vi.fn(async (request) => {
		request.user = { sub: "admin-1", email: "a@example.com", ...claims };
	});
	app = await buildApp(
		{ LOG_LEVEL: "fatal", NODE_ENV: "test", CORS_ORIGIN: "*", RATE_LIMIT_MAX: 100, RATE_LIMIT_WINDOW_MS: 60_000, AVATAR_MAX_SIZE_MB: 5 } as never,
		{
			redis: { getClient: () => ({ ping: async () => { throw new Error("off"); } }) },
			authController: unused,
			userController: unused,
			clientAppController: unused,
			adminApplicationController: controller,
			sessionController: unused,
			organizationController: unused,
			rbacController: unused,
			webhookController: unused,
			oauthController: unused,
			mfaController: unused,
			onboardingController: unused,
			authMiddleware,
			mfaRequiredMiddleware: createMfaRequiredMiddleware({ required: true }),
			orgRepository: unused,
		} as never,
	);
	await app.ready();
});

afterAll(async () => {
	await app.close();
});

beforeEach(() => {
	rows = new Map();
	events = [];
	claims = { role: "ADMIN", amr: ["pwd", "mfa"] };
});

const create = (body: object = validBody) => app.inject({ method: "POST", url: BASE, payload: body });
const patch = (id: string, body: object, ifMatch?: string) =>
	app.inject({ method: "PATCH", url: `${BASE}/${id}`, payload: body, headers: ifMatch ? { "if-match": ifMatch } : {} });

describe("admin applications API", () => {
	it("create_returns_201_with_etag", async () => {
		const res = await create();
		expect(res.statusCode).toBe(201);
		expect(res.headers.etag).toBe('"1"');
		expect(res.json().version).toBe(1);
		expect(events[0]?.action).toBe("application.created");
		expect(events[0]?.actorId).toBe("admin-1");
	});

	it("from_address_255_chars_400_not_500", async () => {
		const long = `${"a".repeat(255 - "@example.com".length)}@example.com`;
		expect(long).toHaveLength(255);
		const res = await create({ ...validBody, fromAddress: long });
		expect(res.statusCode).toBe(400);
	});

	it("create_duplicate_409", async () => {
		await create();
		const res = await create();
		expect(res.statusCode).toBe(409);
		expect(res.json().code).toBe("APPLICATION_ALREADY_EXISTS");
	});

	it("create_rejects_unknown_product_and_credentialed_url_without_echo", async () => {
		const res = await create({ ...validBody, appUrl: "https://u:topsecret@x.example.com", products: ["nope"] });
		expect(res.statusCode).toBe(400);
		expect(res.json().code).toBe("INVALID_APPLICATION_CONFIG");
		expect(res.body).not.toContain("topsecret");
	});

	it("unknown_client_app_400 and already-linked_400", async () => {
		expect((await create({ ...validBody, clientAppId: "missing" })).json().code).toBe("INVALID_APPLICATION_CONFIG");
		expect((await create({ ...validBody, clientAppId: "ca1" })).statusCode).toBe(201);
		const res = await create({ ...validBody, applicationId: "other", clientAppId: "ca1" });
		expect(res.statusCode).toBe(400);
		expect(res.json().code).toBe("INVALID_APPLICATION_CONFIG");
	});

	it("patch_without_if_match_428 (also malformed)", async () => {
		await create();
		for (const header of [undefined, "abc", "*", '"1","2"']) {
			const res = await patch("captagov", { productName: "X" }, header);
			expect(res.statusCode).toBe(428);
			expect(res.json().code).toBe("PRECONDITION_REQUIRED");
		}
	});

	it("patch_stale_version_412", async () => {
		await create();
		await patch("captagov", { productName: "A" }, '"1"');
		const res = await patch("captagov", { productName: "B" }, '"1"');
		expect(res.statusCode).toBe(412);
		expect(res.json().code).toBe("VERSION_CONFLICT");
		expect(rows.get("captagov")?.productName).toBe("A");
	});

	it("patch_ok_returns_new_etag_and_resolver_sees_change", async () => {
		await create();
		const res = await patch("captagov", { productName: "Renamed" }, 'W/"1"');
		expect(res.statusCode).toBe(200);
		expect(res.headers.etag).toBe('"2"');
		expect(res.json().version).toBe(2);
		expect(registry.resolve("captagov")?.productName).toBe("Renamed");
	});

	it("patch_env_only_app_404", async () => {
		const res = await patch("envonly", { productName: "X" }, '"1"');
		expect(res.statusCode).toBe(404);
		expect(res.json().code).toBe("APPLICATION_NOT_FOUND");
	});

	it("patch_with_valid_field_plus_unknown_field_400", async () => {
		await create();
		const res = await patch("captagov", { productName: "X", grantTypes: ["x"] }, '"1"');
		expect(res.statusCode).toBe(400);
		const got = await app.inject({ method: "GET", url: `${BASE}/captagov` });
		expect(got.headers.etag).toBe('"1"');
		expect(got.json().productName).toBe("CaptaGov");
	});

	it("patch_rejects_empty_body_and_applicationId_400", async () => {
		await create();
		expect((await patch("captagov", {}, '"1"')).statusCode).toBe(400);
		expect((await patch("captagov", { applicationId: "x" }, '"1"')).statusCode).toBe(400);
	});

	it("post_with_unknown_field_400", async () => {
		expect((await create({ ...validBody, grantTypes: ["x"] })).statusCode).toBe(400);
		expect(rows.size).toBe(0);
	});

	it("noop_patch_keeps_version_and_writes_no_audit", async () => {
		await create();
		const res = await patch("captagov", { productName: "CaptaGov" }, '"1"');
		expect(res.statusCode).toBe(200);
		expect(res.headers.etag).toBe('"1"');
		expect(rows.get("captagov")?.version).toBe(1);
		expect(events).toHaveLength(1);
	});

	it("noop_patch_with_stale_if_match_412", async () => {
		await create();
		await patch("captagov", { productName: "B" }, '"1"');
		const res = await patch("captagov", { productName: "B" }, '"1"');
		expect(res.statusCode).toBe(412);
		expect(res.json().code).toBe("VERSION_CONFLICT");
	});

	it("invalid_application_id_400", async () => {
		for (const id of ["..%2Fx", "__proto__", "UP"]) {
			expect((await app.inject({ method: "GET", url: `${BASE}/${id}` })).statusCode).toBe(400);
			expect((await patch(id, { productName: "X" }, '"1"')).statusCode).toBe(400);
			expect((await app.inject({ method: "GET", url: `${BASE}/${id}/history` })).statusCode).toBe(400);
		}
		expect((await create({ ...validBody, applicationId: "UP" })).statusCode).toBe(400);
	});

	it("get_returns_etag_and_404", async () => {
		await create();
		const ok = await app.inject({ method: "GET", url: `${BASE}/captagov` });
		expect(ok.statusCode).toBe(200);
		expect(ok.headers.etag).toBe('"1"');
		expect((await app.inject({ method: "GET", url: `${BASE}/nope` })).statusCode).toBe(404);
	});

	it("history_lists_changed_fields_only", async () => {
		await create();
		await patch("captagov", { productName: "Renamed", appUrl: validBody.appUrl }, '"1"');
		const res = await app.inject({ method: "GET", url: `${BASE}/captagov/history?limit=5` });
		expect(res.statusCode).toBe(200);
		const [latest] = res.json();
		expect(latest.action).toBe("application.updated");
		expect(Object.keys(latest.changes)).toEqual(["productName"]);
		expect(latest.changes.productName).toEqual({ from: "CaptaGov", to: "Renamed" });
		expect((await app.inject({ method: "GET", url: `${BASE}/captagov/history?limit=101` })).statusCode).toBe(400);
	});

	it("list_merges_env_and_db_with_source", async () => {
		await create();
		const res = await app.inject({ method: "GET", url: BASE });
		expect(res.statusCode).toBe(200);
		const byId = Object.fromEntries(res.json().map((a: { applicationId: string }) => [a.applicationId, a]));
		expect(byId.captagov).toMatchObject({ source: "database", version: 1 });
		expect(byId.envonly).toMatchObject({ source: "env", version: null });
	});

	it("non_admin_403", async () => {
		claims = { role: "USER", amr: ["pwd", "mfa"] };
		const res = await app.inject({ method: "GET", url: BASE });
		expect(res.statusCode).toBe(403);
		expect(res.json().code).toBe("INSUFFICIENT_ROLE");
	});

	it("admin_without_mfa_403 on every route", async () => {
		claims = { role: "ADMIN" };
		const calls = [
			{ method: "GET", url: BASE },
			{ method: "GET", url: `${BASE}/captagov` },
			{ method: "POST", url: BASE, payload: validBody },
			{ method: "PATCH", url: `${BASE}/captagov`, payload: { productName: "X" }, headers: { "if-match": '"1"' } },
			{ method: "GET", url: `${BASE}/captagov/history` },
		] as const;
		for (const call of calls) {
			const res = await app.inject(call as never);
			expect(res.statusCode, `${call.method} ${call.url}`).toBe(403);
			expect(res.json().code).toBe("MFA_REQUIRED");
		}
	});
});

describe("admin applications email preview", () => {
	const PREVIEW = `${BASE}/captagov/email-preview`;
	const preview = (body: object, url = PREVIEW) => app.inject({ method: "POST", url, payload: body });

	it("preview_uses_draft_without_saving", async () => {
		await create();
		const res = await preview({ kind: "verify", draft: { productName: "Draft Name" } });
		expect(res.statusCode).toBe(200);
		expect(res.json().subject).toContain("Draft Name");
		expect(res.json().fromAddress).toBe("no-reply@captagov.example.com");
		const got = await app.inject({ method: "GET", url: `${BASE}/captagov` });
		expect(got.json().productName).toBe("CaptaGov");
		expect(got.headers.etag).toBe('"1"');
		const hist = await app.inject({ method: "GET", url: `${BASE}/captagov/history` });
		expect(hist.json()).toHaveLength(1);
	});

	it("preview_link_points_to_app_url", async () => {
		await create();
		const res = await preview({ kind: "reset", draft: { appUrl: "https://new.example.com/" } });
		expect(res.json().link).toBe("https://new.example.com/reset-password?token=PREVIEW");
		const plain = await preview({ kind: "verify" });
		expect(plain.json().link).toBe("https://captagov.example.com/verify-email?token=PREVIEW");
	});

	it("preview_works_for_env_only_application", async () => {
		const res = await preview({ kind: "verify" }, `${BASE}/envonly/email-preview`);
		expect(res.statusCode).toBe(200);
		expect(res.json().link).toBe("https://env.example.com/verify-email?token=PREVIEW");
	});

	it("preview_escapes_html_in_product_name", async () => {
		await create();
		const res = await preview({ kind: "verify", draft: { productName: "<script>alert(1)</script>" } });
		expect(res.statusCode).toBe(200);
		expect(res.json().html).toContain("&lt;script&gt;");
		expect(res.json().html).not.toContain("<script>");
	});

	it("preview_invalid_draft_400", async () => {
		await create();
		const res = await preview({ kind: "verify", draft: { appUrl: "http://evil.example.com", products: ["nope"] } });
		expect(res.statusCode).toBe(400);
		expect(res.json().code).toBe("INVALID_APPLICATION_CONFIG");
		expect(res.json().message).toContain("appUrl must use https");
		expect(events).toHaveLength(1);
		expect(rows.get("captagov")?.version).toBe(1);
	});

	it("preview_unknown_application_404", async () => {
		const res = await preview({ kind: "verify" }, `${BASE}/nope/email-preview`);
		expect(res.statusCode).toBe(404);
		expect(res.json().code).toBe("APPLICATION_NOT_FOUND");
	});

	it("preview_rejects_unknown_fields_and_bad_kind_400", async () => {
		await create();
		expect((await preview({ kind: "verify", extra: 1 })).statusCode).toBe(400);
		expect((await preview({ kind: "verify", draft: { applicationId: "x" } })).statusCode).toBe(400);
		expect((await preview({ kind: "other" })).statusCode).toBe(400);
	});

	it("preview_requires_admin_and_mfa", async () => {
		await create();
		claims = { role: "USER", amr: ["pwd", "mfa"] };
		expect((await preview({ kind: "verify" })).statusCode).toBe(403);
		claims = { role: "ADMIN", amr: ["pwd"] };
		const res = await preview({ kind: "verify" });
		expect(res.statusCode).toBe(403);
		expect(res.json().code).toBe("MFA_REQUIRED");
	});
});
