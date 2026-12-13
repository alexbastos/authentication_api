import { describe, expect, it } from "vitest";
import { validateApplicationConfig } from "./application-config-validator.js";

const dev = { production: false, allowedSenderDomains: [] as string[], productExists: () => true };
const prod = { ...dev, production: true, allowedSenderDomains: ["captagov.com.br"] };

describe("validateApplicationConfig", () => {
	it("rejects http in production", () => {
		expect(validateApplicationConfig({ appUrl: "http://app.example.com" }, prod)).toHaveLength(1);
		expect(validateApplicationConfig({ appUrl: "http://localhost:3000" }, prod)).toHaveLength(1);
	});
	it("accepts http://localhost and 127.0.0.1 outside production", () => {
		expect(validateApplicationConfig({ appUrl: "http://localhost:3000" }, dev)).toEqual([]);
		expect(validateApplicationConfig({ appUrl: "http://127.0.0.1:3000" }, dev)).toEqual([]);
		expect(validateApplicationConfig({ appUrl: "http://evil.example.com" }, dev)).toHaveLength(1);
	});
	it("rejects credentials without echoing them", () => {
		const errors = validateApplicationConfig({ appUrl: "https://user:s3cret@app.example.com" }, prod);
		expect(errors).toHaveLength(1);
		expect(errors.join()).not.toContain("s3cret");
	});
	it("rejects fragments but accepts an empty hash", () => {
		expect(validateApplicationConfig({ appUrl: "https://app.example.com/#frag" }, prod)).toHaveLength(1);
		expect(validateApplicationConfig({ appUrl: "https://app.example.com/#" }, prod)).toEqual([]);
		expect(validateApplicationConfig({ appUrl: "https://app.example.com/" }, prod)).toEqual([]);
	});
	it("rejects http logoUrl even outside production", () => {
		expect(validateApplicationConfig({ logoUrl: "http://localhost/logo.png" }, dev)).toHaveLength(1);
		expect(validateApplicationConfig({ logoUrl: "https://cdn.example.com/logo.png" }, dev)).toEqual([]);
	});
	it("enforces allowed sender domains in production only", () => {
		expect(validateApplicationConfig({ fromAddress: "x@evil.com" }, prod)).toHaveLength(1);
		expect(validateApplicationConfig({ fromAddress: "X@CaptaGov.com.br" }, prod)).toEqual([]);
		expect(validateApplicationConfig({ fromAddress: "x@evil.com" }, dev)).toEqual([]);
	});
	it("rejects unknown products", () => {
		const ctx = { ...dev, productExists: (id: string) => id === "known" };
		expect(validateApplicationConfig({ products: ["known", "nope"] }, ctx)).toHaveLength(1);
	});

	it("app_url_with_query_rejected", () => {
		expect(validateApplicationConfig({ appUrl: "https://app.example.com/?a=1" }, prod)).toHaveLength(1);
		expect(validateApplicationConfig({ appUrl: "https://app.example.com/path" }, prod)).toEqual([]);
	});
	it("from_address_with_crlf_rejected", () => {
		for (const v of ["a@b.com\r\nBcc: x@y.com", "a@b.com\n", "a b@c.com", "a@b.com, c@d.com"]) {
			expect(validateApplicationConfig({ fromAddress: v }, dev)).toHaveLength(1);
		}
	});
	it("from_address_without_domain_dot_rejected", () => {
		for (const v of ["a@localhost", "@b.com", "a@", "a@@b.com", "a@b..com", "plain"]) {
			expect(validateApplicationConfig({ fromAddress: v }, dev)).toHaveLength(1);
		}
		expect(validateApplicationConfig({ fromAddress: "no-reply@app.example.com" }, dev)).toEqual([]);
	});
});
