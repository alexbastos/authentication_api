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

  async refresh(): Promise<void> {
    if (!this.options.enabled) return;
    try {
      const [apps, prods] = await Promise.all([this.repo.listApplications(), this.repo.listProducts()]);
      this.apps = new Map(apps.map((a) => [a.applicationId, a]));
      this.prods = new Map(prods.map((p) => [p.productId, p]));
      this.loaded = true;
    } catch (err) {
      // Never log the error message or object: a DB URL can leak through it.
      this.logger.error(
        { errorName: err instanceof Error ? err.constructor.name : 'UnknownError' },
        'Config snapshot refresh failed',
      );
    }
  }

  /** Starts periodic refresh. Returns a function that stops it. The timer is unref'd. */
  startPeriodicRefresh(intervalSeconds: number): () => void {
    if (!this.options.enabled) return () => undefined;
    const timer = setInterval(() => {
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
