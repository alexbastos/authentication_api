// ─── Prisma Admin Config Repository ───────────────────────────────────────
// Each create/update writes the config row and its audit event in one transaction.
// Updates are optimistic: UPDATE ... WHERE id AND version, 0 rows => not found / conflict.

import { Prisma, type PrismaClient } from '@prisma/client';
import type { AuditInput, IAdminConfigRepository } from '../../../application/ports/admin-config.repository.port.js';
import type {
  AdminAuditEvent,
  ApplicationConfig,
  ApplicationConfigPatch,
  AuditTargetType,
  NewApplicationConfig,
  NewProductConfig,
  ProductConfig,
  ProductConfigPatch,
} from '../../../domain/entities/index.js';
import { ConfigAlreadyExistsError, ConfigNotFoundError, InvalidApplicationConfigError, VersionConflictError } from '../../../domain/errors/index.js';
import { writeAuditEvent } from './admin-audit.writer.js';

const MAX_AUDIT_LIMIT = 100;
const CLIENT_APP_LINKED_MESSAGE = 'client app already linked to another application';

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

function isClientAppConflict(err: unknown): boolean {
  if (!isUniqueViolation(err)) return false;
  const target = (err as Prisma.PrismaClientKnownRequestError).meta?.target;
  const fields = Array.isArray(target) ? target.map(String) : typeof target === 'string' ? [target] : [];
  return fields.some((f) => f.includes('client_app_id') || f.includes('clientAppId'));
}

function toApplication(row: {
  applicationId: string;
  clientAppId: string | null;
  appUrl: string;
  productName: string;
  fromAddress: string;
  logoUrl: string | null;
  products: string[];
  version: number;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string;
}): ApplicationConfig {
  return { ...row, products: [...row.products] };
}

function toProduct(row: {
  productId: string;
  audience: string;
  name: string;
  termsVersion: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string;
}): ProductConfig {
  return { ...row };
}

function dropUndefined<T extends object>(patch: T): T {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as T;
}

export class PrismaAdminConfigRepository implements IAdminConfigRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async listApplications(): Promise<ApplicationConfig[]> {
    const rows = await this.prisma.applicationConfig.findMany({ orderBy: { applicationId: 'asc' } });
    return rows.map(toApplication);
  }

  async getApplication(id: string): Promise<ApplicationConfig | null> {
    const row = await this.prisma.applicationConfig.findUnique({ where: { applicationId: id } });
    return row ? toApplication(row) : null;
  }

  async createApplication(cfg: NewApplicationConfig, audit: AuditInput): Promise<ApplicationConfig> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.applicationConfig.create({
          data: {
            applicationId: cfg.applicationId,
            clientAppId: cfg.clientAppId ?? null,
            appUrl: cfg.appUrl,
            productName: cfg.productName,
            fromAddress: cfg.fromAddress,
            logoUrl: cfg.logoUrl ?? null,
            products: cfg.products,
            updatedBy: audit.actorId,
          },
        });
        await writeAuditEvent(tx, { ...audit, targetType: 'application', targetId: cfg.applicationId });
        return toApplication(row);
      });
    } catch (err) {
      if (isClientAppConflict(err)) throw new InvalidApplicationConfigError(CLIENT_APP_LINKED_MESSAGE);
      if (isUniqueViolation(err)) throw new ConfigAlreadyExistsError('application', cfg.applicationId);
      throw err;
    }
  }

  async updateApplication(
    id: string,
    expectedVersion: number,
    patch: ApplicationConfigPatch,
    audit: AuditInput,
  ): Promise<ApplicationConfig> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.applicationConfig.updateMany({
          where: { applicationId: id, version: expectedVersion },
          data: { ...dropUndefined(patch), version: { increment: 1 }, updatedBy: audit.actorId },
        });
        if (count === 0) {
          const exists = await tx.applicationConfig.findUnique({ where: { applicationId: id }, select: { applicationId: true } });
          if (!exists) throw new ConfigNotFoundError('application', id);
          throw new VersionConflictError();
        }
        const row = await tx.applicationConfig.findUniqueOrThrow({ where: { applicationId: id } });
        await writeAuditEvent(tx, { ...audit, targetType: 'application', targetId: id });
        return toApplication(row);
      });
    } catch (err) {
      if (isClientAppConflict(err)) throw new InvalidApplicationConfigError(CLIENT_APP_LINKED_MESSAGE);
      throw err;
    }
  }

  async listProducts(): Promise<ProductConfig[]> {
    const rows = await this.prisma.productConfig.findMany({ orderBy: { productId: 'asc' } });
    return rows.map(toProduct);
  }

  async getProduct(id: string): Promise<ProductConfig | null> {
    const row = await this.prisma.productConfig.findUnique({ where: { productId: id } });
    return row ? toProduct(row) : null;
  }

  async createProduct(cfg: NewProductConfig, audit: AuditInput): Promise<ProductConfig> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.productConfig.create({
          data: {
            productId: cfg.productId,
            audience: cfg.audience,
            name: cfg.name,
            termsVersion: cfg.termsVersion ?? null,
            updatedBy: audit.actorId,
          },
        });
        await writeAuditEvent(tx, { ...audit, targetType: 'product', targetId: cfg.productId });
        return toProduct(row);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConfigAlreadyExistsError('product', cfg.productId);
      throw err;
    }
  }

  async updateProduct(
    id: string,
    expectedVersion: number,
    patch: ProductConfigPatch,
    audit: AuditInput,
  ): Promise<ProductConfig> {
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.productConfig.updateMany({
        where: { productId: id, version: expectedVersion },
        data: { ...dropUndefined(patch), version: { increment: 1 }, updatedBy: audit.actorId },
      });
      if (count === 0) {
        const exists = await tx.productConfig.findUnique({ where: { productId: id }, select: { productId: true } });
        if (!exists) throw new ConfigNotFoundError('product', id);
        throw new VersionConflictError();
      }
      const row = await tx.productConfig.findUniqueOrThrow({ where: { productId: id } });
      await writeAuditEvent(tx, { ...audit, targetType: 'product', targetId: id });
      return toProduct(row);
    });
  }

  async listAuditEvents(targetType: AuditTargetType, targetId: string, limit: number): Promise<AdminAuditEvent[]> {
    const take = Math.min(Math.max(Math.trunc(limit), 1), MAX_AUDIT_LIMIT);
    const rows = await this.prisma.adminAuditEvent.findMany({
      where: { targetType, targetId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
    });
    return rows.map((r) => ({
      id: r.id,
      actorId: r.actorId,
      action: r.action,
      targetType: r.targetType as AuditTargetType,
      targetId: r.targetId,
      changes: r.changes as AdminAuditEvent['changes'],
      createdAt: r.createdAt,
    }));
  }
}
