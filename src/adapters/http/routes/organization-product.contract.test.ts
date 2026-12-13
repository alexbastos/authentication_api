import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../../app.js";
import { EnterProductUseCase } from "../../../application/use-cases/organization/enter-product.use-case.js";
import { ListOrganizationProductsUseCase } from "../../../application/use-cases/organization/list-organization-products.use-case.js";
import { OrganizationController } from "../controllers/organization.controller.js";

const BASE = "/authentication_api/api/v1/organizations/org-1/products";
const orgRepo = { findById: vi.fn(), findMember: vi.fn() };
const productRepo = { enter: vi.fn(), listByOrganization: vi.fn() };
const apps = { resolve: vi.fn() };
const products = { resolve: vi.fn() };
const createdAt = new Date("2026-12-12T10:00:00Z");
const entry = { organizationId: "org-1", productId: "vetorthoplan", status: "ACTIVE", createdAt };
let app: FastifyInstance;

const valid = { applicationId: "vetorthoplan-web", productId: "vetorthoplan", acceptedTerms: true };

function post(body: unknown, authenticated = true) {
	return app.inject({
		method: "POST",
		url: BASE,
		headers: authenticated ? { authorization: "Bearer valid" } : {},
		payload: body as never,
	});
}

beforeAll(async () => {
	const unused = new Proxy({}, { get: () => vi.fn() });
	const authMiddleware = vi.fn(async (request, reply) => {
		if (request.headers.authorization !== "Bearer valid") {
			return reply
				.status(401)
				.send({ statusCode: 401, error: "Unauthorized", code: "MISSING_TOKEN", message: "x" });
		}
		request.user = { sub: "user-1" };
	});
	const controller = new OrganizationController(
		...(Array(9).fill(undefined) as [never, never, never, never, never, never, never, never, never]),
		new EnterProductUseCase(orgRepo as never, productRepo as never, apps as never, products as never),
		new ListOrganizationProductsUseCase(orgRepo as never, productRepo as never),
	);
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
			redis: { getClient: () => ({ ping: async () => { throw new Error("off"); } }) },
			authController: unused,
			userController: unused,
			clientAppController: unused,
			sessionController: unused,
			organizationController: controller,
			rbacController: unused,
			webhookController: unused,
			oauthController: unused,
			mfaController: unused,
			onboardingController: unused,
			authMiddleware,
			mfaRequiredMiddleware: vi.fn(),
			orgRepository: unused,
		} as never,
	);
	await app.ready();
});

afterAll(async () => {
	await app.close();
});

beforeEach(() => {
	vi.resetAllMocks();
	orgRepo.findById.mockResolvedValue({ isActive: true });
	orgRepo.findMember.mockResolvedValue({ role: "OWNER" });
	apps.resolve.mockReturnValue({ products: ["vetorthoplan"] });
	products.resolve.mockReturnValue({ id: "vetorthoplan", termsVersion: "2026-12" });
	productRepo.enter.mockResolvedValue({ entry, created: true });
});

describe("POST /organizations/:orgId/products", () => {
	it("401 without session", async () => {
		const res = await post(valid, false);
		expect(res.statusCode).toBe(401);
		expect(productRepo.enter).not.toHaveBeenCalled();
	});

	it.each([
		["extra property", { ...valid, userId: "x" }],
		["productId with uppercase", { ...valid, productId: "VetorTho" }],
		["productId starting with dash", { ...valid, productId: "-a" }],
		["applicationId too long", { ...valid, applicationId: "a".repeat(81) }],
		["missing applicationId", { productId: "vetorthoplan" }],
		["acceptedTerms 'true'", { ...valid, acceptedTerms: "true" }],
		["acceptedTerms 1", { ...valid, acceptedTerms: 1 }],
		["acceptedTerms false", { ...valid, acceptedTerms: false }],
	])("400 for %s", async (_l, body) => {
		const res = await post(body);
		expect(res.statusCode).toBe(400);
		expect(productRepo.enter).not.toHaveBeenCalled();
	});

	it("201 on creation then 200 on repetition with the same body", async () => {
		const first = await post(valid);
		expect(first.statusCode).toBe(201);
		expect(first.json()).toEqual({
			organizationId: "org-1",
			productId: "vetorthoplan",
			status: "ACTIVE",
			createdAt: createdAt.toISOString(),
		});
		productRepo.enter.mockResolvedValue({ entry, created: false });
		const second = await post(valid);
		expect(second.statusCode).toBe(200);
		expect(second.json()).toEqual(first.json());
		expect(productRepo.enter).toHaveBeenLastCalledWith(
			expect.objectContaining({
				consent: expect.objectContaining({ version: "2026-12", userAgent: "lightMyRequest" }),
			}),
		);
	});

	it("403 PRODUCT_NOT_ALLOWED_FOR_APPLICATION", async () => {
		apps.resolve.mockReturnValue({ products: [] });
		const res = await post(valid);
		expect(res.statusCode).toBe(403);
		expect(res.json().code).toBe("PRODUCT_NOT_ALLOWED_FOR_APPLICATION");
	});

	it("400 UNKNOWN_PRODUCT", async () => {
		products.resolve.mockReturnValue(null);
		const res = await post(valid);
		expect(res.statusCode).toBe(400);
		expect(res.json().code).toBe("UNKNOWN_PRODUCT");
	});

	it("400 AUTH_APP_URL_UNCONFIGURED for unknown application", async () => {
		apps.resolve.mockReturnValue(null);
		const res = await post(valid);
		expect(res.statusCode).toBe(400);
		expect(res.json().code).toBe("AUTH_APP_URL_UNCONFIGURED");
	});

	it("400 PRODUCT_TERMS_NOT_ACCEPTED when terms are omitted", async () => {
		const res = await post({ applicationId: valid.applicationId, productId: valid.productId });
		expect(res.statusCode).toBe(400);
		expect(res.json().code).toBe("PRODUCT_TERMS_NOT_ACCEPTED");
	});

	it("403 for non member without touching registries", async () => {
		orgRepo.findMember.mockResolvedValue(null);
		const res = await post(valid);
		expect(res.statusCode).toBe(403);
		expect(res.json().code).toBe("NOT_ORGANIZATION_MEMBER");
		expect(apps.resolve).not.toHaveBeenCalled();
	});

	it("403 for MEMBER role", async () => {
		orgRepo.findMember.mockResolvedValue({ role: "MEMBER" });
		const res = await post(valid);
		expect(res.statusCode).toBe(403);
		expect(res.json().code).toBe("INSUFFICIENT_ORG_ROLE");
	});
});

describe("GET /organizations/:orgId/products", () => {
	const get = () =>
		app.inject({ method: "GET", url: BASE, headers: { authorization: "Bearer valid" } });

	it("lists entries for a MEMBER", async () => {
		orgRepo.findMember.mockResolvedValue({ role: "MEMBER" });
		productRepo.listByOrganization.mockResolvedValue([{ ...entry, createdBy: "leak" }]);
		const res = await get();
		expect(res.statusCode).toBe(200);
		expect(res.json()).toEqual({
			products: [{ productId: "vetorthoplan", status: "ACTIVE", createdAt: createdAt.toISOString() }],
		});
	});

	it("401 without session", async () => {
		const res = await app.inject({ method: "GET", url: BASE });
		expect(res.statusCode).toBe(401);
	});

	it("403 for non member", async () => {
		orgRepo.findMember.mockResolvedValue(null);
		const res = await get();
		expect(res.statusCode).toBe(403);
		expect(productRepo.listByOrganization).not.toHaveBeenCalled();
	});
});
