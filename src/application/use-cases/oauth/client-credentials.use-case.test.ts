import { describe, expect, it, vi } from "vitest";
import { ClientApp } from "../../../domain/entities/client-app.entity.js";
import {
	InvalidOAuthClientError,
	InvalidScopeError,
} from "../../../domain/errors/domain-errors.js";
import { ClientCredentialsUseCase } from "./client-credentials.use-case.js";

const SCOPES = ["billing:read:vetorthoplan", "billing:read:other"];

function makeClient(overrides: Record<string, unknown> = {}) {
	return new ClientApp({
		id: "id-1",
		name: "orthovetia_backend",
		clientId: "svc-1",
		clientSecret: "hash:good-secret",
		redirectUrls: [],
		isActive: true,
		grantTypes: ["client_credentials"],
		scopes: SCOPES,
		tokenEndpointAuth: "client_secret_basic",
		serviceAudience: "billing-api",
		createdAt: new Date(),
		updatedAt: new Date(),
		...overrides,
	});
}

function setup(client: ClientApp | null = makeClient()) {
	const repo = { findByClientId: vi.fn(async () => client) };
	const hasher = {
		hash: vi.fn(async (plain: string) => `hash:${plain}`),
		compare: vi.fn(
			async (plain: string, hashed: string) => hashed === `hash:${plain}`,
		),
	};
	const tokenManager = {
		generateServiceToken: vi.fn(async () => ({
			token: "service.jwt",
			expiresIn: 300,
		})),
	};
	const uc = new ClientCredentialsUseCase(
		repo as never,
		tokenManager as never,
		hasher as never,
	);
	return { uc, repo, hasher, tokenManager };
}

const base = {
	clientId: "svc-1",
	clientSecret: "good-secret",
	clientAuthMethod: "basic" as const,
};

describe("ClientCredentialsUseCase", () => {
	it("issues a billing-api token with all client scopes when scope is omitted", async () => {
		const { uc, tokenManager } = setup();
		const out = await uc.execute(base);
		expect(tokenManager.generateServiceToken).toHaveBeenCalledWith({
			clientId: "svc-1",
			audience: "billing-api",
			scopes: SCOPES,
		});
		expect(out).toEqual({
			access_token: "service.jwt",
			token_type: "Bearer",
			expires_in: 300,
			scope: SCOPES.join(" "),
			audience: "billing-api",
		});
	});

	it("narrows to the requested subset", async () => {
		const { uc, tokenManager } = setup();
		const out = await uc.execute({
			...base,
			scope: "billing:read:vetorthoplan",
		});
		expect(tokenManager.generateServiceToken).toHaveBeenCalledWith(
			expect.objectContaining({ scopes: ["billing:read:vetorthoplan"] }),
		);
		expect(out.scope).toBe("billing:read:vetorthoplan");
	});

	it.each([
		["outside the client's scopes", "billing:read:vetorthoplan admin"],
		["empty", "   "],
	])("rejects scope %s (INVALID_SCOPE)", async (_n, scope) => {
		const { uc, tokenManager } = setup();
		await expect(uc.execute({ ...base, scope })).rejects.toBeInstanceOf(
			InvalidScopeError,
		);
		expect(tokenManager.generateServiceToken).not.toHaveBeenCalled();
	});

	it.each([
		["unknown client", null, base],
		["inactive client", makeClient({ isActive: false }), base],
		[
			"grant not allowed",
			makeClient({ grantTypes: ["authorization_code"] }),
			base,
		],
		["no serviceAudience", makeClient({ serviceAudience: null }), base],
		[
			"wrong secret",
			makeClient(),
			{ ...base, clientSecret: "bad" },
		],
		[
			"missing secret",
			makeClient(),
			{ ...base, clientSecret: undefined },
		],
		[
			"post method for basic client",
			makeClient(),
			{ ...base, clientAuthMethod: "post" as const },
		],
		[
			"none method",
			makeClient(),
			{ ...base, clientAuthMethod: "none" as const },
		],
	])("INVALID_CLIENT: %s", async (_n, client, input) => {
		const { uc, tokenManager } = setup(client);
		await expect(uc.execute(input)).rejects.toBeInstanceOf(
			InvalidOAuthClientError,
		);
		expect(tokenManager.generateServiceToken).not.toHaveBeenCalled();
	});

	it("compares a dummy hash when the client does not exist", async () => {
		const { uc, hasher } = setup(null);
		await expect(uc.execute(base)).rejects.toBeInstanceOf(
			InvalidOAuthClientError,
		);
		expect(hasher.compare).toHaveBeenCalledTimes(1);
		expect(hasher.compare).not.toHaveBeenCalledWith(
			"good-secret",
			"hash:good-secret",
		);
	});

	it("accepts post auth for a client_secret_post client", async () => {
		const { uc } = setup(makeClient({ tokenEndpointAuth: "client_secret_post" }));
		const out = await uc.execute({ ...base, clientAuthMethod: "post" });
		expect(out.token_type).toBe("Bearer");
	});
});
