import { PrismaClient } from '@prisma/client';

/**
 * Prisma client bound to DATABASE_URL_TEST (never DATABASE_URL).
 * Integration tests must be skipped when the variable is absent.
 */
export function testPrisma(): PrismaClient {
  const url = process.env.DATABASE_URL_TEST;
  if (!url) {
    throw new Error('DATABASE_URL_TEST is required for integration tests');
  }
  return new PrismaClient({ datasourceUrl: url });
}

const TABLES = [
  'admin_audit_events',
  'application_configs',
  'product_configs',
  'organization_products',
  'user_consents',
  'organization_members',
  'org_invitations',
  'organizations',
  'verification_tokens',
  'refresh_tokens',
  'sessions',
  'users',
];

function dbIdentity(raw: string): { host: string; port: string; database: string } {
  const u = new URL(raw);
  return { host: u.hostname, port: u.port || '5432', database: u.pathname.replace(/^\//, '') };
}

/**
 * Pure guard: throws unless testUrl is clearly a disposable test database
 * and does not point at the same host/port/database as mainUrl.
 * Messages never include URLs or credentials.
 */
export function assertSafeTestDatabase(testUrl: string | undefined, mainUrl?: string): void {
  if (!testUrl) {
    throw new Error('refusing to reset: DATABASE_URL_TEST is not set');
  }
  let t: ReturnType<typeof dbIdentity>;
  try {
    t = dbIdentity(testUrl);
  } catch {
    throw new Error('refusing to reset: DATABASE_URL_TEST is not a valid URL');
  }
  if (!/test/i.test(t.database)) {
    throw new Error('refusing to reset: test database name must contain "test"');
  }
  if (mainUrl) {
    let m: ReturnType<typeof dbIdentity> | undefined;
    try {
      m = dbIdentity(mainUrl);
    } catch {
      m = undefined;
    }
    if (m && m.host === t.host && m.port === t.port && m.database === t.database) {
      throw new Error('refusing to reset: DATABASE_URL_TEST targets the same database as DATABASE_URL');
    }
  }
}

/**
 * Truncates the tables used by the E2 integration tests, only after the guard passes
 * and the connected database matches DATABASE_URL_TEST.
 */
export async function resetDb(p: PrismaClient): Promise<void> {
  const testUrl = process.env.DATABASE_URL_TEST;
  assertSafeTestDatabase(testUrl, process.env.DATABASE_URL);
  const db = dbIdentity(testUrl as string).database;
  const rows = await p.$queryRawUnsafe<{ current_database: string }[]>('SELECT current_database()');
  if (rows[0]?.current_database !== db) {
    throw new Error('refusing to reset: client is not connected to the DATABASE_URL_TEST database');
  }
  const list = TABLES.map((t) => `"${t}"`).join(', ');
  await p.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}
