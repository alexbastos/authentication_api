import { describe, expect, it, vi } from "vitest";
import { RefreshToken } from "../../../domain/entities/refresh-token.entity.js";
import { RefreshTokenUseCase } from "./refresh-token.use-case.js";

function build(mfaVerifiedAt: Date | null) {
	const existing = new RefreshToken({
		id: "rt1",
		token: "digest",
		userId: "u1",
		family: "fam",
		audience: "aud",
		organizationId: null,
		productId: null,
		userAgent: null,
		ipAddress: null,
		deviceName: null,
		expiresAt: new Date(Date.now() + 86_400_000),
		createdAt: new Date(),
		revokedAt: null,
	});
	const tokenManager = {
		generateRefreshToken: vi.fn(() => "new"),
		generateAccessToken: vi.fn().mockResolvedValue("at"),
	};
	const useCase = new RefreshTokenUseCase(
		{
			findById: vi.fn().mockResolvedValue({
				id: "u1",
				email: "e",
				role: "ADMIN",
				isActive: true,
			}),
		} as never,
		{
			findByToken: vi.fn().mockResolvedValue(existing),
			revokeAllByFamily: vi.fn(),
			rotate: vi.fn().mockResolvedValue(true),
		} as never,
		tokenManager as never,
		7,
		{
			findByFamily: vi.fn().mockResolvedValue({
				id: "s1",
				userId: "u1",
				isActive: true,
				mfaVerifiedAt,
			}),
			revokeByFamily: vi.fn(),
			updateActivity: vi.fn(),
		} as never,
	);
	return { useCase, tokenManager };
}

describe("RefreshTokenUseCase amr claim", () => {
	it("refresh_keeps_amr_when_session_mfa_verified", async () => {
		const c = build(new Date());
		await c.useCase.execute({ refreshToken: "x" });
		expect(c.tokenManager.generateAccessToken).toHaveBeenCalledWith(
			expect.objectContaining({ amr: ["pwd", "mfa"] }),
		);
	});

	it("refresh_omits_amr_for_password_session", async () => {
		const c = build(null);
		await c.useCase.execute({ refreshToken: "x" });
		const payload = c.tokenManager.generateAccessToken.mock.calls[0][0];
		expect(payload).not.toHaveProperty("amr");
	});
});
