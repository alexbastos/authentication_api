import { describe, expect, it } from "vitest";
import { renderAccountEmail } from "./account-email.template.js";

const brand = {
	appUrl: "https://vet.example",
	productName: "Vet App",
	fromAddress: "no-reply@vet.example",
	logoUrl: "https://cdn.vet.example/logo.png" as string | null,
};
const link = "https://vet.example/verify-email?token=abc&x=1";

describe("renderAccountEmail", () => {
	it("escapes name and productName in HTML", () => {
		const r = renderAccountEmail("verify", {
			name: "<script>alert(1)</script>",
			link,
			brand: { ...brand, productName: 'A<b>"&' },
		});
		expect(r.html).not.toContain("<script>");
		expect(r.html).toContain("&lt;script&gt;");
		expect(r.html).not.toContain("A<b>");
	});

	it("escapes the link in href and body", () => {
		const r = renderAccountEmail("verify", { name: "Ana", link, brand });
		expect(r.html).toContain(
			'href="https://vet.example/verify-email?token=abc&amp;x=1"',
		);
		expect(r.html).not.toContain('&x=1');
	});

	it("omits <img> when logoUrl is null and escapes it otherwise", () => {
		expect(
			renderAccountEmail("reset", {
				name: "Ana",
				link,
				brand: { ...brand, logoUrl: null },
			}).html,
		).not.toContain("<img");
		const withLogo = renderAccountEmail("reset", {
			name: "Ana",
			link,
			brand: { ...brand, logoUrl: 'https://x.example/a.png?a=1&b="2' },
		});
		expect(withLogo.html).toContain("<img");
		expect(withLogo.html).toContain("a=1&amp;b=&quot;2");
	});

	it("subject contains productName and has no CR/LF", () => {
		const v = renderAccountEmail("verify", {
			name: "Ana",
			link,
			brand: { ...brand, productName: "Vet\r\nBcc: x@y.z" },
		});
		expect(v.subject).toContain("Vet");
		expect(v.subject).not.toMatch(/[\r\n]/);
		expect(
			renderAccountEmail("reset", { name: "Ana", link, brand }).subject,
		).toContain("Vet App");
	});

	it("provides a plain-text alternative with the raw link", () => {
		const r = renderAccountEmail("reset", { name: "Ana", link, brand });
		expect(r.text).toContain(link);
	});
});
