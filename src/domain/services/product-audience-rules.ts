// ─── Product audience invariants ──────────────────────────────────────────
// Pure. Shared by the boot-time env validation and the admin product writes.

export interface ProductAudienceEntry {
  id: string;
  audience: string;
}

export interface ProductAudienceContext {
  jwtAudience: string;
  defaultProductId: string;
  /** The audience the default product must keep (legacy tokens depend on it). */
  defaultAudience: string;
}

export const MFA_CHALLENGE_AUDIENCE = 'mfa-challenge';

/** Returns one message per violation; an empty array means the set is valid. */
export function checkProductAudiences(
  products: readonly ProductAudienceEntry[],
  ctx: ProductAudienceContext,
): string[] {
  const errors: string[] = [];
  const reserved = new Set([ctx.jwtAudience, MFA_CHALLENGE_AUDIENCE]);
  const seen = new Set<string>();
  for (const { id, audience } of products) {
    if (reserved.has(audience)) errors.push(`Product ${id} uses a reserved audience`);
    if (seen.has(audience)) errors.push(`Product ${id} shares its audience with another product`);
    seen.add(audience);
  }
  const def = products.find((p) => p.id === ctx.defaultProductId);
  if (def && def.audience !== ctx.defaultAudience) {
    errors.push('Default product audience must equal VETORTHOPLAN_AUDIENCE');
  }
  return errors;
}
