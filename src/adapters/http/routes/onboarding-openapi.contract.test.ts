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

describe("Onboarding OpenAPI contract", () => {
	it("documents POST /onboarding with a body union and 201/400/401/403/409", () => {
		const op = doc.paths[`${P}/onboarding`]?.post;
		expect(op).toBeDefined();
		expect(op.description).toMatch(/onboarding/i);
		const body = op.requestBody.content["application/json"].schema;
		const variants: Json[] = body.anyOf ?? body.oneOf;
		expect(variants).toHaveLength(2);
		expect(variants.map((v) => v.properties.accountType.const ?? v.properties.accountType.enum?.[0]).sort())
			.toEqual(["INDIVIDUAL", "ORGANIZATION"]);
		for (const status of ["201", "400", "401", "403", "409"]) {
			expect(op.responses).toHaveProperty(status);
		}
		const codes = op.responses["409"].content["application/json"].schema.properties.code;
		expect(JSON.stringify(codes)).toContain("ONBOARDING_ALREADY_COMPLETED");
	});

	it("documents onboarding in the GET /users/me response", () => {
		const schema = doc.paths[`${P}/users/me`].get.responses["200"].content["application/json"].schema;
		expect(schema.properties).toHaveProperty("onboarding");
	});

	it("documents type and plan in GET /organizations items", () => {
		const schema = doc.paths[`${P}/organizations`].get.responses["200"].content["application/json"].schema;
		const item = schema.items ?? schema.properties?.data?.items ?? schema.properties?.organizations?.items;
		expect(item.properties).toHaveProperty("type");
		expect(item.properties).toHaveProperty("plan");
	});
});
