import { describe, expect, it, vi } from "vitest";
import { createMfaRequiredMiddleware } from "./mfa-required.middleware.js";

function reply() {
	const send = vi.fn();
	const status = vi.fn(() => ({ send }));
	return { reply: { status } as never, status, send };
}

describe("createMfaRequiredMiddleware", () => {
	it("mfa_required_rejects_admin_without_amr", async () => {
		const r = reply();
		await createMfaRequiredMiddleware({ required: true })(
			{ user: { role: "ADMIN" } } as never,
			r.reply,
		);
		expect(r.status).toHaveBeenCalledWith(403);
		expect(r.send).toHaveBeenCalledWith(
			expect.objectContaining({ statusCode: 403, code: "MFA_REQUIRED" }),
		);
	});

	it("mfa_required_rejects_amr_without_mfa", async () => {
		const r = reply();
		await createMfaRequiredMiddleware({ required: true })(
			{ user: { role: "ADMIN", amr: ["pwd"] } } as never,
			r.reply,
		);
		expect(r.status).toHaveBeenCalledWith(403);
	});

	it("mfa_required_accepts_amr_mfa", async () => {
		const r = reply();
		await createMfaRequiredMiddleware({ required: true })(
			{ user: { role: "ADMIN", amr: ["pwd", "mfa"] } } as never,
			r.reply,
		);
		expect(r.status).not.toHaveBeenCalled();
	});

	it("mfa_required_noop_when_disabled", async () => {
		const r = reply();
		await createMfaRequiredMiddleware({ required: false })(
			{ user: { role: "ADMIN" } } as never,
			r.reply,
		);
		expect(r.status).not.toHaveBeenCalled();
	});
});
