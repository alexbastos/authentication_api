import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../../app.js";

type Json = Record<string, any>;

let app: FastifyInstance;
let doc: Json;

beforeAll(async () => {
	const unused = new Proxy({}, { get: () => vi.fn() });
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
			organizationController: unused,
			rbacController: unused,
			webhookController: unused,
			oauthController: unused,
			mfaController: unused,
			onboardingController: unused,
			authMiddleware: vi.fn(),
			mfaRequiredMiddleware: vi.fn(),
			orgRepository: unused,
		} as never,
	);
	await app.ready();
	doc = app.swagger() as unknown as Json;
});

afterAll(async () => {
	await app.close();
});

const P = "/authentication_api/api/v1";

describe("Product entry OpenAPI contract", () => {
	it("documents POST /organizations/{orgId}/products with body and 200/201/400/401/403/404", () => {
		const op = doc.paths[`${P}/organizations/{orgId}/products`]?.post;
		expect(op).toBeDefined();
		const body = op.requestBody.content["application/json"].schema;
		expect(Object.keys(body.properties).sort()).toEqual(["acceptedTerms", "applicationId", "productId"]);
		expect(body.required).toEqual(expect.arrayContaining(["applicationId", "productId"]));
		for (const status of ["200", "201", "400", "401", "403", "404"]) {
			expect(op.responses).toHaveProperty(status);
		}
	});

	it("documents GET /organizations/{orgId}/products with 200/401/403/404", () => {
		const op = doc.paths[`${P}/organizations/{orgId}/products`]?.get;
		expect(op).toBeDefined();
		for (const status of ["200", "401", "403", "404"]) {
			expect(op.responses).toHaveProperty(status);
		}
	});

	it("documents the optional productId body of POST /auth/organizations/{orgId}/token", () => {
		const op = doc.paths[`${P}/auth/organizations/{orgId}/token`]?.post;
		expect(op).toBeDefined();
		const body = op.requestBody.content["application/json"].schema;
		expect(body.properties).toHaveProperty("productId");
		expect(body.required ?? []).not.toContain("productId");
		expect(op.description).toMatch(/PRODUCT_NOT_ENABLED/);
	});

	it("documents applicationId on the invitation body and 409 INVITATION_ALREADY_PENDING", () => {
		const op = doc.paths[`${P}/organizations/{orgId}/invitations`]?.post;
		expect(op).toBeDefined();
		const body = op.requestBody.content["application/json"].schema;
		expect(body.properties).toHaveProperty("applicationId");
		expect(op.responses).toHaveProperty("409");
		expect(op.description).toContain("INVITATION_ALREADY_PENDING");
	});
});
