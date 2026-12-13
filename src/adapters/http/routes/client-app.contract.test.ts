import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../../app.js";
import { createMfaRequiredMiddleware } from "../middlewares/mfa-required.middleware.js";

const URL = "/authentication_api/api/v1/client-apps";
let app: FastifyInstance;
let claims: Record<string, unknown>;

beforeAll(async () => {
	const unused = new Proxy({}, { get: () => vi.fn() });
	const authMiddleware = vi.fn(async (request) => {
		request.user = { sub: "u1", email: "a@example.com", ...claims };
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
			clientAppController: {
				list: vi.fn(async (_request, reply) => reply.send([])),
				register: vi.fn(),
			},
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
