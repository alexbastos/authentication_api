import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { resetDb, testPrisma } from './helpers/db';

describe.skipIf(!process.env.DATABASE_URL_TEST)('onboarding schema', () => {
  let p: PrismaClient;
  let ownerId: string;

  beforeAll(() => {
    p = testPrisma();
  });

  beforeEach(async () => {
    await resetDb(p);
    const u = await p.user.create({ data: { name: 'Owner', email: 'owner@example.com' } });
    ownerId = u.id;
  });

  afterAll(async () => {
    await p.$disconnect();
  });

  it('rejects a second INDIVIDUAL organization for the same owner', async () => {
    await p.organization.create({ data: { name: 'A', slug: 'a', type: 'INDIVIDUAL', ownerUserId: ownerId } });
    await expect(
      p.organization.create({ data: { name: 'B', slug: 'b', type: 'INDIVIDUAL', ownerUserId: ownerId } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('allows many ORGANIZATION rows for the same owner', async () => {
    await p.organization.create({ data: { name: 'A', slug: 'a', type: 'ORGANIZATION', ownerUserId: ownerId } });
    await expect(
      p.organization.create({ data: { name: 'B', slug: 'b', type: 'ORGANIZATION', ownerUserId: ownerId } }),
    ).resolves.toBeDefined();
  });

  it('defaults rows to ORGANIZATION / STARTER', async () => {
    const o = await p.organization.create({ data: { name: 'C', slug: 'c' } });
    expect(o.type).toBe('ORGANIZATION');
    expect(o.plan).toBe('STARTER');
  });
});
