import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testPrisma } from './helpers/db';

const SCRIPT = resolve(__dirname, '../../../scripts/backfill-onboarding.sql');
const VERIFICATION_MARKER = '-- VERIFICATION (read-only)';

/**
 * Returns only the mutating statements of the backfill script (everything
 * before the verification marker), without comments or transaction control,
 * so each one can run through $executeRawUnsafe.
 */
function backfillStatements(): string[] {
  const sql = readFileSync(SCRIPT, 'utf8');
  const markerAt = sql.indexOf(VERIFICATION_MARKER);
  expect(markerAt).toBeGreaterThan(-1);
  return sql
    .slice(0, markerAt)
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s && !/^(BEGIN|COMMIT)$/i.test(s));
}

describe.skipIf(!process.env.DATABASE_URL_TEST)('backfill-onboarding.sql', () => {
  let p: PrismaClient;

  async function run() {
    for (const statement of backfillStatements()) await p.$executeRawUnsafe(statement);
  }

  beforeAll(() => {
    p = testPrisma();
  });

  beforeEach(async () => {
    await resetDb(p);
  });

  afterAll(async () => {
    await p.$disconnect();
  });

  async function seed() {
    const active = await p.user.create({ data: { name: 'Active', email: 'active@example.com', emailVerified: true } });
    const inactive = await p.user.create({ data: { name: 'Inactive', email: 'inactive@example.com', emailVerified: true } });
    const loose = await p.user.create({ data: { name: 'Loose', email: 'loose@example.com', emailVerified: true } });
    const orgOn = await p.organization.create({ data: { name: 'On', slug: 'on', isActive: true } });
    const orgOff = await p.organization.create({ data: { name: 'Off', slug: 'off', isActive: false } });
    await p.organizationMember.create({ data: { userId: active.id, organizationId: orgOn.id, role: 'OWNER' } });
    await p.organizationMember.create({ data: { userId: inactive.id, organizationId: orgOff.id, role: 'OWNER' } });
    return { active, inactive, loose };
  }

  it('completes only users that belong to an active organization', async () => {
    const { active, inactive, loose } = await seed();
    await run();
    const get = (id: string) => p.user.findUniqueOrThrow({ where: { id } });
    expect((await get(active.id)).onboardingCompletedAt).toBeInstanceOf(Date);
    expect((await get(inactive.id)).onboardingCompletedAt).toBeNull();
    expect((await get(loose.id)).onboardingCompletedAt).toBeNull();
  });

  it('is idempotent: a second run keeps the original completion date', async () => {
    const { active } = await seed();
    await run();
    const first = (await p.user.findUniqueOrThrow({ where: { id: active.id } })).onboardingCompletedAt;
    await new Promise((r) => setTimeout(r, 20));
    await run();
    const second = (await p.user.findUniqueOrThrow({ where: { id: active.id } })).onboardingCompletedAt;
    expect(second?.getTime()).toBe(first?.getTime());
  });

  it('leaves no pending user with an active organization (gate E2 verification)', async () => {
    await seed();
    await run();
    const rows = await p.$queryRawUnsafe<{ count: bigint }[]>(
      `SELECT count(*) FROM users u WHERE onboarding_completed_at IS NULL AND EXISTS (SELECT 1 FROM organization_members m JOIN organizations o ON o.id = m.organization_id WHERE m.user_id = u.id AND o.is_active)`,
    );
    expect(Number(rows[0].count)).toBe(0);
  });
});
