// ─── Prisma Refresh Token Repository ──────────────────────────────────────

import type { PrismaClient } from '@prisma/client';
import type { IRefreshTokenRepository } from '../../../domain/repositories/refresh-token.repository.js';
import { RefreshToken } from '../../../domain/entities/refresh-token.entity.js';

export class PrismaRefreshTokenRepository implements IRefreshTokenRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async create(refreshToken: RefreshToken): Promise<RefreshToken> {
    const record = await this.prisma.refreshToken.create({
      data: {
        id: refreshToken.id,
        token: refreshToken.token,
        userId: refreshToken.userId,
        family: refreshToken.family,
        audience: refreshToken.audience,
        organizationId: refreshToken.organizationId,
        productId: refreshToken.productId,
        userAgent: refreshToken.userAgent,
        ipAddress: refreshToken.ipAddress,
        deviceName: refreshToken.deviceName,
        expiresAt: refreshToken.expiresAt,
        revokedAt: refreshToken.revokedAt,
      },
    });

    return this.toDomain(record);
  }

  async findByToken(token: string): Promise<RefreshToken | null> {
    const record = await this.prisma.refreshToken.findUnique({
      where: { token },
    });

    if (!record) return null;
    return this.toDomain(record);
  }

  async findById(id: string): Promise<RefreshToken | null> {
    const record = await this.prisma.refreshToken.findUnique({
      where: { id },
    });

    if (!record) return null;
    return this.toDomain(record);
  }

  async findActiveByUserId(userId: string): Promise<RefreshToken[]> {
    const now = new Date();
    const records = await this.prisma.refreshToken.findMany({
      where: {
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
    });

    return records.map((r) => this.toDomain(r));
  }

  async revokeByToken(token: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { token },
      data: { revokedAt: new Date() },
    });
  }

  async revokeById(id: string): Promise<void> {
    await this.prisma.refreshToken.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllByUserId(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllByFamily(family: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { family, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async rotate(currentTokenId: string, replacement: RefreshToken): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const consumed = await tx.refreshToken.updateMany({
        where: {
          id: currentTokenId,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { revokedAt: new Date() },
      });

      if (consumed.count !== 1) return false;

      await tx.refreshToken.create({
        data: {
          id: replacement.id,
          token: replacement.token,
          userId: replacement.userId,
          family: replacement.family,
          audience: replacement.audience,
          organizationId: replacement.organizationId,
          productId: replacement.productId,
          userAgent: replacement.userAgent,
          ipAddress: replacement.ipAddress,
          deviceName: replacement.deviceName,
          expiresAt: replacement.expiresAt,
          revokedAt: replacement.revokedAt,
        },
      });
      return true;
    });
  }

  async deleteExpired(): Promise<number> {
    const result = await this.prisma.refreshToken.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    return result.count;
  }

  private toDomain(record: any): RefreshToken {
    return new RefreshToken({
      id: record.id,
      token: record.token,
      userId: record.userId,
      family: record.family,
      audience: record.audience ?? 'authentication-api',
      organizationId: record.organizationId ?? null,
      productId: record.productId ?? null,
      userAgent: record.userAgent ?? null,
      ipAddress: record.ipAddress ?? null,
      deviceName: record.deviceName ?? null,
      expiresAt: record.expiresAt,
      createdAt: record.createdAt,
      revokedAt: record.revokedAt,
    });
  }
}
