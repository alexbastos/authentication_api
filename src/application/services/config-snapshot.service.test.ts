import { afterEach, describe, expect, it, vi } from "vitest";
import type { ApplicationConfig } from "../../domain/entities/index.js";
import { ConfigSnapshotService } from "./config-snapshot.service.js";

const app = (id: string): ApplicationConfig => ({
	applicationId: id,
	clientAppId: null,
	appUrl: "https://a.example",
	productName: "A",
	fromAddress: "a@a.example",
	logoUrl: null,
	products: [],
	version: 1,
	createdAt: new Date(),
	updatedAt: new Date(),
	updatedBy: "u",
});

describe("ConfigSnapshotService", () => {
	afterEach(() => vi.useRealTimers());

	it("loads and exposes maps", async () => {
		const repo = {
			listApplications: vi.fn().mockResolvedValue([app("x")]),
			listProducts: vi.fn().mockResolvedValue([]),
		};
		const s = new ConfigSnapshotService(repo, { error: vi.fn() }, { enabled: true });
		expect(s.loaded).toBe(false);
		await s.refresh();
		expect(s.loaded).toBe(true);
		expect(s.applications().has("x")).toBe(true);
	});

	it("refresh_failure_keeps_last_snapshot and logs no message", async () => {
		const repo = {
			listApplications: vi
				.fn()
				.mockResolvedValueOnce([app("x")])
				.mockRejectedValueOnce(new Error("postgresql://u:secret@h/db down")),
			listProducts: vi.fn().mockResolvedValue([]),
		};
		const error = vi.fn();
		const s = new ConfigSnapshotService(repo, { error }, { enabled: true });
		await s.refresh();
		await s.refresh();
		expect(s.applications().has("x")).toBe(true);
		expect(s.loaded).toBe(true);
		expect(error).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(error.mock.calls)).not.toContain("secret");
		expect(error.mock.calls[0][0]).toEqual({ errorName: "Error" });
	});

	it("first_refresh_failure leaves snapshot empty and not loaded", async () => {
		const repo = {
			listApplications: vi.fn().mockRejectedValue(new Error("x")),
			listProducts: vi.fn().mockResolvedValue([]),
		};
		const s = new ConfigSnapshotService(repo, { error: vi.fn() }, { enabled: true });
		await s.refresh();
		expect(s.loaded).toBe(false);
		expect(s.applications().size).toBe(0);
	});

	it("source_env_ignores_db: disabled never calls the repo", async () => {
		const repo = { listApplications: vi.fn(), listProducts: vi.fn() };
		const s = new ConfigSnapshotService(repo, { error: vi.fn() }, { enabled: false });
		await s.refresh();
		const stop = s.startPeriodicRefresh(5);
		stop();
		expect(repo.listApplications).not.toHaveBeenCalled();
		expect(s.applications().size).toBe(0);
	});

	it("periodic refresh runs and stops", async () => {
		vi.useFakeTimers();
		const repo = {
			listApplications: vi.fn().mockResolvedValue([]),
			listProducts: vi.fn().mockResolvedValue([]),
		};
		const s = new ConfigSnapshotService(repo, { error: vi.fn() }, { enabled: true });
		const stop = s.startPeriodicRefresh(5);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(repo.listApplications).toHaveBeenCalledTimes(2);
		stop();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(repo.listApplications).toHaveBeenCalledTimes(2);
	});

	it("concurrent_refresh_never_overwrites_with_older_data", async () => {
		let releaseOld: (v: ApplicationConfig[]) => void = () => undefined;
		const repo = {
			listApplications: vi
				.fn()
				.mockImplementationOnce(() => new Promise<ApplicationConfig[]>((r) => { releaseOld = r; }))
				.mockResolvedValue([app("new")]),
			listProducts: vi.fn().mockResolvedValue([]),
		};
		const s = new ConfigSnapshotService(repo, { error: vi.fn() }, { enabled: true });
		const first = s.refresh();
		const second = s.refresh();
		await Promise.resolve();
		releaseOld([app("old")]);
		await Promise.all([first, second]);
		expect(s.applications().has("new")).toBe(true);
		expect(s.applications().has("old")).toBe(false);
	});

	it("periodic_tick_skips_while_refresh_in_flight", async () => {
		vi.useFakeTimers();
		let release: (v: ApplicationConfig[]) => void = () => undefined;
		const repo = {
			listApplications: vi
				.fn()
				.mockImplementation(() => new Promise<ApplicationConfig[]>((r) => { release = r; })),
			listProducts: vi.fn().mockResolvedValue([]),
		};
		const s = new ConfigSnapshotService(repo, { error: vi.fn() }, { enabled: true });
		const stop = s.startPeriodicRefresh(5);
		await vi.advanceTimersByTimeAsync(5_000);
		await vi.advanceTimersByTimeAsync(5_000);
		await vi.advanceTimersByTimeAsync(5_000);
		expect(repo.listApplications).toHaveBeenCalledTimes(1);
		release([]);
		await vi.advanceTimersByTimeAsync(5_000);
		expect(repo.listApplications).toHaveBeenCalledTimes(2);
		stop();
	});

	it("refresh_survives_throwing_logger", async () => {
		let failFirst: (e: Error) => void = () => undefined;
		const repo = {
			listApplications: vi
				.fn()
				.mockImplementationOnce(() => new Promise<ApplicationConfig[]>((_, rej) => { failFirst = rej; }))
				.mockResolvedValue([app("ok")]),
			listProducts: vi.fn().mockResolvedValue([]),
		};
		const logger = { error: vi.fn(() => { throw new Error("logger down"); }) };
		const s = new ConfigSnapshotService(repo, logger, { enabled: true });
		const first = s.refresh();
		const queued = s.refresh();
		await Promise.resolve();
		failFirst(new Error("db down"));
		await expect(first).resolves.toBeUndefined();
		await expect(queued).resolves.toBeUndefined();
		expect(logger.error).toHaveBeenCalledTimes(1);
		expect(s.applications().has("ok")).toBe(true);
	});
});
