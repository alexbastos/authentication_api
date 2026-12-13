import { describe, expect, it, vi } from "vitest";
import { ConfigSnapshotService } from "../../application/services/config-snapshot.service.js";
import type { ProductConfig } from "../../domain/entities/index.js";
import { EnvProductRegistry } from "./env-product-registry.js";
import { LayeredProductRegistry } from "./layered-product-registry.js";

const dbProduct = (id: string, audience: string): ProductConfig => ({
	productId: id,
	audience,
	name: `DB ${id}`,
	termsVersion: null,
	version: 1,
	createdAt: new Date(),
	updatedAt: new Date(),
	updatedBy: "u",
});

const env = new EnvProductRegistry({
	products: {
		vetorthoplan: { audience: "vet-env", name: "Vet Env", termsVersion: "v1" },
		other: { audience: "other-env", name: "Other Env" },
	},
	defaultProductId: "vetorthoplan",
	defaultAudience: "vet-env",
	defaultName: "Vet",
});

async function build(products: ProductConfig[], enabled = true) {
	const repo = {
		listApplications: vi.fn().mockResolvedValue([]),
		listProducts: vi.fn().mockResolvedValue(products),
	};
	const snap = new ConfigSnapshotService(repo, { error: vi.fn() }, { enabled });
	await snap.refresh();
	return new LayeredProductRegistry(snap, env);
}

describe("LayeredProductRegistry", () => {
	it("product_db_overrides_env_and_default_product_resolves", async () => {
		const reg = await build([dbProduct("vetorthoplan", "vet-db")]);
		expect(reg.resolve("vetorthoplan")).toEqual({
			id: "vetorthoplan",
			audience: "vet-db",
			name: "DB vetorthoplan",
			termsVersion: null,
		});
		expect(reg.defaultProduct().audience).toBe("vet-db");
		expect(reg.resolve("other")?.audience).toBe("other-env");
	});

	it("db_only_product_resolves", async () => {
		const reg = await build([dbProduct("dbonly", "db-aud")]);
		expect(reg.resolve("dbonly")).toEqual({
			id: "dbonly",
			audience: "db-aud",
			name: "DB dbonly",
			termsVersion: null,
		});
	});

	it("default product falls back to env when absent in db", async () => {
		const reg = await build([dbProduct("other", "o-db")]);
		expect(reg.defaultProduct().audience).toBe("vet-env");
	});

	it.each(["__proto__", "constructor", "Vetorthoplan"])("unknown_id_returns_null for %s", async (id) => {
		const reg = await build([dbProduct("vetorthoplan", "x")]);
		expect(reg.resolve(id)).toBeNull();
	});

	it("source_env_ignores_db", async () => {
		const reg = await build([dbProduct("vetorthoplan", "vet-db")], false);
		expect(reg.resolve("vetorthoplan")?.audience).toBe("vet-env");
	});
});
