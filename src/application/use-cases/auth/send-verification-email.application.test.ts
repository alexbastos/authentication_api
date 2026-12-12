import { describe, expect, it, vi } from "vitest";
import { VerificationTokenType } from "../../../domain/entities/role.entity.js";
import { SendVerificationEmailUseCase } from "./send-verification-email.use-case.js";

const baseApp = {
	appUrl: "https://vet.example",
	productName: "Vet App",
	fromAddress: "no-reply@vet.example",
	logoUrl: null,
	products: [],
};
const user = { id: "u1", email: "a@x.com", name: "Ana" };

function setup() {
	const users = { findById: vi.fn().mockResolvedValue(user) } as never;
	const tokens = { deleteByUserId: vi.fn(), create: vi.fn() };
	const email = { sendVerificationEmail: vi.fn() };
	const uc = new SendVerificationEmailUseCase(
		users,
		tokens as never,
		email as never,
	);
	return { uc, tokens };
}

describe("SendVerificationEmailUseCase application binding", () => {
	it("binds the token to the application and scopes the cleanup", async () => {
		const { uc, tokens } = setup();
		await uc.execute({
			userId: "u1",
			application: { ...baseApp, id: "vetorthoplan" },
			expiryHours: 1,
		});
		expect(tokens.deleteByUserId).toHaveBeenCalledWith(
			"u1",
			VerificationTokenType.EMAIL_VERIFICATION,
			"vetorthoplan",
		);
		expect(tokens.create.mock.calls[0][0].applicationId).toBe("vetorthoplan");
	});

	it("legacy (no application) only clears tokens without application", async () => {
		const { uc, tokens } = setup();
		await uc.execute({
			userId: "u1",
			application: { ...baseApp, id: null },
			expiryHours: 1,
		});
		expect(tokens.deleteByUserId).toHaveBeenCalledWith(
			"u1",
			VerificationTokenType.EMAIL_VERIFICATION,
			null,
		);
		expect(tokens.create.mock.calls[0][0].applicationId).toBeNull();
	});
});
