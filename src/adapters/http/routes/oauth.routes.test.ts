import Fastify, { type FastifyInstance } from "fastify";
import * as jose from "jose";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../../app.js";
import { ClientCredentialsUseCase } from "../../../application/use-cases/oauth/client-credentials.use-case.js";
import { ClientApp } from "../../../domain/entities/client-app.entity.js";
import { JoseTokenManager } from "../../../infrastructure/security/jose-token-manager.js";
import { createAuthMiddleware } from "../middlewares/auth.middleware.js";
import { OAuthController } from "../controllers/oauth.controller.js";
import { registerOAuthRoutes } from "./oauth.routes.js";

const apps: ReturnType<typeof Fastify>[] = [];

afterEach(async () => {
	await Promise.all(apps.splice(0).map((app) => app.close()));
});

async function createApp() {
	const app = Fastify({ logger: false });
	apps.push(app);
	const internalAuth = vi.fn(async () => undefined);
	const oauthUserInfoAuth = vi.fn(async () => undefined);
	const controller = {
		authorize: vi.fn(),
		grantConsent: vi.fn(async (_request, reply) =>
			reply.status(200).send({ message: "Consent granted" }),
		),
		token: vi.fn(),
		userinfo: vi.fn(async (_request, reply) =>
			reply.status(200).send({ sub: "user-1" }),
		),
	};

	registerOAuthRoutes(
		app,
		controller as never,
		internalAuth,
		oauthUserInfoAuth,
	);
	await app.ready();

	return { app, internalAuth, oauthUserInfoAuth };
}

describe("OAuth route authentication boundaries", () => {
	it("uses the internal session middleware for consent", async () => {
		const { app, internalAuth, oauthUserInfoAuth } = await createApp();

		const response = await app.inject({
			method: "POST",
			url: "/oauth/consent",
			payload: { client_id: "client-1", scopes: ["openid"] },
		});

		expect(response.statusCode).toBe(200);
		expect(internalAuth).toHaveBeenCalledOnce();
		expect(oauthUserInfoAuth).not.toHaveBeenCalled();
	});

	it("uses the OAuth audience middleware for UserInfo", async () => {
		const { app, internalAuth, oauthUserInfoAuth } = await createApp();

		const response = await app.inject({
			method: "GET",
			url: "/oauth/userinfo",
		});

		expect(response.statusCode).toBe(200);
		expect(oauthUserInfoAuth).toHaveBeenCalledOnce();
		expect(internalAuth).not.toHaveBeenCalled();
	});
});

describe("POST /oauth/token client_credentials contract", () => {
	let app: FastifyInstance;
	const SECRET = "s3cr3t-value-123";
	const basic = (id: string, secret: string) =>
		`Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`;

	beforeAll(async () => {
		const { privateKey, publicKey } = await jose.generateKeyPair("RS256", {
			extractable: true,
		});
		const tokenManager = new JoseTokenManager(
			{
				privateKey: { pem: await jose.exportPKCS8(privateKey) },
				publicKey: { pem: await jose.exportSPKI(publicKey) },
			},
			"test-issuer",
			"15m",
		);
		const client = new ClientApp({
			id: "id-1",
			name: "orthovetia_backend",
			clientId: "svc-1",
			clientSecret: `hash:${SECRET}`,
			redirectUrls: [],
			isActive: true,
			grantTypes: ["client_credentials"],
			scopes: ["billing:read:vetorthoplan"],
			tokenEndpointAuth: "client_secret_basic",
			serviceAudience: "billing-api",
			createdAt: new Date(),
			updatedAt: new Date(),
		});
		const hasher = {
			hash: async (p: string) => `hash:${p}`,
			compare: async (p: string, h: string) => h === `hash:${p}`,
		};
		const clientCredentialsUC = new ClientCredentialsUseCase(
			{ findByClientId: async (id: string) => (id === "svc-1" ? client : null) } as never,
			tokenManager,
			hasher as never,
		);
		const oauthController = new OAuthController(
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			clientCredentialsUC,
		);
		const activeUser = { id: "u", isActive: true, email: "a@b.c", role: "USER" };
		const authMiddleware = createAuthMiddleware(
			tokenManager,
			{ exists: async () => false } as never,
			{ findById: async () => activeUser } as never,
			{ findById: async () => ({ isActive: true, userId: "svc-1" }) } as never,
		);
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
				redis: {
					getClient: () => ({
						ping: async () => {
							throw new Error("off");
						},
					}),
				},
				authController: unused,
				userController: { getMe: vi.fn() },
				clientAppController: unused,
				sessionController: unused,
				organizationController: unused,
				rbacController: unused,
				webhookController: unused,
				oauthController,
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

	const form = (body: Record<string, unknown>, authorization?: string) =>
		app.inject({
			method: "POST",
			url: "/oauth/token",
			headers: {
				"content-type": "application/json",
				...(authorization ? { authorization } : {}),
			},
			payload: JSON.stringify(body),
		});

	it("issues a service token with Basic auth and no-store headers", async () => {
		const res = await form(
			{ grant_type: "client_credentials", scope: "billing:read:vetorthoplan" },
			basic("svc-1", SECRET),
		);
		expect(res.statusCode).toBe(200);
		expect(res.json()).toMatchObject({
			token_type: "Bearer",
			expires_in: 300,
			scope: "billing:read:vetorthoplan",
		});
		expect(res.headers["cache-control"]).toContain("no-store");
		expect(res.headers.pragma).toBe("no-cache");
		expect(res.json().audience).toBeUndefined();
		expect(res.json().refresh_token).toBeUndefined();
		expect(res.json().id_token).toBeUndefined();
	});

	it("answers 401 INVALID_CLIENT without echoing the secret", async () => {
		const res = await form(
			{ grant_type: "client_credentials" },
			basic("svc-1", "wrong-secret-xyz"),
		);
		expect(res.statusCode).toBe(401);
		expect(res.json().code).toBe("INVALID_CLIENT");
		expect(res.body).not.toContain("wrong-secret-xyz");
	});

	it("answers 400 INVALID_SCOPE for a scope outside the client's scopes", async () => {
		const res = await form(
			{ grant_type: "client_credentials", scope: "admin" },
			basic("svc-1", SECRET),
		);
		expect(res.statusCode).toBe(400);
		expect(res.json().code).toBe("INVALID_SCOPE");
	});

	it("rejects an extra body field with 400", async () => {
		const res = await form(
			{ grant_type: "client_credentials", extra: "x" },
			basic("svc-1", SECRET),
		);
		expect(res.statusCode).toBe(400);
	});

	it("rejects an unknown grant_type with 400", async () => {
		const res = await form({ grant_type: "password" }, basic("svc-1", SECRET));
		expect(res.statusCode).toBe(400);
	});

	it("rejects authorization_code fields under the client_credentials grant", async () => {
		const res = await form(
			{ grant_type: "client_credentials", code: "abc" },
			basic("svc-1", SECRET),
		);
		expect(res.statusCode).toBe(400);
	});

	it("sends no-store and no-cache on every error response", async () => {
		const responses = [
			await form({ grant_type: "client_credentials" }, basic("svc-1", "wrong-secret-xyz")),
			await form({ grant_type: "client_credentials", scope: "admin" }, basic("svc-1", SECRET)),
			await form({ grant_type: "client_credentials", extra: "x" }, basic("svc-1", SECRET)),
			await form({ grant_type: "password" }, basic("svc-1", SECRET)),
		];
		expect(responses.map((r) => r.statusCode)).toEqual([401, 400, 400, 400]);
		for (const res of responses) {
			expect(res.headers["cache-control"]).toBe("no-store");
			expect(res.headers.pragma).toBe("no-cache");
		}
	});

	it("issued service token is rejected as a Bearer on a user route", async () => {
		const issued = await form(
			{ grant_type: "client_credentials" },
			basic("svc-1", SECRET),
		);
		const res = await app.inject({
			method: "GET",
			url: "/authentication_api/api/v1/users/me",
			headers: { authorization: `Bearer ${issued.json().access_token}` },
		});
		expect(res.statusCode).toBe(401);
	});
});

describe("OAuthController client_credentials issuance log", () => {
	it("logs clientId, audience and scopes but never the secret or token", async () => {
		const clientCredentialsUC = {
			execute: vi.fn(async () => ({
				access_token: "tok-secret",
				token_type: "Bearer",
				expires_in: 300,
				scope: "billing:read:vetorthoplan",
				audience: "billing-api",
			})),
		};
		const controller = new OAuthController(
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			clientCredentialsUC as never,
		);
		const info = vi.fn();
		const send = vi.fn();
		const reply = {
			header: vi.fn(),
			status: vi.fn(() => ({ send })),
		};
		await controller.token(
			{
				body: { grant_type: "client_credentials" },
				headers: {
					authorization: `Basic ${Buffer.from("svc-1:pw-secret").toString("base64")}`,
				},
				log: { info },
			} as never,
			reply as never,
		);
		expect(info).toHaveBeenCalledWith(
			{
				clientId: "svc-1",
				audience: "billing-api",
				scopes: ["billing:read:vetorthoplan"],
			},
			"oauth_client_credentials_issued",
		);
		expect(JSON.stringify(info.mock.calls)).not.toContain("pw-secret");
		expect(JSON.stringify(info.mock.calls)).not.toContain("tok-secret");
		expect(send.mock.calls[0][0]).not.toHaveProperty("audience");
	});
});
