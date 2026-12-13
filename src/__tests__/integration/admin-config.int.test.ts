import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ConfigAlreadyExistsError, ConfigNotFoundError, VersionConflictError } from "../../domain/errors/index";
import { PrismaAdminConfigRepository } from "../../infrastructure/database/repositories/prisma-admin-config.repository";
import { resetDb, testPrisma } from "./helpers/db";

const audit = (action: string, changes: Record<string, { from: unknown; to: unknown }> = {}) => ({
	actorId: "admin-1",
	action,
	changes,
});
const newApp = () => ({
	applicationId: "captagov",
	appUrl: "https://app.example.com",
	productName: "CaptaGov",
	fromAddress: "no-reply@example.com",
	products: ["vetorthoplan"],
});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!process.env.DATABASE_URL_TEST)("PrismaAdminConfigRepository", () => {
	let p: PrismaClient;
	let repo: PrismaAdminConfigRepository;

	beforeAll(() => {
		p = testPrisma();
		repo = new PrismaAdminConfigRepository(p);
	});
	beforeEach(async () => {
		await resetDb(p);
	});
	afterAll(async () => {
		await p.$disconnect();
	});

	it("create_then_update_increments_version_and_writes_audit", async () => {
		const created = await repo.createApplication(newApp(), audit("application.create", { appUrl: { from: null, to: "https://app.example.com" } }));
		expect(created.version).toBe(1);
		expect(created.updatedBy).toBe("admin-1");

		const updated = await repo.updateApplication(
			"captagov",
			1,
			{ productName: "CaptaGov 2" },
			{ ...audit("application.update", { productName: { from: "CaptaGov", to: "CaptaGov 2" } }), actorId: "admin-2" },
		);
		expect(updated.version).toBe(2);
		expect(updated.productName).toBe("CaptaGov 2");
		expect(updated.appUrl).toBe("https://app.example.com");
		expect(updated.updatedBy).toBe("admin-2");

		const events = await repo.listAuditEvents("application", "captagov", 10);
		expect(events.map((e) => e.action).sort()).toEqual(["application.create", "application.update"]);
		expect(events.find((e) => e.action === "application.update")?.changes).toEqual({
			productName: { from: "CaptaGov", to: "CaptaGov 2" },
		});

		const prod = await repo.createProduct({ productId: "vetorthoplan", audience: "vetorthoplan-api", name: "Vetor" }, audit("product.create"));
		const prod2 = await repo.updateProduct("vetorthoplan", 1, { termsVersion: "2026-12" }, audit("product.update"));
		expect(prod.version).toBe(1);
		expect(prod2).toMatchObject({ version: 2, termsVersion: "2026-12", audience: "vetorthoplan-api" });
	});

	it("stale_version_update_throws_conflict_and_writes_nothing", async () => {
		await repo.createApplication(newApp(), audit("application.create"));
		await repo.updateApplication("captagov", 1, { productName: "B" }, audit("application.update"));

		await expect(
			repo.updateApplication("captagov", 1, { productName: "C" }, audit("application.update")),
		).rejects.toBeInstanceOf(VersionConflictError);

		const row = await repo.getApplication("captagov");
		expect(row).toMatchObject({ productName: "B", version: 2 });
		expect(await repo.listAuditEvents("application", "captagov", 10)).toHaveLength(2);

		await expect(
			repo.updateApplication("missing", 1, { productName: "C" }, audit("application.update")),
		).rejects.toBeInstanceOf(ConfigNotFoundError);
		expect(await p.adminAuditEvent.count()).toBe(2);
	});

	it("concurrent_updates_same_version_one_wins", async () => {
		await repo.createApplication(newApp(), audit("application.create"));

		const results = await Promise.allSettled([
			repo.updateApplication("captagov", 1, { productName: "A" }, audit("application.update")),
			repo.updateApplication("captagov", 1, { productName: "B" }, audit("application.update")),
		]);

		const ok = results.filter((r) => r.status === "fulfilled");
		const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
		expect(ok).toHaveLength(1);
		expect(failed).toHaveLength(1);
		expect(failed[0].reason).toBeInstanceOf(VersionConflictError);
		expect((await repo.getApplication("captagov"))?.version).toBe(2);
		expect(await p.adminAuditEvent.count({ where: { action: "application.update" } })).toBe(1);
	});

	it("duplicate_create_throws_already_exists", async () => {
		await repo.createApplication(newApp(), audit("application.create"));
		await expect(repo.createApplication(newApp(), audit("application.create"))).rejects.toBeInstanceOf(ConfigAlreadyExistsError);
		await repo.createProduct({ productId: "x", audience: "a", name: "N" }, audit("product.create"));
		await expect(
			repo.createProduct({ productId: "x", audience: "a", name: "N" }, audit("product.create")),
		).rejects.toMatchObject({ code: "PRODUCT_ALREADY_EXISTS" });
		expect(await p.adminAuditEvent.count()).toBe(2);
	});

	it("audit_list_is_newest_first_and_limited", async () => {
		await repo.createApplication(newApp(), audit("e0"));
		for (let v = 1; v <= 3; v++) {
			await sleep(5);
			await repo.updateApplication("captagov", v, { productName: `N${v}` }, audit(`e${v}`));
		}
		const events = await repo.listAuditEvents("application", "captagov", 2);
		expect(events.map((e) => e.action)).toEqual(["e3", "e2"]);
		expect(await repo.listAuditEvents("application", "other", 10)).toEqual([]);
	});
});
