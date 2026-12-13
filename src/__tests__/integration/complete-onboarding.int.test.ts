import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { OnboardingAlreadyCompletedError } from '../../domain/errors/domain-errors';
import type { CompleteOnboardingCommand } from '../../domain/repositories/onboarding.repository';
import { PrismaOnboardingRepository } from '../../infrastructure/database/repositories/prisma-onboarding.repository';
import { resetDb, testPrisma } from './helpers/db';

function individualCommand(userId: string, overrides: Partial<CompleteOnboardingCommand> = {}): CompleteOnboardingCommand {
  return {
    userId,
    user: { name: 'Ana Souza', locale: 'pt-BR', occupation: 'orthopedic-surgeon', referralSource: 'congresso' },
    organization: { name: 'Ana Souza', baseSlug: 'ana-souza', type: 'INDIVIDUAL', teamSize: null },
    member: { jobTitle: null },
    consents: [
      { kind: 'TERMS', version: '2026-12', granted: true, scope: null },
      { kind: 'PRIVACY', version: '2026-12', granted: true, scope: null },
      { kind: 'MARKETING', version: '2026-12', granted: false, scope: null },
    ],
    client: { ipAddress: '203.0.113.7', userAgent: 'Mozilla/5.0' },
    ...overrides,
  };
}

describe.skipIf(!process.env.DATABASE_URL_TEST)('PrismaOnboardingRepository.complete', () => {
  let p: PrismaClient;
  let repo: PrismaOnboardingRepository;
  let userId: string;

  beforeAll(() => {
    p = testPrisma();
    repo = new PrismaOnboardingRepository(p);
  });

  beforeEach(async () => {
    await resetDb(p);
    const u = await p.user.create({ data: { name: 'Placeholder', email: 'ana@example.com', emailVerified: true } });
    userId = u.id;
  });

  afterAll(async () => {
    await p.$disconnect();
  });

  it('creates the organization, OWNER membership, consents and completes the user', async () => {
    const result = await repo.complete(individualCommand(userId));

    expect(result.organization).toMatchObject({ name: 'Ana Souza', type: 'INDIVIDUAL', plan: 'STARTER' });
    const org = await p.organization.findUniqueOrThrow({ where: { id: result.organization.id } });
    expect(org).toMatchObject({ slug: 'ana-souza', ownerUserId: userId, type: 'INDIVIDUAL', teamSize: null });

    const members = await p.organizationMember.findMany({ where: { organizationId: org.id } });
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({ userId, role: 'OWNER', jobTitle: null });

    const consents = await p.userConsent.findMany({ where: { userId }, orderBy: { kind: 'asc' } });
    expect(consents.map((c) => [c.kind, c.version, c.granted, c.scope])).toEqual([
      ['TERMS', '2026-12', true, null],
      ['PRIVACY', '2026-12', true, null],
      ['MARKETING', '2026-12', false, null],
    ]);
    expect(consents[0]).toMatchObject({ ipAddress: '203.0.113.7', userAgent: 'Mozilla/5.0' });

    const user = await p.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user).toMatchObject({ name: 'Ana Souza', locale: 'pt-BR', occupation: 'orthopedic-surgeon', referralSource: 'congresso' });
    expect(user.onboardingCompletedAt).toEqual(result.completedAt);
  });

  it('ORGANIZATION: keeps the user name and stores teamSize and jobTitle', async () => {
    const result = await repo.complete({
      userId,
      user: { locale: 'pt-BR' },
      organization: { name: 'Clínica Boa Vista', baseSlug: 'clinica-boa-vista', type: 'ORGANIZATION', teamSize: 'small' },
      member: { jobTitle: 'clinical-director' },
      consents: [{ kind: 'TERMS', version: '2026-12', granted: true, scope: null }],
      client: { ipAddress: null, userAgent: null },
    });

    const org = await p.organization.findUniqueOrThrow({ where: { id: result.organization.id } });
    expect(org).toMatchObject({ slug: 'clinica-boa-vista', type: 'ORGANIZATION', teamSize: 'small', ownerUserId: userId });
    const member = await p.organizationMember.findFirstOrThrow({ where: { organizationId: org.id } });
    expect(member).toMatchObject({ role: 'OWNER', jobTitle: 'clinical-director' });
    const user = await p.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.name).toBe('Placeholder');
  });

  it('10 parallel calls for the same user: exactly one succeeds, the rest get OnboardingAlreadyCompletedError', async () => {
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => repo.complete(individualCommand(userId))));

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);
    for (const r of rejected) expect(r.reason).toBeInstanceOf(OnboardingAlreadyCompletedError);

    expect(await p.organization.count({ where: { ownerUserId: userId } })).toBe(1);
    expect(await p.organizationMember.count({ where: { userId } })).toBe(1);
    expect(await p.userConsent.count({ where: { userId } })).toBe(3);
  });

  it('10 parallel ORGANIZATION calls (no partial index to help): the row lock still allows only one', async () => {
    const cmd: CompleteOnboardingCommand = individualCommand(userId, {
      organization: { name: 'Clínica Boa Vista', baseSlug: 'clinica-boa-vista', type: 'ORGANIZATION', teamSize: 'small' },
    });
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => repo.complete(cmd)));

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')) {
      expect(r.reason).toBeInstanceOf(OnboardingAlreadyCompletedError);
    }
    expect(await p.organization.count({ where: { ownerUserId: userId } })).toBe(1);
  });

  it('adds a random suffix when the base slug is already taken', async () => {
    await p.organization.create({ data: { name: 'Outra Ana', slug: 'ana-souza' } });

    const result = await repo.complete(individualCommand(userId));

    const org = await p.organization.findUniqueOrThrow({ where: { id: result.organization.id } });
    expect(org.slug).toMatch(/^ana-souza-[a-z0-9]{4}$/);
    expect(await p.organizationMember.count({ where: { organizationId: org.id, role: 'OWNER' } })).toBe(1);
  });

  it('gives up with a clear error after 5 suffixed slug attempts and rolls back', async () => {
    await p.organization.create({ data: { name: 'Outra Ana', slug: 'ana-souza' } });
    await p.organization.create({ data: { name: 'Mais uma Ana', slug: 'ana-souza-aaaa' } });
    let calls = 0;
    const stuckRepo = new PrismaOnboardingRepository(p, () => {
      calls += 1;
      return 'aaaa';
    });

    await expect(stuckRepo.complete(individualCommand(userId))).rejects.toThrow(/unique organization slug/);

    expect(calls).toBe(5);
    expect(await p.organization.count({ where: { ownerUserId: userId } })).toBe(0);
    const user = await p.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.onboardingCompletedAt).toBeNull();
  });

  it('maps a violation of the one-individual-per-owner index to OnboardingAlreadyCompletedError', async () => {
    await p.organization.create({ data: { name: 'Antiga', slug: 'antiga', type: 'INDIVIDUAL', ownerUserId: userId } });

    await expect(repo.complete(individualCommand(userId))).rejects.toBeInstanceOf(OnboardingAlreadyCompletedError);

    expect(await p.organization.count({ where: { ownerUserId: userId } })).toBe(1);
    const user = await p.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.onboardingCompletedAt).toBeNull();
  });

  it('rolls everything back when a consent cannot be written', async () => {
    const cmd = individualCommand(userId, {
      consents: [{ kind: 'BOGUS' as unknown as 'TERMS', version: '2026-12', granted: true, scope: null }],
    });

    await expect(repo.complete(cmd)).rejects.toBeDefined();

    expect(await p.organization.count()).toBe(0);
    expect(await p.organizationMember.count()).toBe(0);
    const rows = await p.$queryRaw<{ onboarding_completed_at: Date | null }[]>`
      SELECT onboarding_completed_at FROM users WHERE id = ${userId}`;
    expect(rows[0].onboarding_completed_at).toBeNull();
  });

  it('truncates ip and user agent to the column sizes', async () => {
    await repo.complete(
      individualCommand(userId, { client: { ipAddress: '1'.repeat(60), userAgent: 'u'.repeat(800) } }),
    );

    const consent = await p.userConsent.findFirstOrThrow({ where: { userId } });
    expect(consent.ipAddress).toHaveLength(45);
    expect(consent.userAgent).toHaveLength(500);
  });
});
