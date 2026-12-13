// ─── TypeBox Schemas — Onboarding ─────────────────────────────────────────

import { Type, Static } from '@sinclair/typebox';

// No leading/trailing whitespace, so the raw length equals the trimmed length
// and minLength rejects whitespace-only and too-short-after-trim names.
const TRIMMED_PATTERN = '^\\S(.*\\S)?$';

const NameSchema = Type.String({ minLength: 2, maxLength: 100, pattern: TRIMMED_PATTERN });

const CommonOnboardingFields = {
  // Same bound as the user profile locale (users.locale column).
  locale: Type.Optional(Type.String({ minLength: 1, maxLength: 10, description: 'User locale (e.g. "pt-BR")' })),
  acceptedTerms: Type.Literal(true, { description: 'Must be true; document versions are set by the server' }),
  marketingOptIn: Type.Boolean(),
};

/**
 * Fastify's default Ajv runs with removeAdditional, which would silently strip
 * unknown fields (e.g. a smuggled `userId`) instead of rejecting them, and let
 * a variant-mismatched body match the other union branch. `propertyNames` is
 * not subject to stripping, so it enforces the strict allowlist (400).
 */
function strictKeys(keys: string[]) {
  return { additionalProperties: false, propertyNames: { enum: keys } };
}

const IndividualOnboardingBodySchema = Type.Object({
  accountType: Type.Literal('INDIVIDUAL'),
  name: NameSchema,
  occupation: Type.Optional(Type.String({
    enum: ['orthopedic-surgeon', 'general-surgeon', 'general-practitioner', 'resident', 'student', 'educator', 'other'],
  })),
  referralSource: Type.Optional(Type.String({ minLength: 1, maxLength: 200, pattern: TRIMMED_PATTERN })),
  ...CommonOnboardingFields,
}, strictKeys(['accountType', 'name', 'occupation', 'referralSource', 'locale', 'acceptedTerms', 'marketingOptIn']));

const OrganizationOnboardingBodySchema = Type.Object({
  accountType: Type.Literal('ORGANIZATION'),
  organizationName: NameSchema,
  memberJobTitle: Type.Optional(Type.String({
    enum: ['owner', 'clinical-director', 'veterinarian', 'manager', 'other'],
  })),
  teamSize: Type.Optional(Type.String({ enum: ['solo', 'small', 'medium', 'large'] })),
  ...CommonOnboardingFields,
}, strictKeys(['accountType', 'organizationName', 'memberJobTitle', 'teamSize', 'locale', 'acceptedTerms', 'marketingOptIn']));

export const OnboardingBodySchema = Type.Union([IndividualOnboardingBodySchema, OrganizationOnboardingBodySchema]);
export type OnboardingBody = Static<typeof OnboardingBodySchema>;

export const OnboardingResponseSchema = Type.Object({
  organization: Type.Object({
    id: Type.String(),
    name: Type.String(),
    type: Type.String({ enum: ['INDIVIDUAL', 'ORGANIZATION'] }),
    plan: Type.String({ enum: ['STARTER', 'PRO', 'ENTERPRISE'] }),
  }),
  onboarding: Type.Object({
    status: Type.Literal('completed'),
    completedAt: Type.String({ format: 'date-time' }),
  }),
});

export const OnboardingErrorResponseSchema = (statusCode: number, codes: string[], description: string) =>
  Type.Object({
    statusCode: Type.Literal(statusCode),
    error: Type.String(),
    code: Type.String({ enum: codes }),
    message: Type.String(),
  }, { description });
