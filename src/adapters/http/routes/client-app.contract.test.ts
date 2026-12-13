import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ClientApp } from "../../../domain/entities/client-app.entity.js";
import { ConfigNotFoundError, VersionConflictError } from "../../../domain/errors/domain-errors.js";
import type { ClientAppAudit, ClientAppPatch } from "../../../domain/repositories/client-app.repository.js";
import { ClientAppHistoryUseCase, GetClientAppUseCase } from "../../../application/use-cases/client-app/get-client-app.use-case.js";
import { UpdateClientAppUseCase } from "../../../application/use-cases/client-app/update-client-app.use-case.js";
import { ClientAppController } from "../controllers/client-app.controller.js";
import { buildApp } from "../../../app.js";
import { createMfaRequiredMiddleware } from "../middlewares/mfa-required.middleware.js";

const URL = "/authentication_api/api/v1/client-apps";
let app: FastifyInstance;
let claims: Record<string, unknown>;
const SECRET_HASH = "$argon2id$secret-hash-must-never-leak";
let rows: Map<string, ClientApp>;
let events: Array<{ targetId: string; action: string; changes: ClientAppAudit["changes"]; actorId: string }>;

function makeApp(over: Record<string, unknown> = {}) {
	return new ClientApp({
		id: "c1",
		name: "Portal",
		clientId: "app_abc",
		clientSecret: SECRET_HASH,
		redirectUrls: ["https://portal.example.com/cb"],
		isActive: true,
		grantTypes: ["authorization_code"],
		scopes: ["openid"],
		tokenEndpointAuth: "client_secret_post",
		serviceAudience: null,
		version: 1,
		createdAt: new Date(0),
		updatedAt: new Date(0),
		...over,
	});
}

const fakeClientApps = {
	findById: async (id: string) => rows.get(id) ?? null,
	updateWithVersion: async (id: string, expected: number, patch: ClientAppPatch, audit: ClientAppAudit) => {
		const cur = rows.get(id);
		if (!cur) throw new ConfigNotFoundError("client_app", id);
		if (cur.version !== expected) throw new VersionConflictError();
		const next = makeApp({ ...cur.toJSON(), ...patch, version: cur.version + 1 });
		rows.set(id, next);
		events.unshift({ targetId: id, action: audit.action, changes: audit.changes, actorId: audit.actorId });
		return next;
	},
};
const fakeAdminRepo = {
	listAuditEvents: async (_t: string, id: string, limit: number) => events.filter((e) => e.targetId === id).slice(0, limit),
};

beforeAll(async () => {
	const unused = new Proxy({}, { get: () => vi.fn() });
	const authMiddleware = vi.fn(async (request) => {
		request.user = { sub: "admin-1", email: "a@example.com", ...claims };
	});
	app = await buildApp(
		{
			LOG_LEVEL: "fatal",
			NODE_ENV: "test",
			CORS_ORIGIN: "*",
			RATE_LIMIT_MAX: 100,
			RATE_LIMIT_WINDOW_MS: 60_000,
			AVATAR_MAX_SIZE_MB: 5,
		} as never,
		{
			redis: {
				getClient: () => ({
					ping: async () => {
						throw new Error("off");
					},
				}),
			},
			authController: unused,
			userController: unused,
			clientAppController: Object.assign(
				new ClientAppController(
					{ execute: vi.fn() } as never,
					{ execute: vi.fn(async () => []) } as never,
					new GetClientAppUseCase(fakeClientApps as never),
					new UpdateClientAppUseCase(fakeClientApps as never),
					new ClientAppHistoryUseCase(fakeClientApps as never, fakeAdminRepo as never),
				),
			),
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

function list(user: Record<string, unknown>) {
	claims = user;
	return app.inject({ method: "GET", url: URL });
}

describe("client-apps MFA contract", () => {
	it("rejects an ADMIN token without amr with MFA_REQUIRED", async () => {
		const response = await list({ role: "ADMIN" });
		expect(response.statusCode).toBe(403);
		expect(response.json().code).toBe("MFA_REQUIRED");
	});

	it("accepts an ADMIN token with amr mfa", async () => {
		const response = await list({ role: "ADMIN", amr: ["pwd", "mfa"] });
		expect(response.statusCode).toBe(200);
	});

	it("rejects a regular user with INSUFFICIENT_ROLE", async () => {
		const response = await list({ role: "USER", amr: ["pwd", "mfa"] });
		expect(response.statusCode).toBe(403);
		expect(response.json().code).toBe("INSUFFICIENT_ROLE");
	});
});

const ADMIN = { role: "ADMIN", amr: ["pwd", "mfa"] };
const detail = (id = "c1") => app.inject({ method: "GET", url: `${URL}/${id}` });
const patch = (body: object, ifMatch?: string, id = "c1") =>
	app.inject({ method: "PATCH", url: `${URL}/${id}`, payload: body, headers: ifMatch ? { "if-match": ifMatch } : {} });

describe("client-apps detail and update", () => {
	beforeEach(() => {
		rows = new Map([["c1", makeApp()]]);
		events = [];
		claims = ADMIN;
	});

	it("get_never_returns_secret", async () => {
		const res = await detail();
		expect(res.statusCode).toBe(200);
		expect(res.headers.etag).toBe('"1"');
		expect(res.json().version).toBe(1);
		expect(res.body).not.toContain("clientSecret");
		expect(res.body).not.toContain(SECRET_HASH);
	});

	it("get_unknown_404", async () => {
		const res = await detail("nope");
		expect(res.statusCode).toBe(404);
		expect(res.json().code).toBe("CLIENT_APP_NOT_FOUND");
	});

	it("patch_ok_returns_new_etag_without_secret", async () => {
		const res = await patch({ name: "Renamed" }, '"1"');
		expect(res.statusCode).toBe(200);
		expect(res.headers.etag).toBe('"2"');
		expect(res.json().name).toBe("Renamed");
		expect(res.body).not.toContain("clientSecret");
		expect(events[0]?.action).toBe("client_app.updated");
		expect(events[0]?.actorId).toBe("admin-1");
	});

	it("patch_redirect_urls_validated", async () => {
		for (const redirectUrls of [["http://example.com/cb"], ["https://a.example.com/cb#frag"], ["https://u:p@a.example.com/cb"], []]) {
			const res = await patch({ redirectUrls }, '"1"');
			expect(res.statusCode).toBe(400);
			expect(res.json().code).toBe("INVALID_REDIRECT_URI");
		}
		expect((await patch({ redirectUrls: ["http://127.0.0.1:8080/cb"] }, '"1"')).statusCode).toBe(200);
	});

	it("patch_stale_412", async () => {
		await patch({ name: "A" }, '"1"');
		const res = await patch({ name: "B" }, '"1"');
		expect(res.statusCode).toBe(412);
		expect(res.json().code).toBe("VERSION_CONFLICT");
		expect(rows.get("c1")?.name).toBe("A");
		expect((await patch({ name: "A" }, '"1"')).statusCode).toBe(412);
	});

	it("patch_without_if_match_428", async () => {
		const res = await patch({ name: "A" });
		expect(res.statusCode).toBe(428);
		expect(res.json().code).toBe("PRECONDITION_REQUIRED");
	});

	it("patch_noop_keeps_etag_and_writes_nothing", async () => {
		const res = await patch({ name: "Portal" }, '"1"');
		expect(res.statusCode).toBe(200);
		expect(res.headers.etag).toBe('"1"');
		expect(events).toHaveLength(0);
	});

	it("patch_rejects_grant_types_field_400", async () => {
		for (const body of [{ grantTypes: ["client_credentials"] }, { isActive: false }, { clientSecret: "x" }, { name: "A", serviceAudience: "x" }, {}]) {
			const res = await patch(body, '"1"');
			expect(res.statusCode).toBe(400);
		}
		expect(rows.get("c1")?.version).toBe(1);
	});

	it("service_client_rejects_redirect_urls", async () => {
		rows.set("svc", makeApp({ id: "svc", grantTypes: ["client_credentials"], redirectUrls: [], scopes: ["billing:read:invoices"], serviceAudience: "billing-api" }));
		const res = await patch({ redirectUrls: ["https://a.example.com/cb"] }, '"1"', "svc");
		expect(res.statusCode).toBe(400);
		expect(res.json().code).toBe("INVALID_SERVICE_CLIENT");
	});

	it("history_lists_events_and_never_contains_secret", async () => {
		await patch({ name: "A", scopes: ["openid", "email"] }, '"1"');
		const res = await app.inject({ method: "GET", url: `${URL}/c1/history?limit=5` });
		expect(res.statusCode).toBe(200);
		expect(res.json()).toHaveLength(1);
		expect(res.body).not.toContain("clientSecret");
		expect(res.body).not.toContain(SECRET_HASH);
		expect((await app.inject({ method: "GET", url: `${URL}/nope/history` })).statusCode).toBe(404);
	});

	it("admin_without_mfa_403", async () => {
		claims = { role: "ADMIN" };
		for (const res of [await detail(), await patch({ name: "A" }, '"1"'), await app.inject({ method: "GET", url: `${URL}/c1/history` })]) {
			expect(res.statusCode).toBe(403);
			expect(res.json().code).toBe("MFA_REQUIRED");
		}
		expect(rows.get("c1")?.name).toBe("Portal");
	});

	it("non_admin_403", async () => {
		claims = { role: "USER", amr: ["pwd", "mfa"] };
		expect((await detail()).json().code).toBe("INSUFFICIENT_ROLE");
	});
});
