import { describe, expect, it, vi } from "vitest";
import {
	ApplicationMismatchError,
	InvalidVerificationTokenError,
} from "../../../domain/errors/domain-errors.js";
import { VerifyEmailUseCase } from "./verify-email.use-case.js";

function setup(tokenApplicationId: string | null | "none") {
	const token =
		tokenApplicationId === "none"
			? null
			: {
					id: "t1",
					userId: "u1",
					applicationId: tokenApplicationId,
					isUsed: false,
					isExpired: false,
				};
	const tokens = { findByTokenHash: vi.fn().mockResolvedValue(token) };
	const users = { findById: vi.fn().mockResolvedValue({ id: "u1", email: "a@x.com" }) };
	const security = { verifyEmailWithToken: vi.fn().mockResolvedValue(true) };
	const uc = new VerifyEmailUseCase(
		users as never,
		tokens as never,
		security as never,
	);
	return { uc, security, users };
}

describe("VerifyEmailUseCase application binding", () => {
	it("rejects a token issued for another application", async () => {
		const { uc, security } = setup("vetorthoplan");
		await expect(
			uc.execute({ token: "x", applicationId: "segundo-app" }),
		).rejects.toBeInstanceOf(ApplicationMismatchError);
		expect(security.verifyEmailWithToken).not.toHaveBeenCalled();
	});

	it("accepts when the input has no applicationId", async () => {
		const { uc, security } = setup("vetorthoplan");
		await uc.execute({ token: "x" });
		expect(security.verifyEmailWithToken).toHaveBeenCalled();
	});

	it("accepts a legacy token with any applicationId", async () => {
		const { uc, security } = setup(null);
		await uc.execute({ token: "x", applicationId: "vetorthoplan" });
		expect(security.verifyEmailWithToken).toHaveBeenCalled();
	});

	it("accepts a matching application", async () => {
		const { uc, security } = setup("vetorthoplan");
		await uc.execute({ token: "x", applicationId: "vetorthoplan" });
		expect(security.verifyEmailWithToken).toHaveBeenCalled();
	});

	it("invalid token keeps the generic error even with a wrong applicationId", async () => {
		const { uc } = setup("none");
		await expect(
			uc.execute({ token: "x", applicationId: "segundo-app" }),
		).rejects.toBeInstanceOf(InvalidVerificationTokenError);
	});
});
