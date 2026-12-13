import { describe, expect, it } from "vitest";
import { EnvProductRegistry } from "./env-product-registry.js";

const defaults = {
	defaultProductId: "vetorthoplan",
	defaultAudience: "vetorthoplan-api",
	defaultName: "Sua conta",
};

describe("EnvProductRegistry", () => {
	it("exposes only the default product when AUTH_PRODUCTS is empty", () => {
		const registry = new EnvProductRegistry({ products: {}, ...defaults });
		expect(registry.resolve("vetorthoplan")).toEqual({
			id: "vetorthoplan",
			audience: "vetorthoplan-api",
			name: "Sua conta",
			termsVersion: null,
		});
		expect(registry.defaultProduct().id).toBe("vetorthoplan");
		expect(registry.resolve("segundo")).toBeNull();
	});

	it("never resolves prototype keys", () => {
		const registry = new EnvProductRegistry({ products: {}, ...defaults });
		expect(registry.resolve("constructor")).toBeNull();
		expect(registry.resolve("__proto__")).toBeNull();
		expect(registry.resolve("toString")).toBeNull();
	});

	it("resolves configured products with termsVersion", () => {
		const registry = new EnvProductRegistry({
			products: {
				vetorthoplan: { audience: "vet-api", name: "Vet" },
				segundo: {
					audience: "segundo-api",
					name: "Segundo",
					termsVersion: "2026-12",
				},
			},
			...defaults,
		});
		expect(registry.resolve("segundo")).toEqual({
			id: "segundo",
			audience: "segundo-api",
			name: "Segundo",
			termsVersion: "2026-12",
		});
		expect(registry.defaultProduct()).toEqual({
			id: "vetorthoplan",
			audience: "vet-api",
			name: "Vet",
			termsVersion: null,
		});
		expect(registry.resolve("constructor")).toBeNull();
	});
});
