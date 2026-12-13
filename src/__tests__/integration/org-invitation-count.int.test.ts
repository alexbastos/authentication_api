import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { PrismaOrgInvitationRepository } from '../../infrastructure/database/repositories/prisma-org-invitation.repository';
import { resetDb, testPrisma } from './helpers/db';

const HOUR = 3_600_000;

describe.skipIf(!process.env.DATABASE_URL_TEST)('PrismaOrgInvitationRepository.countPendingByEmail', () => {
  let p: PrismaClient;
  let repo: PrismaOrgInvitationRepository;
  let inviterId: string;
  let activeOrgId: string;
  let inactiveOrgId: string;
  let otherActiveOrgId: string;
  let seq = 0;

  const invite = (organizationId: string, overrides: { email?: string; expiresAt?: Date; acceptedAt?: Date | null } = {}) => {
    seq += 1;
    return p.orgInvitation.create({
      data: {
        email: overrides.email ?? 'ana@example.com',
        organizationId,
        role: 'MEMBER',
        invitedBy: inviterId,
        tokenHash: `hash-${seq}`,
        expiresAt: overrides.expiresAt ?? new Date(Date.now() + HOUR),
        acceptedAt: overrides.acceptedAt ?? null,
      },
    });
  };

  beforeAll(() => {
    p = testPrisma();
    repo = new PrismaOrgInvitationRepository(p);
  });

  beforeEach(async () => {
    await resetDb(p);
    inviterId = (await p.user.create({ data: { name: 'Inviter', email: 'inviter@example.com', emailVerified: true } })).id;
    activeOrgId = (await p.organization.create({ data: { name: 'Active', slug: 'active', isActive: true } })).id;
    otherActiveOrgId = (await p.organization.create({ data: { name: 'Other', slug: 'other', isActive: true } })).id;
    inactiveOrgId = (await p.organization.create({ data: { name: 'Inactive', slug: 'inactive', isActive: false } })).id;
  });

  afterAll(async () => {
    await p.$disconnect();
  });

  it('counts only valid, unaccepted invitations of active organizations', async () => {
    await invite(activeOrgId);
    // Expired/accepted ones live in other organizations: one pending invitation per (organization, email).
    await invite(otherActiveOrgId, { expiresAt: new Date(Date.now() - HOUR) }); // expired
    await invite(activeOrgId, { acceptedAt: new Date() }); // accepted
    await invite(inactiveOrgId); // inactive org
    await invite(activeOrgId, { email: 'other@example.com' }); // other recipient
    expect(await repo.countPendingByEmail('ana@example.com')).toBe(1);
  });

  it('normalizes the e-mail like invitations are stored (trim + lowercase)', async () => {
    await invite(activeOrgId);
    expect(await repo.countPendingByEmail('  Ana@Example.COM ')).toBe(1);
  });

  it('returns 0 when there are none', async () => {
    expect(await repo.countPendingByEmail('nobody@example.com')).toBe(0);
  });
});
