import type { ApplicationConfig, ProductConfig } from '../../domain/entities/index.js';
import type { IAdminConfigRepository } from '../ports/admin-config.repository.port.js';

export interface ConfigSnapshotLogger {
  error(obj: Record<string, unknown>, msg: string): void;
}

/**
 * In-memory snapshot of the persisted application/product configuration.
 * Keeps the last good snapshot when a refresh fails.
 */
export class ConfigSnapshotService {
  private apps: ReadonlyMap<string, ApplicationConfig> = new Map();
  private prods: ReadonlyMap<string, ProductConfig> = new Map();
  loaded = false;

  constructor(
    private readonly repo: Pick<IAdminConfigRepository, 'listApplications' | 'listProducts'>,
    private readonly logger: ConfigSnapshotLogger,
    private readonly options: { enabled: boolean },
  ) {}

  private current: Promise<void> | null = null;
  private queued: Promise<void> | null = null;

  /**
   * Serialized: a call made while a load is in flight queues exactly one rerun that
   * starts after it, so the resulting snapshot reflects the DB at or after the call
   * and an older load can never overwrite a newer one.
   */
  refresh(): Promise<void> {
    if (!this.options.enabled) return Promise.resolve();
    if (this.queued) return this.queued;
    const prev = this.current;
    if (!prev) return this.startLoad();
    this.queued = prev.then(() => {
      this.queued = null;
      return this.startLoad();
    });
    return this.queued;
  }

  private startLoad(): Promise<void> {
    this.current = this.load().finally(() => {
      this.current = null;
    });
    return this.current;
  }

  private async load(): Promise<void> {
    try {
      const [apps, prods] = await Promise.all([this.repo.listApplications(), this.repo.listProducts()]);
      this.apps = new Map(apps.map((a) => [a.applicationId, a]));
      this.prods = new Map(prods.map((p) => [p.productId, p]));
      this.loaded = true;
    } catch (err) {
      // Never log the error message or object: a DB URL can leak through it.
      try {
        this.logger.error(
          { errorName: err instanceof Error ? err.constructor.name : 'UnknownError' },
          'Config snapshot refresh failed',
        );
      } catch {
        // A failing logger must never turn a failed refresh into a rejected promise.
      }
    }
  }

  /** Starts periodic refresh. Returns a function that stops it. The timer is unref'd. */
  startPeriodicRefresh(intervalSeconds: number): () => void {
    if (!this.options.enabled) return () => undefined;
    const timer = setInterval(() => {
      if (this.current) return;
      void this.refresh();
    }, intervalSeconds * 1000);
    timer.unref();
    return () => clearInterval(timer);
  }

  applications(): ReadonlyMap<string, ApplicationConfig> {
    return this.apps;
  }

  products(): ReadonlyMap<string, ProductConfig> {
    return this.prods;
  }
}
