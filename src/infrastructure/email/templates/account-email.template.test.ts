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

	it("reset email states the configured expiry with singular/plural", () => {
		const one = renderAccountEmail("reset", {
			name: "Ana",
			link,
			brand,
			expiresInHours: 1,
		});
		expect(one.html).toContain("1 hora.");
		expect(one.text).toContain("1 hora.");
		const many = renderAccountEmail("reset", {
			name: "Ana",
			link,
			brand,
			expiresInHours: 6,
		});
		expect(many.html).toContain("6 horas");
		expect(many.text).toContain("6 horas");
		expect(many.html).not.toContain("1 hora");
	});

	it("copy reads well with the default product name", () => {
		const d = { ...brand, productName: "Sua conta" };
		const v = renderAccountEmail("verify", { name: "Ana", link, brand: d });
		const r = renderAccountEmail("reset", {
			name: "Ana",
			link,
			brand: d,
			expiresInHours: 1,
		});
		for (const out of [v.html, v.text, r.html, r.text]) {
			expect(out).not.toMatch(/no Sua conta/);
		}
	});
});
