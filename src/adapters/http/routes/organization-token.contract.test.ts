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
import { ProductNotEnabledError } from "../../../domain/errors/domain-errors.js";
import { AuthController } from "../controllers/auth.controller.js";

const URL = "/authentication_api/api/v1/auth/organizations/org-1/token";
const execute = vi.fn();
let app: FastifyInstance;

function post(options: { payload?: unknown; contentType?: boolean } = {}) {
	return app.inject({
		method: "POST",
		url: URL,
		headers: {
			authorization: "Bearer valid",
			...(options.payload === undefined
				? {}
				: { "content-type": "application/json" }),
		},
		...(options.payload === undefined
			? {}
			: { payload: JSON.stringify(options.payload) }),
	});
}

beforeAll(async () => {
	const unused = new Proxy({}, { get: () => vi.fn() });
	const authMiddleware = vi.fn(async (request) => {
		request.user = { sub: "user-1", email: "a@example.com", role: "USER" };
	});
	const controller = new AuthController(
		...(Array(15).fill(undefined) as ConstructorParameters<
			typeof AuthController
		> extends [...infer H, unknown?]
			? H
			: never),
		{ execute } as never,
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
			redis: {
				getClient: () => ({
					ping: async () => {
						throw new Error("off");
					},
				}),
			},
			authController: controller,
			userController: unused,
			clientAppController: unused,
			sessionController: unused,
			organizationController: unused,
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
	execute.mockReset();
	execute.mockResolvedValue({
		accessToken: "a",
		refreshToken: "r",
		organizationId: "org-1",
		expiresIn: 900,
	});
});

describe("POST /auth/organizations/:orgId/token body contract", () => {
	it("accepts a request with no body (legacy clients)", async () => {
		const res = await post();
		expect(res.statusCode).toBe(200);
		expect(execute.mock.calls[0][0].productId).toBeUndefined();
	});

	it("accepts an empty object", async () => {
		const res = await post({ payload: {} });
		expect(res.statusCode).toBe(200);
		expect(execute.mock.calls[0][0].productId).toBeUndefined();
	});

	it("passes productId to the use case", async () => {
		const res = await post({ payload: { productId: "capta-gov" } });
		expect(res.statusCode).toBe(200);
		expect(execute.mock.calls[0][0]).toMatchObject({
			organizationId: "org-1",
			productId: "capta-gov",
		});
	});

	it.each([
		["wrong type", { productId: 1 }],
		["extra property", { productId: "a", extra: true }],
		["bad format", { productId: "A B" }],
		["empty", { productId: "" }],
	])("rejects %s with 400", async (_name, payload) => {
		const res = await post({ payload });
		expect(res.statusCode).toBe(400);
		expect(execute).not.toHaveBeenCalled();
	});
});

describe("POST /auth/organizations/:orgId/token product not entered", () => {
	it("answers 403 PRODUCT_NOT_ENABLED when the organization has not entered the product", async () => {
		execute.mockRejectedValue(new ProductNotEnabledError());
		const res = await post({ payload: { productId: "capta-gov" } });
		expect(res.statusCode).toBe(403);
		expect(res.json().code).toBe("PRODUCT_NOT_ENABLED");
	});
});
