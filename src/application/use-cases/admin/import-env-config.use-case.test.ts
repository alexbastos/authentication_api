import { describe, expect, it } from "vitest";
import type {
	ApplicationConfig,
	NewApplicationConfig,
	NewProductConfig,
	ProductConfig,
} from "../../../domain/entities/index.js";
import { ConfigAlreadyExistsError } from "../../../domain/errors/domain-errors.js";
import type {
	AuditInput,
	IAdminConfigRepository,
} from "../../ports/admin-config.repository.port.js";
import {
	ImportEnvConfigUseCase,
	type ImportEnvConfigInput,
} from "./import-env-config.use-case.js";

class FakeRepo implements Partial<IAdminConfigRepository> {
	apps = new Map<string, ApplicationConfig>();
	products = new Map<string, ProductConfig>();
	audits: AuditInput[] = [];
	order: string[] = [];
	raceOn?: string;

	async getApplication(id: string) {
		return this.apps.get(id) ?? null;
	}
	async getProduct(id: string) {
		return this.products.get(id) ?? null;
	}
	async createApplication(cfg: NewApplicationConfig, audit: AuditInput) {
		this.order.push(`app:${cfg.applicationId}`);
		if (this.raceOn === cfg.applicationId) {
			throw new ConfigAlreadyExistsError("application", cfg.applicationId);
		}
		const row = {
			...cfg,
			clientAppId: cfg.clientAppId ?? null,
			logoUrl: cfg.logoUrl ?? null,
			version: 1,
			createdAt: new Date(),
			updatedAt: new Date(),
			updatedBy: audit.actorId,
		};
		this.apps.set(cfg.applicationId, row);
		this.audits.push(audit);
		return row;
	}
	async createProduct(cfg: NewProductConfig, audit: AuditInput) {
		this.order.push(`product:${cfg.productId}`);
		const row = {
			...cfg,
			termsVersion: cfg.termsVersion ?? null,
			version: 1,
			createdAt: new Date(),
			updatedAt: new Date(),
			updatedBy: audit.actorId,
		};
		this.products.set(cfg.productId, row);
		this.audits.push(audit);
		return row;
	}
}

const input = (dryRun = false): ImportEnvConfigInput => ({
	dryRun,
	products: [
		{ productId: "vetorthoplan", audience: "vet-api", name: "Vet", termsVersion: "v1" },
	],
	applications: [
		{
			applicationId: "captagov",
			appUrl: "https://captagov.example.com",
			productName: "CaptaGov",
			fromAddress: "no-reply@captagov.example.com",
			products: ["vetorthoplan"],
			logoUrl: "https://captagov.example.com/logo.png",
		},
		{
			applicationId: "legacy",
			appUrl: "https://legacy.example.com",
			productName: "Sua conta",
			fromAddress: "x@example.com",
			products: [],
		},
	],
});

describe("ImportEnvConfigUseCase", () => {
	it("imports_missing_entries", async () => {
		const repo = new FakeRepo();
		const res = await new ImportEnvConfigUseCase(repo as IAdminConfigRepository).execute(input());
		expect(res.created).toEqual(["product:vetorthoplan", "application:captagov", "application:legacy"]);
		expect(res.skipped).toEqual([]);
		expect(repo.order[0]).toBe("product:vetorthoplan");
		expect(repo.audits.map((a) => [a.actorId, a.action])).toEqual([
			["system:import-env", "product.imported"],
			["system:import-env", "application.imported"],
			["system:import-env", "application.imported"],
		]);
		expect(repo.apps.get("captagov")?.logoUrl).toBe("https://captagov.example.com/logo.png");
	});

	it("second_run_is_noop", async () => {
		const repo = new FakeRepo();
		const uc = new ImportEnvConfigUseCase(repo as IAdminConfigRepository);
		await uc.execute(input());
		const before = repo.audits.length;
		const res = await uc.execute(input());
		expect(res.created).toEqual([]);
		expect(res.skipped).toHaveLength(3);
		expect(repo.audits).toHaveLength(before);
	});

	it("never_overwrites_existing_db_entry", async () => {
		const repo = new FakeRepo();
		await repo.createApplication(
			{ applicationId: "captagov", appUrl: "https://edited.example.com", productName: "Edited", fromAddress: "e@example.com", products: [] },
			{ actorId: "admin", action: "application.created", changes: {} },
		);
		const res = await new ImportEnvConfigUseCase(repo as IAdminConfigRepository).execute(input());
		expect(res.skipped).toContain("application:captagov");
		expect(repo.apps.get("captagov")?.productName).toBe("Edited");
		expect(repo.apps.get("captagov")?.version).toBe(1);
	});

	it("treats_a_concurrent_duplicate_as_skipped", async () => {
		const repo = new FakeRepo();
		repo.raceOn = "captagov";
		const res = await new ImportEnvConfigUseCase(repo as IAdminConfigRepository).execute(input());
		expect(res.skipped).toEqual(["application:captagov"]);
		expect(res.created).toContain("application:legacy");
	});

	it("dry_run_writes_nothing", async () => {
		const repo = new FakeRepo();
		const res = await new ImportEnvConfigUseCase(repo as IAdminConfigRepository).execute(input(true));
		expect(res.created).toHaveLength(3);
		expect(repo.order).toEqual([]);
		expect(repo.apps.size + repo.products.size).toBe(0);
	});

	it("import_reports_validation_warnings", async () => {
		const repo = new FakeRepo();
		const uc = new ImportEnvConfigUseCase(repo as IAdminConfigRepository, {
			production: true,
			allowedSenderDomains: ["captagov.example.com"],
			productExists: (id) => id === "vetorthoplan",
		});
		const base = input();
		const res = await uc.execute({
			...base,
			applications: [
				...base.applications,
				{
					applicationId: "bad",
					appUrl: "https://secret-host.example.com/?token=abc",
					productName: "Bad",
					fromAddress: "x@evil.com",
					products: ["ghost"],
				},
			],
		});
		expect(res.created).toContain("application:bad");
		expect(repo.apps.has("bad")).toBe(true);
		expect(res.warnings.some((w) => w.startsWith("application:bad: "))).toBe(true);
		expect(res.warnings.some((w) => w.startsWith("application:captagov"))).toBe(false);
		const text = res.warnings.join("\n");
		expect(text).not.toContain("secret-host");
		expect(text).not.toContain("token=abc");
		expect(text).not.toContain("evil.com");
	});
});
