import type {
  AdminAuditEvent,
  ApplicationConfig,
  ApplicationConfigPatch,
  AuditTargetType,
  NewApplicationConfig,
  NewProductConfig,
  ProductConfig,
  ProductConfigPatch,
} from '../../domain/entities/index.js';

/** `changes` is computed by the caller (diffFields) and must never contain secrets. */
export interface AuditInput {
  actorId: string;
  action: string;
  changes: Record<string, { from: unknown; to: unknown }>;
}

export interface IAdminConfigRepository {
  listApplications(): Promise<ApplicationConfig[]>;
  getApplication(id: string): Promise<ApplicationConfig | null>;
  /** Throws ConfigAlreadyExistsError on duplicate id. */
  createApplication(cfg: NewApplicationConfig, audit: AuditInput): Promise<ApplicationConfig>;
  /** Throws ConfigNotFoundError or VersionConflictError. */
  updateApplication(
    id: string,
    expectedVersion: number,
    patch: ApplicationConfigPatch,
    audit: AuditInput,
  ): Promise<ApplicationConfig>;

  listProducts(): Promise<ProductConfig[]>;
  getProduct(id: string): Promise<ProductConfig | null>;
  createProduct(cfg: NewProductConfig, audit: AuditInput): Promise<ProductConfig>;
  updateProduct(
    id: string,
    expectedVersion: number,
    patch: ProductConfigPatch,
    audit: AuditInput,
  ): Promise<ProductConfig>;

  /** Newest first; limit is capped at 100. */
  listAuditEvents(targetType: AuditTargetType, targetId: string, limit: number): Promise<AdminAuditEvent[]>;
}
