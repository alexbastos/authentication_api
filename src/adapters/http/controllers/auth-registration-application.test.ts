import { describe, expect, it, vi } from "vitest";
import type {
	ApplicationContext,
	IApplicationRegistry,
} from "../../../application/ports/application-registry.port.js";
import { AuthController } from "./auth.controller.js";

function context(id: string | null, appUrl: string): ApplicationContext {
	return {
		id,
		appUrl,
		productName: id ?? "Default",
		fromAddress: "no-reply@example.com",
		logoUrl: null,
		products: [],
	};
}

const known: Record<string, ApplicationContext> = {
	vetorthoplan: context("vetorthoplan", "https://vet.example"),
};

const fakeRegistry: IApplicationRegistry = {
	resolve: (id) =>
		id === undefined
			? context(null, "https://default.example")
			: (known[id] ?? null),
	isKnown: (id) => id in known,
};

function createController() {
	const register = vi.fn().mockResolvedValue({ id: "user-1" });
	const resend = vi.fn().mockResolvedValue({
		message: "If the account exists, a verification email was sent",
	});
	const passwordReset = vi.fn().mockResolvedValue({
		message: "If the account exists, a reset email was sent",
	});
	const verifyEmail = vi.fn().mockResolvedValue({ message: "ok" });
	const controller = new AuthController(
		{} as never,
		{} as never,
		{} as never,
		{} as never,
		{} as never,
		{ execute: register } as never,
		{} as never,
		{ execute: verifyEmail } as never,
		{ execute: resend } as never,
		{ execute: passwordReset } as never,
		{} as never,
		{} as never,
		fakeRegistry,
		24,
		1,
	);
	return { controller, register, resend, passwordReset, verifyEmail };
}

function createReply() {
	const reply = {
		status: vi.fn(),
		send: vi.fn(),
	};
	reply.status.mockReturnValue(reply);
	reply.send.mockReturnValue(reply);
	return reply;
}

const registerBody = {
	name: "Synthetic user",
	email: "user@example.com",
	password: "StrongPassword123!",
};
const emailBody = { email: "user@example.com" };

const cases = [
	{
		name: "register",
		body: registerBody,
		call: (c: AuthController, b: never, r: never) => c.register(b, r),
		uc: (h: ReturnType<typeof createController>) => h.register,
	},
	{
		name: "resendVerification",
		body: emailBody,
		call: (c: AuthController, b: never, r: never) => c.resendVerification(b, r),
		uc: (h: ReturnType<typeof createController>) => h.resend,
	},
	{
		name: "forgotPassword",
		body: emailBody,
		call: (c: AuthController, b: never, r: never) => c.forgotPassword(b, r),
		uc: (h: ReturnType<typeof createController>) => h.passwordReset,
	},
];

describe.each(cases)("$name application resolution", (tc) => {
	it("passes the registry context of the selected application", async () => {
		const h = createController();
		const reply = createReply();
		await tc.call(
			h.controller,
			{ body: { ...tc.body, applicationId: "vetorthoplan" } } as never,
			reply as never,
		);
		expect(tc.uc(h)).toHaveBeenCalledWith(
			expect.objectContaining({ application: known.vetorthoplan }),
		);
	});

	it("uses the legacy context (id null) when applicationId is omitted", async () => {
		const h = createController();
		const reply = createReply();
		await tc.call(h.controller, { body: tc.body } as never, reply as never);
		const arg = tc.uc(h).mock.calls[0][0];
		expect(arg.application.id).toBeNull();
		expect(arg.application.appUrl).toBe("https://default.example");
	});

	it("rejects an unknown application with 400 before running the use case", async () => {
		const h = createController();
		const reply = createReply();
		await tc.call(
			h.controller,
			{ body: { ...tc.body, applicationId: "unknown" } } as never,
			reply as never,
		);
		expect(tc.uc(h)).not.toHaveBeenCalled();
		expect(reply.status).toHaveBeenCalledWith(400);
		expect(reply.send).toHaveBeenCalledWith(
			expect.objectContaining({ code: "AUTH_APP_URL_UNCONFIGURED" }),
		);
	});
});

describe("verifyEmail application resolution", () => {
	it("rejects an unknown applicationId with 400 before running the use case", async () => {
		const h = createController();
		const reply = createReply();
		await h.controller.verifyEmail(
			{ body: { token: "t", applicationId: "unknown" } } as never,
			reply as never,
		);
		expect(h.verifyEmail).not.toHaveBeenCalled();
		expect(reply.status).toHaveBeenCalledWith(400);
		expect(reply.send).toHaveBeenCalledWith(
			expect.objectContaining({ code: "AUTH_APP_URL_UNCONFIGURED" }),
		);
	});

	it("runs the use case with a known applicationId", async () => {
		const h = createController();
		const reply = createReply();
		await h.controller.verifyEmail(
			{ body: { token: "t", applicationId: "vetorthoplan" } } as never,
			reply as never,
		);
		expect(h.verifyEmail).toHaveBeenCalledWith({
			token: "t",
			applicationId: "vetorthoplan",
		});
		expect(reply.status).toHaveBeenCalledWith(200);
	});
});
