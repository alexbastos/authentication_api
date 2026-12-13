import { describe, expect, it } from "vitest";
import { buildAccountLink } from "./account-link.js";
import { TemplateEmailPreviewRenderer } from "./template-email-preview.renderer.js";

const brand = { appUrl: "https://app.example.com/", productName: "Prod", fromAddress: "a@example.com", logoUrl: null };

describe("TemplateEmailPreviewRenderer", () => {
	it("uses the shared link builder with the PREVIEW token", () => {
		const r = new TemplateEmailPreviewRenderer().render("verify", brand);
		expect(r.link).toBe(buildAccountLink(brand, "verify", "PREVIEW"));
		expect(r.link).toBe("https://app.example.com/verify-email?token=PREVIEW");
		expect(r.html).toContain(r.link);
		expect(r.subject).toContain("Prod");
	});

	it("renders reset with its own path and a sample name", () => {
		const r = new TemplateEmailPreviewRenderer(2).render("reset", brand);
		expect(r.link).toBe("https://app.example.com/reset-password?token=PREVIEW");
		expect(r.html).toContain("Nome de exemplo");
	});

	it("escapes the product name", () => {
		const r = new TemplateEmailPreviewRenderer().render("verify", { ...brand, productName: "<script>x</script>" });
		expect(r.html).toContain("&lt;script&gt;");
		expect(r.html).not.toContain("<script>");
	});
});
