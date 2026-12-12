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
  'user_consents',
  'organization_members',
  'org_invitations',
  'organizations',
  'verification_tokens',
  'refresh_tokens',
  'sessions',
  'users',
];

/**
 * Truncates the tables used by the E2 integration tests.
 * Refuses to run unless the connected database is the one in DATABASE_URL_TEST,
 * so it can never wipe the database pointed at by DATABASE_URL.
 */
export async function resetDb(p: PrismaClient): Promise<void> {
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) {
    throw new Error('resetDb refused: DATABASE_URL_TEST is not set');
  }
  if (process.env.DATABASE_URL && process.env.DATABASE_URL === testUrl) {
    throw new Error('resetDb refused: DATABASE_URL equals DATABASE_URL_TEST');
  }
  const db = new URL(testUrl).pathname.replace(/^\//, '');
  const rows = await p.$queryRawUnsafe<{ current_database: string }[]>('SELECT current_database()');
  if (rows[0]?.current_database !== db) {
    throw new Error('resetDb refused: client is not connected to the DATABASE_URL_TEST database');
  }
  const list = TABLES.map((t) => `"${t}"`).join(', ');
  await p.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}
