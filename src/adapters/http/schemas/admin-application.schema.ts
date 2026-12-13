// ─── TypeBox Schemas — Admin applications ─────────────────────────────────

import { Type, type Static } from '@sinclair/typebox';

const ID_PATTERN = '^[a-z0-9][a-z0-9._-]{0,79}$';

export const ApplicationIdParamsSchema = Type.Object(
  { applicationId: Type.String({ pattern: ID_PATTERN }) },
  { additionalProperties: false },
);
export type ApplicationIdParams = Static<typeof ApplicationIdParamsSchema>;

const ProductIds = Type.Array(Type.String({ pattern: ID_PATTERN }), { maxItems: 50, uniqueItems: true });

export const CreateApplicationBodySchema = Type.Object(
  {
    applicationId: Type.String({ pattern: ID_PATTERN }),
    appUrl: Type.String({ minLength: 1, maxLength: 2048 }),
    productName: Type.String({ minLength: 1, maxLength: 100 }),
    fromAddress: Type.String({ minLength: 3, maxLength: 254 }),
    logoUrl: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
    products: ProductIds,
    clientAppId: Type.Optional(Type.String({ minLength: 1, maxLength: 64 })),
  },
  { additionalProperties: false },
);
export type CreateApplicationBody = Static<typeof CreateApplicationBodySchema>;

export const UpdateApplicationBodySchema = Type.Object(
  {
    appUrl: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
    productName: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
    fromAddress: Type.Optional(Type.String({ minLength: 3, maxLength: 254 })),
    logoUrl: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 2048 }), Type.Null()])),
    products: Type.Optional(ProductIds),
    clientAppId: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 64 }), Type.Null()])),
  },
  { additionalProperties: false, minProperties: 1 },
);
export type UpdateApplicationBody = Static<typeof UpdateApplicationBodySchema>;

export const HistoryQuerySchema = Type.Object(
  { limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 20 })) },
  { additionalProperties: false },
);
export type HistoryQuery = Static<typeof HistoryQuerySchema>;

export const EmailPreviewBodySchema = Type.Object(
  {
    kind: Type.Union([Type.Literal('verify'), Type.Literal('reset')]),
    draft: Type.Optional(
      Type.Object(
        {
          appUrl: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
          productName: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
          fromAddress: Type.Optional(Type.String({ minLength: 3, maxLength: 254 })),
          logoUrl: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 2048 }), Type.Null()])),
          products: Type.Optional(ProductIds),
          clientAppId: Type.Optional(Type.Union([Type.String({ minLength: 1, maxLength: 64 }), Type.Null()])),
        },
        { additionalProperties: false },
      ),
    ),
  },
  { additionalProperties: false },
);
export type EmailPreviewBody = Static<typeof EmailPreviewBodySchema>;

export const EmailPreviewResponseSchema = Type.Object({
  subject: Type.String(),
  html: Type.String(),
  text: Type.String(),
  link: Type.String(),
  fromAddress: Type.String(),
});
