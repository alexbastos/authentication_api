import { describe, expect, it, vi } from "vitest";
import { RefreshToken } from "../../../domain/entities/refresh-token.entity.js";
import { TokenRevokedError } from "../../../domain/errors/domain-errors.js";
import { RefreshTokenUseCase } from "./refresh-token.use-case.js";

function build(productId: string | null, entry: { isActive: boolean } | null, memberRole = "ADMIN") {
	const existing = new RefreshToken({
		id: "rt1",
		token: "digest",
		userId: "u1",
		family: "fam",
		audience: "aud-b",
		organizationId: "org-1",
		productId,
		userAgent: null,
		ipAddress: null,
		deviceName: null,
		expiresAt: new Date(Date.now() + 86_400_000),
		createdAt: new Date(),
		revokedAt: null,
	});
	const refreshRepo = {
		findByToken: vi.fn().mockResolvedValue(existing),
		revokeAllByFamily: vi.fn(),
		rotate: vi.fn().mockResolvedValue(true),
	};
	const sessionRepo = {
		findByFamily: vi
			.fn()
			.mockResolvedValue({ id: "s1", userId: "u1", isActive: true }),
		revokeByFamily: vi.fn(),
		updateActivity: vi.fn(),
	};
	const tokenManager = {
		generateRefreshToken: vi.fn(() => "new"),
		generateAccessToken: vi.fn().mockResolvedValue("at"),
	};
	const entries = { find: vi.fn().mockResolvedValue(entry) };
	const useCase = new RefreshTokenUseCase(
		{
			findById: vi
				.fn()
				.mockResolvedValue({
					id: "u1",
					email: "e",
					role: "USER",
					isActive: true,
				}),
		} as never,
		refreshRepo as never,
		tokenManager as never,
		7,
		sessionRepo as never,
		undefined,
		undefined,
		{
			findById: vi.fn().mockResolvedValue({ isActive: true }),
			findMember: vi.fn().mockResolvedValue({ userId: "u1", role: memberRole }),
		} as never,
		entries as never,
	);
	return { useCase, refreshRepo, sessionRepo, tokenManager, entries };
}

describe("RefreshTokenUseCase product entry revalidation", () => {
	it.each([
		["removed", null],
		["suspended", { isActive: false }],
	])(
		"revokes family and session when a bound token's entry is %s",
		async (_n, entry) => {
			const c = build("b", entry);
			await expect(
				c.useCase.execute({ refreshToken: "x" }),
			).rejects.toBeInstanceOf(TokenRevokedError);
			expect(c.entries.find).toHaveBeenCalledWith("org-1", "b");
			expect(c.refreshRepo.revokeAllByFamily).toHaveBeenCalledWith("fam");
			expect(c.sessionRepo.revokeByFamily).toHaveBeenCalledWith("fam");
			expect(c.refreshRepo.rotate).not.toHaveBeenCalled();
		},
	);

	it("keeps product_id, audience and binding when the entry is active", async () => {
		const c = build("b", { isActive: true });
		await c.useCase.execute({ refreshToken: "x" });
		expect(c.tokenManager.generateAccessToken).toHaveBeenCalledWith(
			expect.objectContaining({
				aud: "aud-b",
				productId: "b",
				organizationId: "org-1",
			}),
		);
		expect(c.refreshRepo.rotate.mock.calls[0][1].productId).toBe("b");
	});

	it("does not query entries for an unbound token", async () => {
		const c = build(null, null);
		await c.useCase.execute({ refreshToken: "x" });
		expect(c.entries.find).not.toHaveBeenCalled();
		expect(
			c.tokenManager.generateAccessToken.mock.calls[0][0].productId,
		).toBeUndefined();
	});
});

describe("RefreshTokenUseCase org_role", () => {
	it("emits the re-read membership role, not a stale one", async () => {
		const c = build("b", { isActive: true }, "MEMBER");
		await c.useCase.execute({ refreshToken: "x" });
		expect(c.tokenManager.generateAccessToken).toHaveBeenCalledWith(
			expect.objectContaining({ orgRole: "MEMBER" }),
		);
	});
});
