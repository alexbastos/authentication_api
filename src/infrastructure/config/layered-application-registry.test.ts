import { describe, expect, it, vi } from "vitest";
import { ConfigSnapshotService } from "../../application/services/config-snapshot.service.js";
import type { ApplicationConfig } from "../../domain/entities/index.js";
import { EnvApplicationRegistry } from "./env-application-registry.js";
import { LayeredApplicationRegistry } from "./layered-application-registry.js";

const dbApp = (id: string, over: Partial<ApplicationConfig> = {}): ApplicationConfig => ({
	applicationId: id,
	clientAppId: null,
	appUrl: "https://db.example/",
	productName: "DB",
	fromAddress: "db@db.example",
	logoUrl: "https://db.example/logo.png",
	products: ["p1"],
	version: 1,
	createdAt: new Date(),
	updatedAt: new Date(),
	updatedBy: "u",
	...over,
});

const env = new EnvApplicationRegistry({
	applications: {
		vetorthoplan: { appUrl: "https://env.example/", productName: "ENV" },
		onlyenv: { appUrl: "https://onlyenv.example", productName: "OnlyEnv" },
	},
	legacyAppUrls: { legacy: "https://legacy.example/" },
	defaultAppUrl: "https://default.example",
	defaultFromAddress: "default@x.example",
	defaultProductName: "Default",
});

async function build(opts: { enabled?: boolean; apps?: ApplicationConfig[]; fail?: boolean } = {}) {
	const repo = {
		listApplications: opts.fail
			? vi.fn().mockRejectedValue(new Error("down"))
			: vi.fn().mockResolvedValue(opts.apps ?? []),
		listProducts: vi.fn().mockResolvedValue([]),
	};
	const snap = new ConfigSnapshotService(repo, { error: vi.fn() }, { enabled: opts.enabled ?? true });
	await snap.refresh();
	return { reg: new LayeredApplicationRegistry(snap, env), repo };
}

describe("LayeredApplicationRegistry", () => {
	it("db_entry_overrides_env_entry", async () => {
		const { reg } = await build({ apps: [dbApp("vetorthoplan")] });
		expect(reg.resolve("vetorthoplan")).toEqual({
			id: "vetorthoplan",
			appUrl: "https://db.example",
			productName: "DB",
			fromAddress: "db@db.example",
			logoUrl: "https://db.example/logo.png",
			products: ["p1"],
		});
	});

	it("env_entry_used_when_absent_in_db", async () => {
		const { reg } = await build({ apps: [dbApp("other")] });
		expect(reg.resolve("onlyenv")?.productName).toBe("OnlyEnv");
		expect(reg.resolve()?.id).toBeNull();
	});

	it("db_only_id_resolves_and_is_known", async () => {
		const { reg } = await build({ apps: [dbApp("dbonly")] });
		expect(reg.resolve("dbonly")?.productName).toBe("DB");
		expect(reg.isKnown("dbonly")).toBe(true);
	});

	it("legacy_url_still_resolves", async () => {
		const { reg } = await build({ apps: [dbApp("other")] });
		expect(reg.resolve("legacy")?.appUrl).toBe("https://legacy.example");
		expect(reg.isKnown("legacy")).toBe(true);
	});

	it.each(["__proto__", "constructor", "Vetorthoplan", "toString"])(
		"unknown_id_returns_null for %s",
		async (id) => {
			const { reg } = await build({ apps: [dbApp("other")] });
			expect(reg.resolve(id)).toBeNull();
			expect(reg.isKnown(id)).toBe(false);
		},
	);

	it("source_env_ignores_db", async () => {
		const { reg, repo } = await build({ enabled: false, apps: [dbApp("vetorthoplan")] });
		expect(repo.listApplications).not.toHaveBeenCalled();
		expect(reg.resolve("vetorthoplan")?.productName).toBe("ENV");
	});

	it("first_refresh_failure_falls_back_to_env", async () => {
		const { reg } = await build({ fail: true });
		expect(reg.resolve("vetorthoplan")?.productName).toBe("ENV");
	});
});
