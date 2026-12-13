import type { FastifyInstance } from "fastify";
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { buildApp } from "../../../app.js";
import type { AuditInput } from "../../../application/ports/admin-config.repository.port.js";
import type { ProductContext } from "../../../application/ports/product-registry.port.js";
import { ConfigSnapshotService } from "../../../application/services/config-snapshot.service.js";
import {
	CreateProductConfigUseCase,
	GetProductConfigUseCase,
	ListProductConfigsUseCase,
	type ProductConfigDeps,
	ProductConfigHistoryUseCase,
	UpdateProductConfigUseCase,
} from "../../../application/use-cases/admin/manage-product-config.use-case.js";
import type {
	AdminAuditEvent,
	NewProductConfig,
	ProductConfig,
	ProductConfigPatch,
} from "../../../domain/entities/index.js";
import {
	ConfigAlreadyExistsError,
	ConfigNotFoundError,
	VersionConflictError,
} from "../../../domain/errors/domain-errors.js";
import { EnvProductRegistry } from "../../../infrastructure/config/env-product-registry.js";
import { LayeredProductRegistry } from "../../../infrastructure/config/layered-product-registry.js";
import { AdminProductController } from "../controllers/admin-product.controller.js";
import { createMfaRequiredMiddleware } from "../middlewares/mfa-required.middleware.js";

const BASE = "/authentication_api/api/v1/admin/products";
let app: FastifyInstance;
let claims: Record<string, unknown> = {};
let rows: Map<string, ProductConfig>;
let events: Array<AdminAuditEvent>;
let registry: LayeredProductRegistry;

const fakeRepo = {
	listApplications: async () => [],
	listProducts: async () => [...rows.values()],
	getProduct: async (id: string) => rows.get(id) ?? null,
	createProduct: async (cfg: NewProductConfig, audit: AuditInput) => {
		if (rows.has(cfg.productId))
			throw new ConfigAlreadyExistsError("product", cfg.productId);
		const row = {
			...cfg,
			termsVersion: cfg.termsVersion ?? null,
			version: 1,
			createdAt: new Date(),
			updatedAt: new Date(),
			updatedBy: audit.actorId,
		};
		rows.set(cfg.productId, row);
		events.unshift({
			id: String(events.length),
			actorId: audit.actorId,
			action: audit.action,
			targetType: "product",
			targetId: cfg.productId,
			changes: audit.changes,
			createdAt: new Date(),
		});
		return row;
	},
	updateProduct: async (
		id: string,
		expected: number,
		patch: ProductConfigPatch,
		audit: AuditInput,
	) => {
		const cur = rows.get(id);
		if (!cur) throw new ConfigNotFoundError("product", id);
		if (cur.version !== expected) throw new VersionConflictError();
		const row = {
			...cur,
			...patch,
			version: cur.version + 1,
			updatedBy: audit.actorId,
		};
		rows.set(id, row);
		events.unshift({
			id: String(events.length),
			actorId: audit.actorId,
			action: audit.action,
			targetType: "product",
			targetId: id,
			changes: audit.changes,
			createdAt: new Date(),
		});
		return row;
	},
	listAuditEvents: async (_t: string, id: string, limit: number) =>
		events.filter((e) => e.targetId === id).slice(0, limit),
};

const validBody = {
	productId: "vetorthoplan",
	audience: "vetorthoplan-api",
	name: "VetorthoPlan",
	termsVersion: "2026-01",
};

beforeAll(async () => {
	const unused = new Proxy({}, { get: () => vi.fn() });
	const snapshot = new ConfigSnapshotService(
		fakeRepo as never,
		{ error: () => undefined },
		{ enabled: true },
	);
	const envRegistry = new EnvProductRegistry({
		products: { envonly: { audience: "env-api", name: "Env" } },
		defaultProductId: "envonly",
		defaultAudience: "d",
		defaultName: "Default",
	});
	registry = new LayeredProductRegistry(snapshot, envRegistry);
	const deps: ProductConfigDeps = {
		repo: fakeRepo as never,
		jwtAudience: "jwt-aud",
		defaultProductId: "envonly",
		defaultAudience: "env-api",
		envProducts: () => [envRegistry.resolve("envonly") as ProductContext],
		refreshSnapshot: () => snapshot.refresh(),
	};
	const controller = new AdminProductController(
		new ListProductConfigsUseCase(deps),
		new GetProductConfigUseCase(deps),
		new CreateProductConfigUseCase(deps),
		new UpdateProductConfigUseCase(deps),
		new ProductConfigHistoryUseCase(deps),
	);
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
			clientAppController: unused,
			adminApplicationController: unused,
			adminProductController: controller,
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

const create = (body: object = validBody) =>
	app.inject({ method: "POST", url: BASE, payload: body });
const patch = (id: string, body: object, ifMatch?: string) =>
	app.inject({
		method: "PATCH",
		url: `${BASE}/${id}`,
		payload: body,
		headers: ifMatch ? { "if-match": ifMatch } : {},
	});

describe("admin products API", () => {
	it("create_product_then_enter_product_resolves_new_audience", async () => {
		const res = await create();
		expect(res.statusCode).toBe(201);
		expect(res.headers.etag).toBe('"1"');
		expect(events[0]?.action).toBe("product.created");
		expect(events[0]?.targetType).toBe("product");
		expect(events[0]?.actorId).toBe("admin-1");
		expect(registry.resolve("vetorthoplan")).toMatchObject({
			audience: "vetorthoplan-api",
			termsVersion: "2026-01",
		});
	});

	it("create_duplicate_409", async () => {
		await create();
		const res = await create();
		expect(res.statusCode).toBe(409);
		expect(res.json().code).toBe("PRODUCT_ALREADY_EXISTS");
	});

	it("patch_stale_412 (also on no-op)", async () => {
		await create();
		await patch("vetorthoplan", { name: "A" }, '"1"');
		for (const body of [{ name: "B" }, { name: "A" }]) {
			const res = await patch("vetorthoplan", body, '"1"');
			expect(res.statusCode).toBe(412);
			expect(res.json().code).toBe("VERSION_CONFLICT");
		}
		expect(rows.get("vetorthoplan")?.name).toBe("A");
	});

	it("patch_without_if_match_428 (also malformed)", async () => {
		await create();
		for (const header of [undefined, "abc", "*", '"1","2"']) {
			const res = await patch("vetorthoplan", { name: "X" }, header);
			expect(res.statusCode).toBe(428);
			expect(res.json().code).toBe("PRECONDITION_REQUIRED");
		}
	});

	it("patch_ok_returns_new_etag_and_registry_sees_change", async () => {
		await create();
		const res = await patch(
			"vetorthoplan",
			{ audience: "new-aud", termsVersion: null },
			'W/"1"',
		);
		expect(res.statusCode).toBe(200);
		expect(res.headers.etag).toBe('"2"');
		expect(registry.resolve("vetorthoplan")).toMatchObject({
			audience: "new-aud",
			termsVersion: null,
		});
	});

	it("noop_patch_keeps_version_and_writes_no_audit", async () => {
		await create();
		const res = await patch("vetorthoplan", { name: "VetorthoPlan" }, '"1"');
		expect(res.statusCode).toBe(200);
		expect(res.headers.etag).toBe('"1"');
		expect(rows.get("vetorthoplan")?.version).toBe(1);
		expect(events).toHaveLength(1);
	});

	it("invalid_terms_version_400", async () => {
		for (const termsVersion of ["a b", "x".repeat(21), "", "../x"]) {
			const res = await create({ ...validBody, termsVersion });
			expect(res.statusCode, termsVersion).toBe(400);
		}
		await create();
		expect(
			(await patch("vetorthoplan", { termsVersion: "bad value" }, '"1"'))
				.statusCode,
		).toBe(400);
		expect(rows.size).toBe(1);
	});

	it("blank_or_oversized_name_and_audience_400", async () => {
		expect((await create({ ...validBody, name: "   " })).statusCode).toBe(400);
		expect((await create({ ...validBody, audience: "   " })).statusCode).toBe(
			400,
		);
		expect(
			(await create({ ...validBody, name: "n".repeat(101) })).statusCode,
		).toBe(400);
		expect(
			(await create({ ...validBody, audience: "a".repeat(256) })).statusCode,
		).toBe(400);
		expect(rows.size).toBe(0);
	});

	it("unknown_fields_400 on post and patch; patch_env_only_404", async () => {
		expect((await create({ ...validBody, extra: 1 })).statusCode).toBe(400);
		await create();
		expect(
			(await patch("vetorthoplan", { name: "X", extra: 1 }, '"1"')).statusCode,
		).toBe(400);
		expect(
			(await patch("vetorthoplan", { productId: "x" }, '"1"')).statusCode,
		).toBe(400);
		expect((await patch("vetorthoplan", {}, '"1"')).statusCode).toBe(400);
		const res = await patch("envonly", { name: "X" }, '"1"');
		expect(res.statusCode).toBe(404);
		expect(res.json().code).toBe("PRODUCT_NOT_FOUND");
	});

	it("invalid_product_id_400", async () => {
		for (const id of ["..%2Fx", "__proto__", "UP"]) {
			expect(
				(await app.inject({ method: "GET", url: `${BASE}/${id}` })).statusCode,
			).toBe(400);
			expect((await patch(id, { name: "X" }, '"1"')).statusCode).toBe(400);
			expect(
				(await app.inject({ method: "GET", url: `${BASE}/${id}/history` }))
					.statusCode,
			).toBe(400);
		}
		expect((await create({ ...validBody, productId: "UP" })).statusCode).toBe(
			400,
		);
	});

	it("get_returns_etag_and_404", async () => {
		await create();
		const ok = await app.inject({ method: "GET", url: `${BASE}/vetorthoplan` });
		expect(ok.statusCode).toBe(200);
		expect(ok.headers.etag).toBe('"1"');
		expect(
			(await app.inject({ method: "GET", url: `${BASE}/nope` })).statusCode,
		).toBe(404);
	});

	it("history_newest_first_with_changed_fields_only", async () => {
		await create();
		await patch(
			"vetorthoplan",
			{ name: "Renamed", audience: validBody.audience },
			'"1"',
		);
		const res = await app.inject({
			method: "GET",
			url: `${BASE}/vetorthoplan/history?limit=5`,
		});
		expect(res.statusCode).toBe(200);
		const [latest, first] = res.json();
		expect(latest.action).toBe("product.updated");
		expect(Object.keys(latest.changes)).toEqual(["name"]);
		expect(latest.changes.name).toEqual({
			from: "VetorthoPlan",
			to: "Renamed",
		});
		expect(first.action).toBe("product.created");
		expect(
			(
				await app.inject({
					method: "GET",
					url: `${BASE}/vetorthoplan/history?limit=101`,
				})
			).statusCode,
		).toBe(400);
	});

	it("list_merges_env_and_db_with_source", async () => {
		await create();
		const res = await app.inject({ method: "GET", url: BASE });
		const byId = Object.fromEntries(
			res.json().map((p: { productId: string }) => [p.productId, p]),
		);
		expect(byId.vetorthoplan).toMatchObject({ source: "database", version: 1 });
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
			{ method: "GET", url: `${BASE}/vetorthoplan` },
			{ method: "POST", url: BASE, payload: validBody },
			{
				method: "PATCH",
				url: `${BASE}/vetorthoplan`,
				payload: { name: "X" },
				headers: { "if-match": '"1"' },
			},
			{ method: "GET", url: `${BASE}/vetorthoplan/history` },
		] as const;
		for (const call of calls) {
			const res = await app.inject(call as never);
			expect(res.statusCode, `${call.method} ${call.url}`).toBe(403);
			expect(res.json().code).toBe("MFA_REQUIRED");
		}
	});

	describe("audience invariants", () => {
		const row = (productId: string, audience: string): ProductConfig => ({
			productId,
			audience,
			name: productId,
			termsVersion: null,
			version: 1,
			createdAt: new Date(),
			updatedAt: new Date(),
			updatedBy: "seed",
		});

		it("create_product_with_jwt_audience_400", async () => {
			const res = await create({ ...validBody, audience: "jwt-aud" });
			expect(res.statusCode).toBe(400);
			expect(res.json().code).toBe("INVALID_PRODUCT_CONFIG");
			expect(rows.size).toBe(0);
			expect(events).toHaveLength(0);
		});

		it("create_product_with_mfa_challenge_audience_400", async () => {
			const res = await create({ ...validBody, audience: "mfa-challenge" });
			expect(res.statusCode).toBe(400);
			expect(res.json().code).toBe("INVALID_PRODUCT_CONFIG");
			expect(rows.size).toBe(0);
		});

		it("create_product_duplicate_audience_400", async () => {
			const res = await create({ ...validBody, audience: "env-api" });
			expect(res.statusCode).toBe(400);
			expect(res.json().code).toBe("INVALID_PRODUCT_CONFIG");
			expect(rows.size).toBe(0);
		});

		it("patch_default_product_audience_400", async () => {
			rows.set("envonly", row("envonly", "env-api"));
			const res = await patch("envonly", { audience: "other-api" }, '"1"');
			expect(res.statusCode).toBe(400);
			expect(res.json().code).toBe("INVALID_PRODUCT_CONFIG");
			expect(rows.get("envonly")?.audience).toBe("env-api");
			expect(events).toHaveLength(0);
		});

		it("patch_product_to_other_products_audience_400", async () => {
			rows.set("other", row("other", "other-api"));
			const res = await patch("other", { audience: "env-api" }, '"1"');
			expect(res.statusCode).toBe(400);
			expect(rows.get("other")?.audience).toBe("other-api");
			expect(events).toHaveLength(0);
		});

		it("patch_keeping_own_audience_ok", async () => {
			rows.set("other", row("other", "other-api"));
			const res = await patch(
				"other",
				{ audience: "other-api", name: "Renamed" },
				'"1"',
			);
			expect(res.statusCode).toBe(200);
			expect(rows.get("other")?.name).toBe("Renamed");
		});
	});
});
