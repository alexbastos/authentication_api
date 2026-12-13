import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { resetDb, testPrisma } from './helpers/db';

const SCRIPT = resolve(__dirname, '../../../scripts/backfill-product-entries.sql');
const VERIFICATION_MARKER = '-- VERIFICATION (read-only)';
const PRODUCT = 'vetorthoplan';

/**
 * Splits the script into the mutating statements (before the verification
 * marker) and the verification SELECTs, substituting the psql variable
 * :'product_id' with a quoted literal (what psql -v does).
 */
function load(productId: string): { backfill: string[]; verification: string[] } {
  const sql = readFileSync(SCRIPT, 'utf8').replaceAll(":'product_id'", `'${productId.replaceAll("'", "''")}'`);
  const markerAt = sql.indexOf(VERIFICATION_MARKER);
  expect(markerAt).toBeGreaterThan(-1);
  const statements = (part: string) =>
    part
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s && !/^(BEGIN|COMMIT)$/i.test(s));
  return { backfill: statements(sql.slice(0, markerAt)), verification: statements(sql.slice(markerAt)) };
}

describe.skipIf(!process.env.DATABASE_URL_TEST)('backfill-product-entries.sql', () => {
  let p: PrismaClient;

  async function run() {
    for (const statement of load(PRODUCT).backfill) await p.$executeRawUnsafe(statement);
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
    const owner = await p.user.create({ data: { name: 'Owner', email: 'owner@example.com', emailVerified: true } });
    const on = await p.organization.create({ data: { name: 'On', slug: 'on', isActive: true, ownerUserId: owner.id } });
    const off = await p.organization.create({ data: { name: 'Off', slug: 'off', isActive: false, ownerUserId: owner.id } });
    const covered = await p.organization.create({ data: { name: 'Covered', slug: 'covered', isActive: true, ownerUserId: owner.id } });
    await p.organizationProduct.create({
      data: { organizationId: covered.id, productId: PRODUCT, status: 'SUSPENDED', createdBy: null },
    });
    return { owner, on, off, covered };
  }

  it('creates an ACTIVE entry created by the owner for each active organization without one', async () => {
    const { owner, on } = await seed();
    await run();
    const entry = await p.organizationProduct.findUniqueOrThrow({
      where: { organizationId_productId: { organizationId: on.id, productId: PRODUCT } },
    });
    expect(entry.status).toBe('ACTIVE');
    expect(entry.createdBy).toBe(owner.id);
  });

  it('does not touch inactive organizations nor existing entries', async () => {
    const { off, covered } = await seed();
    await run();
    expect(await p.organizationProduct.count({ where: { organizationId: off.id } })).toBe(0);
    const existing = await p.organizationProduct.findUniqueOrThrow({
      where: { organizationId_productId: { organizationId: covered.id, productId: PRODUCT } },
    });
    expect(existing.status).toBe('SUSPENDED');
    expect(existing.createdBy).toBeNull();
  });

  it('is idempotent: a second run creates nothing', async () => {
    await seed();
    await run();
    const first = await p.organizationProduct.findMany({ orderBy: { organizationId: 'asc' } });
    await run();
    const second = await p.organizationProduct.findMany({ orderBy: { organizationId: 'asc' } });
    expect(second).toEqual(first);
  });

  it('leaves the verification queries at 0 (gate E3)', async () => {
    await seed();
    await run();
    const { verification } = load(PRODUCT);
    const counts = verification.slice(0, 2);
    expect(counts).toHaveLength(2);
    for (const q of counts) {
      const rows = await p.$queryRawUnsafe<Record<string, bigint>[]>(q);
      expect(Number(Object.values(rows[0])[0])).toBe(0);
    }
  });

  it('verification detects an active organization without entry before the backfill', async () => {
    await seed();
    const rows = await p.$queryRawUnsafe<Record<string, bigint>[]>(load(PRODUCT).verification[0]);
    expect(Number(Object.values(rows[0])[0])).toBe(1);
  });

  it('keeps verification statements read-only', () => {
    for (const q of load(PRODUCT).verification) expect(q).toMatch(/^SELECT/i);
  });
});
