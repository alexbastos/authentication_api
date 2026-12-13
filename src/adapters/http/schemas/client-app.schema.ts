// ─── TypeBox Schemas — Client App ─────────────────────────────────────────

import { Type, Static } from '@sinclair/typebox';

export const RegisterClientAppBodySchema = Type.Object({
  name: Type.String({ minLength: 2, maxLength: 100, description: 'Application name' }),
  redirectUrls: Type.Array(Type.String({ format: 'uri' }), {
    description: 'Allowed redirect URLs (empty only for service clients)',
  }),
  grantTypes: Type.Optional(Type.Array(
    Type.Union([Type.Literal('authorization_code'), Type.Literal('client_credentials')]),
    { description: 'Supported OAuth grant types' },
  )),
  scopes: Type.Optional(Type.Array(Type.String(), { description: 'Allowed OAuth scopes' })),
  tokenEndpointAuth: Type.Optional(Type.String({ enum: ['client_secret_basic', 'client_secret_post', 'none'] })),
  serviceAudience: Type.Optional(Type.String({ minLength: 1, maxLength: 100, description: 'Audience of the service token (client_credentials only)' })),
}, { additionalProperties: false });
export type RegisterClientAppBody = Static<typeof RegisterClientAppBodySchema>;

export const ClientAppResponseSchema = Type.Object({
  id: Type.String(),
  name: Type.String(),
  clientId: Type.String(),
  clientSecret: Type.Optional(Type.String({ description: 'Only returned at creation time' })),
  redirectUrls: Type.Array(Type.String()),
  isActive: Type.Boolean(),
  grantTypes: Type.Array(Type.String()),
  scopes: Type.Array(Type.String()),
  tokenEndpointAuth: Type.String(),
  serviceAudience: Type.Union([Type.String(), Type.Null()]),
  createdAt: Type.String({ format: 'date-time' }),
});

export const ClientAppListResponseSchema = Type.Array(Type.Object({
  id: Type.String(),
  name: Type.String(),
  clientId: Type.String(),
  redirectUrls: Type.Array(Type.String()),
  isActive: Type.Boolean(),
  grantTypes: Type.Array(Type.String()),
  scopes: Type.Array(Type.String()),
  tokenEndpointAuth: Type.String(),
  createdAt: Type.String({ format: 'date-time' }),
}));

export const ClientAppIdParamsSchema = Type.Object(
  { id: Type.String({ minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' }) },
  { additionalProperties: false },
);
export type ClientAppIdParams = Static<typeof ClientAppIdParamsSchema>;

export const UpdateClientAppBodySchema = Type.Object(
  {
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 100 })),
    redirectUrls: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 2048 }), { maxItems: 50 })),
    scopes: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 100 }), { maxItems: 50 })),
  },
  { additionalProperties: false, minProperties: 1 },
);
export type UpdateClientAppBody = Static<typeof UpdateClientAppBodySchema>;

/** Explicit and closed: anything not listed here (e.g. clientSecret) is stripped on serialization. */
export const ClientAppDetailResponseSchema = Type.Object(
  {
    id: Type.String(),
    name: Type.String(),
    clientId: Type.String(),
    redirectUrls: Type.Array(Type.String()),
    grantTypes: Type.Array(Type.String()),
    scopes: Type.Array(Type.String()),
    tokenEndpointAuth: Type.String(),
    serviceAudience: Type.Union([Type.String(), Type.Null()]),
    isActive: Type.Boolean(),
    createdAt: Type.String({ format: 'date-time' }),
    updatedAt: Type.String({ format: 'date-time' }),
    version: Type.Integer(),
  },
  { additionalProperties: false },
);

export const ClientAppHistoryQuerySchema = Type.Object(
  { limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 20 })) },
  { additionalProperties: false },
);
export type ClientAppHistoryQuery = Static<typeof ClientAppHistoryQuerySchema>;
