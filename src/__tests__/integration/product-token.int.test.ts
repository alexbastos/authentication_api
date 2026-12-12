import type { PrismaClient } from "@prisma/client";
import { exportPKCS8, exportSPKI, generateKeyPair } from "jose";
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import { IssueOrganizationTokenUseCase } from "../../application/use-cases/auth/issue-organization-token.use-case.js";
import { RefreshTokenUseCase } from "../../application/use-cases/auth/refresh-token.use-case.js";
import { Role } from "../../domain/entities/role.entity.js";
import { EnvProductRegistry } from "../../infrastructure/config/env-product-registry.js";
import { PrismaOrganizationProductRepository } from "../../infrastructure/database/repositories/prisma-organization-product.repository.js";
import { PrismaOrganizationRepository } from "../../infrastructure/database/repositories/prisma-organization.repository.js";
import { PrismaRefreshTokenRepository } from "../../infrastructure/database/repositories/prisma-refresh-token.repository.js";
import { PrismaSessionRepository } from "../../infrastructure/database/repositories/prisma-session.repository.js";
import { PrismaUserRepository } from "../../infrastructure/database/repositories/prisma-user.repository.js";
import { JoseTokenManager } from "../../infrastructure/security/jose-token-manager.js";
import { SecureTokenService } from "../../infrastructure/security/secure-token.service.js";
import { resetDb, testPrisma } from "./helpers/db";

describe.skipIf(!process.env.DATABASE_URL_TEST)(
	"E3 gate: product-scoped organization tokens",
	() => {
		let p: PrismaClient;
		let tokenManager: JoseTokenManager;
		let entries: PrismaOrganizationProductRepository;
		let refreshRepo: PrismaRefreshTokenRepository;
		let issue: (
			enforcement?: "observe" | "enforce",
		) => IssueOrganizationTokenUseCase;
		let refresh: RefreshTokenUseCase;
		let userId: string;
		let outsiderId: string;
		let organizationId: string;
		const onWouldBlock = vi.fn();

		const registry = new EnvProductRegistry({
			products: {
				a: { audience: "aud-a", name: "Product A" },
				b: { audience: "aud-b", name: "Product B" },
			},
			defaultProductId: "a",
			defaultAudience: "unused",
			defaultName: "unused",
		});

		const input = (over: Record<string, unknown> = {}) => ({
			userId,
			email: "ana@example.com",
			role: Role.USER,
			organizationId,
			...over,
		});

		beforeAll(async () => {
			p = testPrisma();
			const { privateKey, publicKey } = await generateKeyPair("RS256", {
				extractable: true,
			});
			tokenManager = new JoseTokenManager(
				{
					privateKey: { pem: await exportPKCS8(privateKey) },
					publicKey: { pem: await exportSPKI(publicKey) },
				},
				"test-issuer",
				"15m",
			);
			entries = new PrismaOrganizationProductRepository(p);
			refreshRepo = new PrismaRefreshTokenRepository(p);
			const orgRepo = new PrismaOrganizationRepository(p);
			const sessions = new PrismaSessionRepository(p);
			const secure = new SecureTokenService();
			const geo = { lookup: () => null };
			issue = (enforcement = "observe") =>
				new IssueOrganizationTokenUseCase(
					orgRepo,
					refreshRepo,
					sessions,
					tokenManager,
					geo as never,
					secure,
					registry,
					entries,
					enforcement,
					onWouldBlock,
					7,
					900,
				);
			refresh = new RefreshTokenUseCase(
				new PrismaUserRepository(p),
				refreshRepo,
				tokenManager,
				7,
				sessions,
				geo as never,
				secure,
				orgRepo,
				entries,
			);
		});

		beforeEach(async () => {
			await resetDb(p);
			onWouldBlock.mockReset();
			const u = await p.user.create({
				data: { name: "Ana", email: "ana@example.com", emailVerified: true },
			});
			userId = u.id;
			const o = await p.user.create({
				data: { name: "Out", email: "out@example.com", emailVerified: true },
			});
			outsiderId = o.id;
			const org = await p.organization.create({
				data: { name: "Clinica", slug: "clinica" },
			});
			organizationId = org.id;
			await p.organizationMember.create({
				data: { organizationId, userId, role: "OWNER" },
			});
			await entries.enter({
				organizationId,
				productId: "a",
				createdBy: userId,
				consent: null,
			});
		});

		afterAll(async () => {
			await p.$disconnect();
		});

		it("refuses a token for a product the organization has not entered (403 PRODUCT_NOT_ENABLED)", async () => {
			await expect(
				issue().execute(input({ productId: "b" })),
			).rejects.toMatchObject({
				code: "PRODUCT_NOT_ENABLED",
			});
			expect(await p.session.count()).toBe(0);
			expect(await p.refreshToken.count()).toBe(0);
		});

		it("issues a token for product A with A's audience and product_id", async () => {
			const out = await issue().execute(input({ productId: "a" }));
			const claims = await tokenManager.verifyAccessToken(out.accessToken, {
				allowAnyAudience: true,
			});
			expect(claims.aud).toBe("aud-a");
			expect(claims.productId).toBe("a");
			expect(claims.organizationId).toBe(organizationId);
			const row = await p.refreshToken.findFirstOrThrow();
			expect(row.productId).toBe("a");
			expect(row.audience).toBe("aud-a");
		});

		it("INDIVIDUAL organization: owner enters a product and gets a product token", async () => {
			const solo = await p.organization.create({
				data: { name: "Solo", slug: "solo", type: "INDIVIDUAL" },
			});
			await p.organizationMember.create({
				data: { organizationId: solo.id, userId, role: "OWNER" },
			});
			await entries.enter({
				organizationId: solo.id,
				productId: "b",
				createdBy: userId,
				consent: null,
			});
			const out = await issue().execute(
				input({ organizationId: solo.id, productId: "b" }),
			);
			const claims = await tokenManager.verifyAccessToken(out.accessToken, {
				allowAnyAudience: true,
			});
			expect(claims).toMatchObject({
				aud: "aud-b",
				productId: "b",
				organizationId: solo.id,
			});
		});

		it("does not reveal products to non-members", async () => {
			await expect(
				issue().execute(input({ userId: outsiderId, productId: "b" })),
			).rejects.toMatchObject({ code: "NOT_ORGANIZATION_MEMBER" });
		});

		it("rejects an unknown product with UNKNOWN_PRODUCT", async () => {
			await expect(
				issue().execute(input({ productId: "nope" })),
			).rejects.toMatchObject({
				code: "UNKNOWN_PRODUCT",
			});
		});

		it("observe: legacy call issues an unbound default-audience token", async () => {
			await p.organizationProduct.deleteMany({});
			const out = await issue("observe").execute(input());
			const claims = await tokenManager.verifyAccessToken(out.accessToken, {
				allowAnyAudience: true,
			});
			expect(claims.aud).toBe("aud-a");
			expect(claims.productId).toBeUndefined();
			expect((await p.refreshToken.findFirstOrThrow()).productId).toBeNull();
			expect(onWouldBlock).toHaveBeenCalledWith({
				event: "product_entry_would_block",
				organizationId,
				productId: "a",
			});
		});

		it("refresh keeps the product binding while the entry is active", async () => {
			const out = await issue().execute(input({ productId: "a" }));
			const refreshed = await refresh.execute({
				refreshToken: out.refreshToken,
			});
			const claims = await tokenManager.verifyAccessToken(
				refreshed.accessToken,
				{ allowAnyAudience: true },
			);
			expect(claims).toMatchObject({
				aud: "aud-a",
				productId: "a",
				organizationId,
			});
			const rows = await p.refreshToken.findMany({
				where: { revokedAt: null },
			});
			expect(rows).toHaveLength(1);
			expect(rows[0].productId).toBe("a");
		});

		it("refresh revokes family and session when the entry disappears", async () => {
			const out = await issue().execute(input({ productId: "a" }));
			await p.organizationProduct.deleteMany({});
			await expect(
				refresh.execute({ refreshToken: out.refreshToken }),
			).rejects.toMatchObject({
				code: "TOKEN_REVOKED",
			});
			expect(await p.refreshToken.count({ where: { revokedAt: null } })).toBe(
				0,
			);
			expect(await p.session.count({ where: { revokedAt: null } })).toBe(0);
		});

		it("refresh of an unbound token does not depend on entries", async () => {
			await p.organizationProduct.deleteMany({});
			const out = await issue("observe").execute(input());
			await expect(
				refresh.execute({ refreshToken: out.refreshToken }),
			).resolves.toBeTruthy();
		});
	},
);
