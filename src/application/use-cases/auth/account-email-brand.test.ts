import { describe, expect, it, vi } from "vitest";
import { RequestPasswordResetUseCase } from "./request-password-reset.use-case.js";
import { SendVerificationEmailUseCase } from "./send-verification-email.use-case.js";

const application = {
	id: "vet",
	appUrl: "https://vet.example",
	productName: "Vet App",
	fromAddress: "no-reply@vet.example",
	logoUrl: null,
	products: [],
};
const user = { id: "u1", email: "a@x.com", name: "Ana", isActive: true };
const users = {
	findById: vi.fn().mockResolvedValue(user),
	findByEmail: vi.fn().mockResolvedValue(user),
} as never;
const tokens = {
	deleteByUserId: vi.fn(),
	create: vi.fn(),
} as never;

describe("account e-mail use cases pass the application as brand", () => {
	it("send verification", async () => {
		const email = { sendVerificationEmail: vi.fn() } as never as {
			sendVerificationEmail: ReturnType<typeof vi.fn>;
		};
		await new SendVerificationEmailUseCase(
			users,
			tokens,
			email as never,
		).execute({ userId: "u1", application, expiryHours: 1 });
		expect(email.sendVerificationEmail).toHaveBeenCalledWith(
			"a@x.com",
			"Ana",
			expect.any(String),
			application,
		);
	});

	it("password reset", async () => {
		const email = { sendPasswordResetEmail: vi.fn() };
		await new RequestPasswordResetUseCase(
			users,
			tokens,
			email as never,
		).execute({ email: "a@x.com", application, expiryHours: 1 });
		expect(email.sendPasswordResetEmail).toHaveBeenCalledWith(
			"a@x.com",
			"Ana",
			expect.any(String),
			application,
		);
	});
});
