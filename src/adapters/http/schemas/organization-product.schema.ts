// ─── TypeBox Schemas — Organization Products ──────────────────────────────

import { Type, Static } from '@sinclair/typebox';

const IDENTIFIER_PATTERN = '^[a-z0-9][a-z0-9._-]{0,79}$';

/** Same allowlist trick as onboarding: propertyNames is immune to stripping. */
export const EnterProductBodySchema = Type.Object({
  applicationId: Type.String({ pattern: IDENTIFIER_PATTERN, description: 'Application the user is acting from' }),
  productId: Type.String({ pattern: IDENTIFIER_PATTERN, description: 'Product to enter' }),
  acceptedTerms: Type.Optional(Type.Literal(true, { description: 'Must be true when the product requires terms; the version is set by the server' })),
}, {
  additionalProperties: false,
  propertyNames: { enum: ['applicationId', 'productId', 'acceptedTerms'] },
});
export type EnterProductBody = Static<typeof EnterProductBodySchema>;

const ProductStatus = Type.String({ enum: ['ACTIVE', 'SUSPENDED'] });

export const EnterProductResponseSchema = Type.Object({
  organizationId: Type.String(),
  productId: Type.String(),
  status: ProductStatus,
  createdAt: Type.String({ format: 'date-time' }),
});

export const ListProductsResponseSchema = Type.Object({
  products: Type.Array(Type.Object({
    productId: Type.String(),
    status: ProductStatus,
    createdAt: Type.String({ format: 'date-time' }),
  })),
});
