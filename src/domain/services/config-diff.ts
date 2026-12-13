// ─── Config diff ──────────────────────────────────────────────────────────
// Pure helper: builds the `{ field: { from, to } }` audit payload.

export type FieldChanges = Record<string, { from: unknown; to: unknown }>;

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => Object.is(item, b[i]));
  }
  return Object.is(a, b);
}

export function diffFields<T extends object>(
  before: T | null,
  after: T,
  fields: readonly (keyof T)[],
): FieldChanges {
  const changes: FieldChanges = {};
  for (const field of fields) {
    const to = after[field];
    if (before === null) {
      changes[String(field)] = { from: null, to };
      continue;
    }
    const from = before[field];
    if (!sameValue(from, to)) changes[String(field)] = { from, to };
  }
  return changes;
}
