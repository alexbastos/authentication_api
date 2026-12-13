import { describe, expect, it } from 'vitest';
import { assertSafeTestDatabase } from './db';

const TEST = 'postgresql://test:test@127.0.0.1:55432/auth_test?schema=public';

describe('assertSafeTestDatabase', () => {
  it('accepts a proper test URL', () => {
    expect(() => assertSafeTestDatabase(TEST, 'postgresql://u:p@db.internal:5432/auth')).not.toThrow();
    expect(() => assertSafeTestDatabase(TEST)).not.toThrow();
  });

  it('refuses same host/port/db even when query params differ', () => {
    expect(() => assertSafeTestDatabase(TEST, 'postgresql://x:y@127.0.0.1:55432/auth_test?schema=other')).toThrow(
      /same database/,
    );
  });

  it('refuses a database name without "test"', () => {
    expect(() => assertSafeTestDatabase('postgresql://u:p@127.0.0.1:5432/auth')).toThrow(/must contain "test"/);
  });

  it('refuses when unset and never leaks credentials', () => {
    expect(() => assertSafeTestDatabase(undefined)).toThrow(/not set/);
    try {
      assertSafeTestDatabase('postgresql://u:secretpw@h:5432/prod');
    } catch (e) {
      expect(String((e as Error).message)).not.toContain('secretpw');
    }
  });
});
