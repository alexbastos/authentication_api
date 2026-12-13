import { describe, expect, it, vi } from "vitest";
import { CompleteMfaLoginUseCase } from "./complete-mfa-login.use-case.js";

describe("CompleteMfaLoginUseCase", () => {
	it("complete_mfa_login_sets_session_mfa_verified_at", async () => {
		const create = vi.fn(async (session) => session);
		const tokenManager = {
			generateAccessToken: vi.fn().mockResolvedValue("at"),
			generateRefreshToken: vi.fn(() => "rt"),
		};
		const useCase = new CompleteMfaLoginUseCase(
			{ execute: vi.fn().mockResolvedValue(undefined) } as never,
			{
				getActive: vi.fn().mockResolvedValue({ userId: "u1", challengeId: "c1" }),
				assertMethodAllowed: vi.fn(),
				consume: vi.fn(),
			} as never,
			tokenManager as never,
			{
				findById: vi.fn().mockResolvedValue({
					id: "u1",
					name: "n",
					email: "e@x.com",
					role: "ADMIN",
					isActive: true,
					emailVerified: true,
				}),
				update: vi.fn(),
			} as never,
			{ create: vi.fn() } as never,
			7,
			undefined,
			undefined,
			{ create } as never,
		);

		await useCase.execute({ mfaToken: "m", code: "123456", method: "totp" as never });

		expect(create.mock.calls[0][0].mfaVerifiedAt).toBeInstanceOf(Date);
		expect(tokenManager.generateAccessToken).toHaveBeenCalledWith(
			expect.objectContaining({ amr: ["pwd", "mfa"] }),
		);
	});
});
