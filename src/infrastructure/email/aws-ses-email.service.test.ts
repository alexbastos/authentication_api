import { SESClient } from "@aws-sdk/client-ses";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AwsSesEmailService } from "./aws-ses-email.service.js";

const vet = {
	appUrl: "https://vet.example",
	productName: "Vet App",
	fromAddress: "no-reply@vet.example",
	logoUrl: null,
};

function setup() {
	const send = vi
		.spyOn(SESClient.prototype, "send")
		.mockResolvedValue({} as never);
	const service = new AwsSesEmailService(
		"no-reply@global.example",
		"us-east-1",
	);
	const input = () =>
		send.mock.calls[0]?.[0].input as {
			Source: string;
			Message: {
				Subject: { Data: string };
				Body: { Html: { Data: string }; Text: { Data: string } };
			};
		};
	return { service, input };
}

describe("AwsSesEmailService", () => {
	afterEach(() => vi.restoreAllMocks());

	it("verification uses brand source and brand appUrl (not a global URL)", async () => {
		const { service, input } = setup();
		await service.sendVerificationEmail("u@x.com", "Ana", "tok en", vet);
		expect(input().Source).toBe("no-reply@vet.example");
		expect(input().Message.Body.Html.Data).toContain(
			"https://vet.example/verify-email?token=tok%20en",
		);
		expect(input().Message.Subject.Data).toContain("Vet App");
	});

	it("password reset uses brand appUrl", async () => {
		const { service, input } = setup();
		await service.sendPasswordResetEmail("u@x.com", "Ana", "tok", vet);
		expect(input().Source).toBe("no-reply@vet.example");
		expect(input().Message.Body.Html.Data).toContain(
			"https://vet.example/reset-password?token=tok",
		);
		expect(input().Message.Body.Text.Data).toContain(
			"https://vet.example/reset-password?token=tok",
		);
	});

	it("MFA code without brand falls back to the default source", async () => {
		const { service, input } = setup();
		await service.sendMfaCode("u@x.com", "Ana", "123456");
		expect(input().Source).toBe("no-reply@global.example");
	});
});
