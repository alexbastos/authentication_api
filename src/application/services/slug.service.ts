// ─── Slug Service ─────────────────────────────────────────────────────────

const MAX_SLUG_LENGTH = 60;
const FALLBACK_SLUG = 'conta';

/**
 * Turns a display name into a URL slug: lowercase, accents removed, only [a-z0-9-],
 * at most 60 characters, never empty ("conta" when nothing usable remains).
 */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '') // drop combining marks left by NFD (accents)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/, '');
  return slug || FALLBACK_SLUG;
}
