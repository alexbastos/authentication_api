import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as jose from "jose";
import { afterEach, describe, expect, it } from "vitest";
import { Role } from "../../domain/entities/role.entity.js";
import { JoseTokenManager } from "./jose-token-manager.js";
import { type JwtKeySource, jwtKeySourceFromEnv } from "./jwt-key-source.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
	await Promise.all(
		temporaryDirectories
			.splice(0)
			.map((directory) => rm(directory, { recursive: true, force: true })),
	);
});

async function createManager() {
	const directory = await mkdtemp(
		join(tmpdir(), "authentication-api-mfa-token-"),
	);
	temporaryDirectories.push(directory);
	const { privateKey, publicKey } = await jose.generateKeyPair("RS256", {
		extractable: true,
	});
	const privateKeyPath = join(directory, "private.pem");
	const publicKeyPath = join(directory, "public.pem");
	await Promise.all([
		writeFile(privateKeyPath, await jose.exportPKCS8(privateKey)),
		writeFile(publicKeyPath, await jose.exportSPKI(publicKey)),
	]);

	return {
		manager: new JoseTokenManager(
			{
				privateKey: { path: privateKeyPath },
				publicKey: { path: publicKeyPath },
			},
			"test-issuer",
			"15m",
		),
		privateKey,
	};
}

describe("JoseTokenManager key sources", () => {
	it("issues and verifies tokens with keys given as PEM strings", async () => {
		const { privateKey, publicKey } = await jose.generateKeyPair("RS256", {
			extractable: true,
		});
		const keys: JwtKeySource = {
			privateKey: { pem: await jose.exportPKCS8(privateKey) },
			publicKey: { pem: await jose.exportSPKI(publicKey) },
		};
		const manager = new JoseTokenManager(keys, "test-issuer", "15m");
		const token = await manager.generateAccessToken({
			sub: "user-1",
			email: "user@example.com",
			role: Role.USER,
		});

		await expect(manager.verifyAccessToken(token)).resolves.toMatchObject({
			sub: "user-1",
		});
	});

	it("issues and verifies tokens with keys given as file paths", async () => {
		const { manager } = await createManager();
		const token = await manager.generateAccessToken({
			sub: "user-2",
			email: "user@example.com",
			role: Role.USER,
		});

		await expect(manager.verifyAccessToken(token)).resolves.toMatchObject({
			sub: "user-2",
		});
	});

	it("verifyKeys accepts escaped-newline PEMs with a trailing newline", async () => {
		const { privateKey, publicKey } = await jose.generateKeyPair("RS256", {
			extractable: true,
		});
		const toEscapedPem = (pem: string) =>
			`${pem.trim().replace(/\n/g, "\\n")}\n`;
		const manager = new JoseTokenManager(
			jwtKeySourceFromEnv({
				JWT_PRIVATE_KEY: toEscapedPem(await jose.exportPKCS8(privateKey)),
				JWT_PUBLIC_KEY: toEscapedPem(await jose.exportSPKI(publicKey)),
				JWT_PRIVATE_KEY_PATH: "./unused-private.pem",
				JWT_PUBLIC_KEY_PATH: "./unused-public.pem",
			}),
			"test-issuer",
		);

		await expect(manager.verifyKeys()).resolves.toBeUndefined();
	});

	it("verifyKeys accepts a matching key pair", async () => {
		const { manager } = await createManager();

		await expect(manager.verifyKeys()).resolves.toBeUndefined();
	});

	it("verifyKeys rejects a private key that does not match the public key", async () => {
		const first = await jose.generateKeyPair("RS256", { extractable: true });
		const second = await jose.generateKeyPair("RS256", { extractable: true });
		const manager = new JoseTokenManager(
			{
				privateKey: { pem: await jose.exportPKCS8(first.privateKey) },
				publicKey: { pem: await jose.exportSPKI(second.publicKey) },
			},
			"test-issuer",
		);

		const failure = await manager.verifyKeys().then(
			() => null,
			(error: Error) => error,
		);

		expect(failure?.message).toBe("JWT key pair is invalid or does not match");
		expect(failure?.message).not.toContain("BEGIN");
	});
});

describe("JoseTokenManager MFA tokens", () => {
	it("creates a minimal MFA-only token that cannot be verified as an access token", async () => {
		const { manager } = await createManager();
		const token = await manager.generateMfaToken({
			sub: "user-1",
			challengeId: "challenge-1",
			expiresInSeconds: 300,
		});
		const decoded = jose.decodeJwt(token);

		expect(decoded).toMatchObject({
			sub: "user-1",
			challengeId: "challenge-1",
			tokenUse: "mfa",
			aud: "mfa-challenge",
		});
		expect(decoded).not.toHaveProperty("email");
		expect(decoded).not.toHaveProperty("role");
		await expect(manager.verifyAccessToken(token)).rejects.toThrow();
		await expect(manager.verifyMfaToken(token)).resolves.toMatchObject({
			sub: "user-1",
			challengeId: "challenge-1",
			tokenUse: "mfa",
		});
	});

	it("returns the stable expiration error for an expired MFA token", async () => {
		const { manager } = await createManager();
		const token = await manager.generateMfaToken({
			sub: "user-1",
			challengeId: "challenge-1",
			expiresInSeconds: -1,
		});

		await expect(manager.verifyMfaToken(token)).rejects.toMatchObject({
			code: "MFA_TOKEN_EXPIRED",
		});
	});

	it("continues to verify normal access tokens", async () => {
		const { manager } = await createManager();
		const token = await manager.generateAccessToken({
			sub: "user-1",
			email: "user@example.com",
			role: Role.USER,
		});

		await expect(manager.verifyAccessToken(token)).resolves.toMatchObject({
			sub: "user-1",
			tokenUse: "access",
		});
	});

	it("rejects an access token issued for a different audience", async () => {
		const { manager } = await createManager();
		const token = await manager.generateAccessToken({
			sub: "user-1",
			email: "user@example.com",
			role: Role.USER,
			aud: "another-service",
		});

		await expect(manager.verifyAccessToken(token)).rejects.toThrow();
	});

	it("rejects an access token issued by a different issuer", async () => {
		const { manager, privateKey } = await createManager();
		const token = await new jose.SignJWT({
			email: "user@example.com",
			role: Role.USER,
			tokenUse: "access",
			jti: "jti-1",
		})
			.setProtectedHeader({ alg: "RS256" })
			.setSubject("user-1")
			.setIssuedAt()
			.setIssuer("another-issuer")
			.setAudience("authentication-api")
			.setExpirationTime("5m")
			.sign(privateKey);

		await expect(manager.verifyAccessToken(token)).rejects.toThrow();
	});

	it("rejects an access token signed with an unexpected algorithm", async () => {
		const { manager } = await createManager();
		const token = await new jose.SignJWT({
			email: "user@example.com",
			role: Role.USER,
			tokenUse: "access",
			jti: "jti-1",
		})
			.setProtectedHeader({ alg: "HS256" })
			.setSubject("user-1")
			.setIssuedAt()
			.setIssuer("test-issuer")
			.setAudience("authentication-api")
			.setExpirationTime("5m")
			.sign(new TextEncoder().encode("a-test-secret-with-at-least-32-bytes"));

		await expect(manager.verifyAccessToken(token)).rejects.toThrow();
	});
});

describe("JoseTokenManager product_id claim", () => {
	it("round-trips product_id and omits it when unbound", async () => {
		const { manager } = await createManager();
		const base = { sub: "u", email: "u@example.com", role: Role.USER, aud: "aud-b", organizationId: "org-1" };
		const bound = await manager.generateAccessToken({ ...base, productId: "b" });
		const unbound = await manager.generateAccessToken(base);

		const boundClaims = jose.decodeJwt(bound);
		expect(boundClaims.product_id).toBe("b");
		expect(jose.decodeJwt(unbound)).not.toHaveProperty("product_id");
		await expect(
			manager.verifyAccessToken(bound, { allowAnyAudience: true }),
		).resolves.toMatchObject({ productId: "b", organizationId: "org-1", aud: "aud-b" });
		const verifiedUnbound = await manager.verifyAccessToken(unbound, { allowAnyAudience: true });
		expect(verifiedUnbound.productId).toBeUndefined();
	});
});

describe("JoseTokenManager amr claim", () => {
	it("jose_round_trips_amr_claim", async () => {
		const { manager } = await createManager();
		const base = { sub: "u", email: "u@example.com", role: Role.ADMIN };
		const withAmr = await manager.generateAccessToken({ ...base, amr: ["pwd", "mfa"] });
		const without = await manager.generateAccessToken(base);

		expect(jose.decodeJwt(withAmr).amr).toEqual(["pwd", "mfa"]);
		expect(jose.decodeJwt(without)).not.toHaveProperty("amr");
		await expect(manager.verifyAccessToken(withAmr)).resolves.toMatchObject({ amr: ["pwd", "mfa"] });
		expect((await manager.verifyAccessToken(without)).amr).toBeUndefined();
	});
});

describe("JoseTokenManager org_role claim", () => {
	const base = { sub: "u", email: "u@example.com", role: Role.USER, aud: "aud-b" };

	it.each(["OWNER", "ADMIN", "MEMBER", "VIEWER"] as const)(
		"round-trips org_role %s",
		async (orgRole) => {
			const { manager } = await createManager();
			const token = await manager.generateAccessToken({ ...base, organizationId: "org-1", orgRole });
			expect(jose.decodeJwt(token).org_role).toBe(orgRole);
			await expect(
				manager.verifyAccessToken(token, { allowAnyAudience: true }),
			).resolves.toMatchObject({ orgRole });
		},
	);

	it("omits org_role on tokens without organization", async () => {
		const { manager } = await createManager();
		const token = await manager.generateAccessToken(base);
		expect(jose.decodeJwt(token)).not.toHaveProperty("org_role");
		const verified = await manager.verifyAccessToken(token, { allowAnyAudience: true });
		expect(verified.orgRole).toBeUndefined();
	});

	it.each([["ROOT"], [5], [null]])("rejects org_role %j", async (bad) => {
		const { manager, privateKey } = await createManager();
		const token = await new jose.SignJWT({
			email: "u@example.com",
			role: Role.USER,
			tokenUse: "access",
			jti: "jti-1",
			org_role: bad,
		})
			.setProtectedHeader({ alg: "RS256" })
			.setSubject("u")
			.setIssuedAt()
			.setIssuer("test-issuer")
			.setAudience("authentication-api")
			.setExpirationTime("5m")
			.sign(privateKey);
		await expect(manager.verifyAccessToken(token, { allowAnyAudience: true })).rejects.toThrow();
	});
});

describe("JoseTokenManager service tokens", () => {
	const claims = {
		clientId: "client-svc-1",
		audience: "billing-api",
		scopes: ["billing:read:vetorthoplan"],
	};

	async function createPair() {
		const { privateKey, publicKey } = await jose.generateKeyPair("RS256", {
			extractable: true,
		});
		const manager = new JoseTokenManager(
			{
				privateKey: { pem: await jose.exportPKCS8(privateKey) },
				publicKey: { pem: await jose.exportSPKI(publicKey) },
			},
			"test-issuer",
			"15m",
			"authentication-api",
			300,
		);
		return { manager, publicKey };
	}

	it("signs a service token verifiable with the JWKS for the requested audience", async () => {
		const { manager, publicKey } = await createPair();
		const { token, expiresIn } = await manager.generateServiceToken(claims);
		expect(expiresIn).toBe(300);
		const header = jose.decodeProtectedHeader(token);
		expect(header).toMatchObject({ alg: "RS256", kid: "auth-key-1" });
		const { payload } = await jose.jwtVerify(token, publicKey, {
			issuer: "test-issuer",
			audience: "billing-api",
			algorithms: ["RS256"],
		});
		expect(payload.sub).toBe("client-svc-1");
		expect(payload.scopes).toEqual(["billing:read:vetorthoplan"]);
		expect(payload.tokenUse).toBe("service");
		expect(typeof payload.jti).toBe("string");
		expect((payload.exp as number) - (payload.iat as number)).toBe(300);
	});

	it("service token carries no user or organization claims", async () => {
		const { manager } = await createPair();
		const { token } = await manager.generateServiceToken(claims);
		const decoded = jose.decodeJwt(token);
		for (const key of ["email", "role", "sid", "org_id", "org_role", "product_id"]) {
			expect(decoded).not.toHaveProperty(key);
		}
	});

	it("verifyAccessToken rejects a service token even with allowAnyAudience", async () => {
		const { manager } = await createPair();
		const { token } = await manager.generateServiceToken({
			...claims,
			audience: "authentication-api",
		});
		await expect(manager.verifyAccessToken(token)).rejects.toThrow();
		await expect(
			manager.verifyAccessToken(token, { allowAnyAudience: true }),
		).rejects.toThrow();
	});
});
