// ─── Enterprise Business Rules ────────────────────────────────────────────
// Persisted product configuration (database-first over env).

export interface ProductConfig {
  productId: string;
  audience: string;
  name: string;
  termsVersion: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  updatedBy: string;
}

export type NewProductConfig = Pick<ProductConfig, 'productId' | 'audience' | 'name'> &
  Partial<Pick<ProductConfig, 'termsVersion'>>;

export type ProductConfigPatch = Partial<Pick<ProductConfig, 'audience' | 'name' | 'termsVersion'>>;
