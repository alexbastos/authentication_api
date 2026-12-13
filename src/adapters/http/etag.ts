// ─── ETag helpers (optimistic concurrency) ────────────────────────────────

export function formatEtag(version: number): string {
  return `"${version}"`;
}

/**
 * Accepts `"3"`, `W/"3"` and `3`. Returns null when the header is missing,
 * repeated, or malformed (the caller answers 428).
 */
export function parseIfMatch(header: string | string[] | undefined): number | null {
  if (typeof header !== 'string') return null;
  const match = /^\s*(?:W\/)?(?:"(\d{1,9})"|(\d{1,9}))\s*$/.exec(header);
  if (!match) return null;
  const version = Number(match[1] ?? match[2]);
  return Number.isSafeInteger(version) && version >= 0 ? version : null;
}
