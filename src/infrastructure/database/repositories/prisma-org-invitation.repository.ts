// ─── Prisma OrgInvitation Repository ──────────────────────────────────────

import type { PrismaClient } from '@prisma/client';
import type { IOrgInvitationRepository } from '../../../domain/repositories/org-invitation.repository.js';
import { OrgInvitation } from '../../../domain/entities/org-invitation.entity.js';
import type { OrgRole } from '../../../domain/entities/role.entity.js';
import {
  IndividualAccountRestrictedError,
  InvitationAlreadyPendingError,
  UserNotFoundError,
} from '../../../domain/errors/domain-errors.js';

/**
 * P2002 on the partial expression index org_invitations_one_pending_per_email only
 * (token_hash is also unique and must not be mapped). Prisma reports the expression index
 * target as ["organization_id","lower(email::text)"] rather than the index name.
 */
export function isPendingIndexViolation(err: unknown): boolean {
  const e = err as { code?: string; message?: string; meta?: { target?: unknown; constraint?: unknown } } | null;
  if (e?.code !== 'P2002') return false;
  const raw = [e.meta?.target, e.meta?.constraint];
  const text = raw.flat().filter((v) => v != null).join(',').toLowerCase();
  if (text.includes('token_hash') || text.includes('tokenhash')) return false;
  return (
    text.includes('org_invitations_one_pending_per_email') ||
    (text.includes('organization_id') && text.includes('email'))
  );
}

export class PrismaOrgInvitationRepository implements IOrgInvitationRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createPending(invitation: OrgInvitation): Promise<OrgInvitation> {
    const data = invitation.toJSON();
    try {
      const record = await this.prisma.$transaction(async (tx) => {
        // Expired-but-unaccepted invitations still occupy the partial unique index: revoke them.
        await tx.$executeRaw`
          UPDATE org_invitations SET revoked_at = now()
          WHERE organization_id = ${data.organizationId}
            AND lower(email) = lower(${data.email})
            AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at <= now()`;
        const live = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM org_invitations
          WHERE organization_id = ${data.organizationId}
            AND lower(email) = lower(${data.email})
            AND accepted_at IS NULL AND revoked_at IS NULL`;
        if (live.length > 0) throw new InvitationAlreadyPendingError();

        return tx.orgInvitation.create({
          data: {
            id: data.id,
            email: data.email,
            organizationId: data.organizationId,
            role: data.role as any,
            invitedBy: data.invitedBy,
            tokenHash: data.tokenHash,
            expiresAt: data.expiresAt,
            applicationId: data.applicationId ?? null,
            revokedAt: data.revokedAt ?? null,
          },
          include: { organization: { select: { name: true } } },
        });
      });
      return this.toDomain(record);
    } catch (err) {
      // A concurrent insert won the race on the partial unique index.
      if (isPendingIndexViolation(err)) throw new InvitationAlreadyPendingError();
      throw err;
    }
  }

  async findByTokenHash(tokenHash: string): Promise<OrgInvitation | null> {
    const record = await this.prisma.orgInvitation.findUnique({
      where: { tokenHash },
      include: { organization: { select: { name: true } } },
    });
    return record ? this.toDomain(record) : null;
  }

  async findPendingByEmail(email: string): Promise<OrgInvitation[]> {
    const records = await this.prisma.orgInvitation.findMany({
      where: {
        email: email.toLowerCase(),
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      include: { organization: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return records.map((r) => this.toDomain(r));
  }

  async countPendingByEmail(email: string): Promise<number> {
    // Invitations are stored trimmed + lowercased (see InviteMemberUseCase).
    return this.prisma.orgInvitation.count({
      where: {
        email: email.toLowerCase().trim(),
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        organization: { isActive: true },
      },
    });
  }

  async findByOrganizationId(organizationId: string): Promise<OrgInvitation[]> {
    const records = await this.prisma.orgInvitation.findMany({
      where: { organizationId },
      include: { organization: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return records.map((r) => this.toDomain(r));
  }

  async acceptAndAddMember(input: {
    invitationId: string;
    organizationId: string;
    userId: string;
    role: OrgRole;
  }): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        // Lock order: user row first, then invitation, then organization. The onboarding
        // repository also locks the user row first, so accepting an invitation and completing
        // onboarding for the same user serialize on that row and cannot deadlock.
        const users = await tx.$queryRaw<{ onboarding_completed_at: Date | null }[]>`
          SELECT onboarding_completed_at FROM users WHERE id = ${input.userId} FOR UPDATE`;
        if (users.length === 0) throw new UserNotFoundError(input.userId);

        const consumed = await tx.orgInvitation.updateMany({
          where: {
            id: input.invitationId,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          data: { acceptedAt: new Date() },
        });
        if (consumed.count !== 1) return false;

        // Re-read the type under a share lock: the caller's earlier read may be stale.
        const orgs = await tx.$queryRaw<{ type: string }[]>`
          SELECT type::text AS type FROM organizations WHERE id = ${input.organizationId} FOR SHARE`;
        // Throwing rolls the transaction back, so the invitation stays unaccepted.
        if (orgs[0]?.type === 'INDIVIDUAL') throw new IndividualAccountRestrictedError();

        await tx.organizationMember.upsert({
          where: {
            userId_organizationId: {
              userId: input.userId,
              organizationId: input.organizationId,
            },
          },
          create: {
            userId: input.userId,
            organizationId: input.organizationId,
            role: input.role as any,
          },
          update: {},
        });

        // Joining an organization by invitation completes onboarding; never overwrite it.
        if (users[0].onboarding_completed_at === null) {
          await tx.user.update({ where: { id: input.userId }, data: { onboardingCompletedAt: new Date() } });
        }
        return true;
      },
      // Concurrent attempts queue on the user row lock; same budget as the onboarding repository.
      { maxWait: 5000, timeout: 10000 },
    );
  }

  private toDomain(record: any): OrgInvitation {
    return new OrgInvitation({
      id: record.id,
      email: record.email,
      organizationId: record.organizationId,
      role: record.role as OrgRole,
      invitedBy: record.invitedBy,
      tokenHash: record.tokenHash,
      expiresAt: record.expiresAt,
      acceptedAt: record.acceptedAt,
      applicationId: record.applicationId ?? null,
      revokedAt: record.revokedAt ?? null,
      createdAt: record.createdAt,
      organizationName: record.organization?.name,
    });
  }
}
