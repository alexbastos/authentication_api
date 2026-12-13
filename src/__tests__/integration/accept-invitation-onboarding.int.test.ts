import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { OrgRole } from '../../domain/entities/role.entity';
import { IndividualAccountRestrictedError, OnboardingAlreadyCompletedError } from '../../domain/errors/domain-errors';
import type { CompleteOnboardingCommand } from '../../domain/repositories/onboarding.repository';
import { PrismaOnboardingRepository } from '../../infrastructure/database/repositories/prisma-onboarding.repository';
import { PrismaOrgInvitationRepository } from '../../infrastructure/database/repositories/prisma-org-invitation.repository';
import { resetDb, testPrisma } from './helpers/db';

const HOUR = 3_600_000;
const RACE_ITERATIONS = 10;

function onboardingCommand(userId: string): CompleteOnboardingCommand {
  return {
    userId,
    user: { name: 'Bia Lima', locale: 'pt-BR' },
    organization: { name: 'Bia Lima', baseSlug: 'bia-lima', type: 'INDIVIDUAL', teamSize: null },
    member: { jobTitle: null },
    consents: [{ kind: 'TERMS', version: '2026-12', granted: true, scope: null }],
    client: { ipAddress: null, userAgent: null },
  };
}

describe.skipIf(!process.env.DATABASE_URL_TEST)('PrismaOrgInvitationRepository.acceptAndAddMember + onboarding', () => {
  let p: PrismaClient;
  let invitations: PrismaOrgInvitationRepository;
  let onboarding: PrismaOnboardingRepository;
  let inviterId: string;
  let guestId: string;

  const seed = async (opts: { orgType?: 'INDIVIDUAL' | 'ORGANIZATION'; guestCompletedAt?: Date | null } = {}) => {
    await resetDb(p);
    inviterId = (await p.user.create({ data: { name: 'Inviter', email: 'inviter@example.com', emailVerified: true } })).id;
    guestId = (
      await p.user.create({
        data: {
          name: 'Bia',
          email: 'bia@example.com',
          emailVerified: true,
          onboardingCompletedAt: opts.guestCompletedAt ?? null,
        },
      })
    ).id;
    const org = await p.organization.create({
      data: {
        name: 'Clínica Boa Vista',
        slug: 'clinica-boa-vista',
        type: opts.orgType ?? 'ORGANIZATION',
        ownerUserId: opts.orgType === 'INDIVIDUAL' ? inviterId : null,
      },
    });
    await p.organizationMember.create({ data: { organizationId: org.id, userId: inviterId, role: 'OWNER' } });
    const invitation = await p.orgInvitation.create({
      data: {
        email: 'bia@example.com',
        organizationId: org.id,
        role: 'MEMBER',
        invitedBy: inviterId,
        tokenHash: 'hash-1',
        expiresAt: new Date(Date.now() + HOUR),
      },
    });
    return { orgId: org.id, invitationId: invitation.id };
  };

  const accept = (ids: { orgId: string; invitationId: string }) =>
    invitations.acceptAndAddMember({
      invitationId: ids.invitationId,
      organizationId: ids.orgId,
      userId: guestId,
      role: OrgRole.MEMBER,
    });

  const completedAt = async () =>
    (await p.user.findUniqueOrThrow({ where: { id: guestId }, select: { onboardingCompletedAt: true } }))
      .onboardingCompletedAt;

  beforeAll(() => {
    p = testPrisma();
    invitations = new PrismaOrgInvitationRepository(p);
    onboarding = new PrismaOnboardingRepository(p);
  });

  beforeEach(async () => {
    await resetDb(p);
  });

  afterAll(async () => {
    await p.$disconnect();
  });

  it('a pending user accepting a clinic invitation joins it and completes onboarding', async () => {
    const ids = await seed();

    await expect(accept(ids)).resolves.toBe(true);

    expect(await p.organizationMember.findFirst({ where: { organizationId: ids.orgId, userId: guestId } })).toMatchObject({
      role: 'MEMBER',
    });
    expect(await completedAt()).toBeInstanceOf(Date);
    expect((await p.orgInvitation.findUniqueOrThrow({ where: { id: ids.invitationId } })).acceptedAt).toBeInstanceOf(Date);
  });

  it('a user who already completed onboarding keeps the original onboarding_completed_at', async () => {
    const original = new Date('2026-01-02T03:04:05.000Z');
    const ids = await seed({ guestCompletedAt: original });

    await expect(accept(ids)).resolves.toBe(true);

    expect(await p.organizationMember.count({ where: { organizationId: ids.orgId, userId: guestId } })).toBe(1);
    expect(await completedAt()).toEqual(original);
  });

  it('refuses an invitation of an INDIVIDUAL organization and rolls everything back', async () => {
    const ids = await seed({ orgType: 'INDIVIDUAL' });

    await expect(accept(ids)).rejects.toBeInstanceOf(IndividualAccountRestrictedError);

    expect((await p.orgInvitation.findUniqueOrThrow({ where: { id: ids.invitationId } })).acceptedAt).toBeNull();
    expect(await p.organizationMember.count({ where: { organizationId: ids.orgId } })).toBe(1); // only the owner
    expect(await completedAt()).toBeNull();
  });

  it('keeps the existing contract: an already accepted invitation returns false and changes nothing', async () => {
    const ids = await seed();
    await p.orgInvitation.update({ where: { id: ids.invitationId }, data: { acceptedAt: new Date() } });

    await expect(accept(ids)).resolves.toBe(false);

    expect(await p.organizationMember.count({ where: { userId: guestId } })).toBe(0);
    expect(await completedAt()).toBeNull();
  });

  it('after accepting an invitation, onboarding.complete is refused with OnboardingAlreadyCompletedError', async () => {
    const ids = await seed();
    await accept(ids);

    await expect(onboarding.complete(onboardingCommand(guestId))).rejects.toBeInstanceOf(OnboardingAlreadyCompletedError);
    expect(await p.organization.count({ where: { ownerUserId: guestId } })).toBe(0);
  });

  it(`accept and onboarding.complete in parallel (${RACE_ITERATIONS}x): exactly one completes onboarding`, async () => {
    const observed = { acceptWon: 0, completeWon: 0 };

    for (let i = 0; i < RACE_ITERATIONS; i += 1) {
      const ids = await seed();

      const [acceptResult, completeResult] = await Promise.allSettled([accept(ids), onboarding.complete(onboardingCommand(guestId))]);

      // The accept always succeeds: the guest joins the clinic either way.
      expect(acceptResult).toEqual({ status: 'fulfilled', value: true });
      expect(await p.organizationMember.count({ where: { organizationId: ids.orgId, userId: guestId } })).toBe(1);

      const finalCompletedAt = await completedAt();
      expect(finalCompletedAt).toBeInstanceOf(Date);

      if (completeResult.status === 'fulfilled') {
        // Onboarding won: the accept ran afterwards and left its timestamp untouched.
        observed.completeWon += 1;
        expect(finalCompletedAt).toEqual(completeResult.value.completedAt);
        expect(await p.organization.count({ where: { ownerUserId: guestId } })).toBe(1);
      } else {
        // Accept won: onboarding saw the completed user and refused.
        observed.acceptWon += 1;
        expect(completeResult.reason).toBeInstanceOf(OnboardingAlreadyCompletedError);
        expect(await p.organization.count({ where: { ownerUserId: guestId } })).toBe(0);
        expect(await p.organizationMember.count({ where: { userId: guestId } })).toBe(1);
      }
    }

    expect(observed.acceptWon + observed.completeWon).toBe(RACE_ITERATIONS);
    if (process.env.RACE_REPORT) process.stdout.write(`race outcomes: ${JSON.stringify(observed)}\n`);
  });
});
