// ─── Environment Configuration ────────────────────────────────────────────

import { z } from 'zod';
import { isIP } from 'node:net';
import { normalizePem } from '../security/jwt-key-source.js';

const booleanFromString = z.preprocess((value) => {
  if (typeof value === 'string') {
    if (value.toLowerCase() === 'true') return true;
    if (value.toLowerCase() === 'false') return false;
  }
  return value;
}, z.boolean());

const optionalEncryptionKey = z.preprocess(
  (value) => value === '' ? undefined : value,
  z.string().regex(/^[0-9a-fA-F]{64}$/).optional(),
);

const optionalPem = z.preprocess(
  (value) => value === '' ? undefined : value,
  z.string().optional(),
);

// Version label of an accepted legal document; stored in user_consents.version (VARCHAR(20)).
const documentVersion = z.preprocess(
  (value) => value === '' ? undefined : value,
  z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9._-]+$/).optional(),
);

const trustedProxyCidrs = z.string().default('').superRefine((value, context) => {
  for (const entry of value.split(',').map((item) => item.trim()).filter(Boolean)) {
    const [address, prefix, ...extra] = entry.split('/');
    const ipVersion = isIP(address);
    const maxPrefix = ipVersion === 4 ? 32 : 128;
    const parsedPrefix = prefix === undefined ? maxPrefix : Number(prefix);
    if (
      extra.length > 0 ||
      ipVersion === 0 ||
      !Number.isInteger(parsedPrefix) ||
      parsedPrefix < 0 ||
      parsedPrefix > maxPrefix
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Invalid trusted proxy IP or CIDR: ${entry}`,
      });
    }
  }
});

const authAppUrls = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}, z.record(z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/), z.string().url()).default({}));

const applicationIdPattern = /^[a-z0-9][a-z0-9._-]{0,79}$/;

const authApplicationEntry = z
  .object({
    appUrl: z.string().url(),
    productName: z.string().trim().min(1).max(100),
    fromAddress: z.string().email(),
    products: z.array(z.string().min(1).max(80)).default([]),
    // Goes into e-mail HTML: https only in every environment.
    logoUrl: z
      .string()
      .url()
      .refine((value) => value.startsWith('https://'), 'logoUrl must be an https URL')
      .optional(),
  })
  .strict();

// Invalid JSON is reported as an issue (never defaulted) and the raw value is never echoed.
const authApplications = z
  .string()
  .default('{}')
  .transform((value, context) => {
    if (value.trim() === '') return {};
    try {
      return JSON.parse(value) as unknown;
    } catch {
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'AUTH_APPLICATIONS must be valid JSON' });
      return z.NEVER;
    }
  })
  .pipe(z.record(z.string().regex(applicationIdPattern), authApplicationEntry));

const productIdPattern = /^[a-z0-9][a-z0-9._-]{0,79}$/;

const authProductEntry = z
  .object({
    audience: z.string().trim().min(1).max(255),
    name: z.string().trim().min(1).max(100),
    termsVersion: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9._-]+$/).optional(),
  })
  .strict();

// Invalid JSON is reported as an issue and the raw value is never echoed.
const authProducts = z
  .string()
  .default('{}')
  .transform((value, context) => {
    if (value.trim() === '') return {};
    try {
      return JSON.parse(value) as unknown;
    } catch {
      context.addIssue({ code: z.ZodIssueCode.custom, message: 'AUTH_PRODUCTS must be valid JSON' });
      return z.NEVER;
    }
  })
  .pipe(z.record(z.string().regex(productIdPattern), authProductEntry));

// Returns [] instead of throwing so the parsed URL (which holds the password) never reaches an error.
function safeSslmodes(databaseUrl: string): string[] {
  try {
    return new URL(databaseUrl).searchParams.getAll('sslmode');
  } catch {
    return [];
  }
}

const envSchema = z.object({
  // Server
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  TRUST_PROXY: booleanFromString.default(false),
  TRUSTED_PROXY_CIDRS: trustedProxyCidrs,
  ENABLE_SWAGGER: booleanFromString.default(false),

  // Database
  DATABASE_URL: z.string().url(),

  // Redis
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
  REDIS_PASSWORD: z.string().default(''),
  REDIS_DB: z.coerce.number().int().min(0).default(0),
  REDIS_TLS: booleanFromString.default(false),
  // When true, Postgres and Redis connections must use TLS (e.g. RDS, ElastiCache).
  REQUIRE_DATASTORE_TLS: booleanFromString.default(false),

  // JWT
  JWT_PRIVATE_KEY: optionalPem,
  JWT_PUBLIC_KEY: optionalPem,
  JWT_PRIVATE_KEY_PATH: z.string().default('./keys/private.pem'),
  JWT_PUBLIC_KEY_PATH: z.string().default('./keys/public.pem'),
  JWT_ACCESS_TOKEN_EXPIRY: z.string().regex(/^\d+[smhd]$/).default('15m'),
  JWT_REFRESH_TOKEN_EXPIRY_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  JWT_ISSUER: z.string().default('authentication-api'),
  JWT_AUDIENCE: z.string().default('authentication-api'),
  SERVICE_TOKEN_AUDIENCES: z.string().default('billing-api').transform(
    (value) => value.split(',').map((item) => item.trim()).filter(Boolean),
  ),
  SERVICE_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
  VETORTHOPLAN_AUDIENCE: z.string().min(1).max(255).default('vetorthoplan-api'),

  // Google OAuth
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),

  // Rate Limiting
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(100),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60000),

  // CORS
  CORS_ORIGIN: z.string().default('http://localhost:3001'),

  // Bcrypt
  BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),

  // Frontend URL (used for email links — must point to the frontend app, NOT the API)
  APP_URL: z.string().default('http://localhost:3001'),
  // Optional allowlist for app-specific account email links.
  AUTH_APP_URLS: authAppUrls,
  // Per-application branding: { "<id>": { appUrl, productName, fromAddress, products, logoUrl? } }.
  AUTH_APPLICATIONS: authApplications,
  // Product name used in account e-mails when no applicationId is sent (legacy clients).
  APP_PRODUCT_NAME: z.string().trim().min(1).max(100).default('Sua conta'),

  // Product registry: { "<productId>": { audience, name, termsVersion? } }. Empty = single default product.
  AUTH_PRODUCTS: authProducts,
  DEFAULT_PRODUCT_ID: z.string().regex(productIdPattern).default('vetorthoplan'),
  // observe: legacy calls (no productId) are only logged; enforce: they are rejected.
  PRODUCT_ENTRY_ENFORCEMENT: z.enum(['observe', 'enforce']).default('observe'),

  // Persisted application/product config. "env" ignores the database entirely (restore mode).
  APPLICATION_CONFIG_SOURCE: z.enum(['database', 'env']).default('database'),
  APPLICATION_CONFIG_REFRESH_SECONDS: z.coerce.number().int().min(5).max(300).default(30),
  EMAIL_ALLOWED_SENDER_DOMAINS: z.string().default('').transform((value) =>
    value.split(',').map((d) => d.trim().toLowerCase()).filter(Boolean),
  ),

  // Email Configuration
  EMAIL_PROVIDER: z.enum(['console', 'ses']).default('console'),
  EMAIL_FROM_ADDRESS: z.string().default('capcodesolucoes@gmail.com'),
  AWS_REGION: z.string().default('us-east-1'),
  AWS_ENDPOINT_URL: z.string().optional(),

  // Email Verification
  VERIFICATION_TOKEN_EXPIRY_HOURS: z.coerce.number().int().min(1).max(168).default(24),

  // Password Reset
  PASSWORD_RESET_TOKEN_EXPIRY_HOURS: z.coerce.number().int().min(1).max(24).default(1),

  // Brute Force Protection
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),

  // MFA / 2FA
  MFA_ISSUER_NAME: z.string().default('AuthenticationAPI'),
  MFA_CODE_TTL_MINUTES: z.coerce.number().int().min(1).max(30).default(10),
  MFA_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  ADMIN_MFA_REQUIRED: booleanFromString.default(true),
  DATA_ENCRYPTION_KEY: optionalEncryptionKey,

  // Avatar / S3 Storage
  S3_AVATAR_BUCKET: z.string().default('authentication-api-avatars'),
  AVATAR_MAX_SIZE_MB: z.coerce.number().int().min(1).max(20).default(5),

  // Onboarding — versions of the documents the user accepts (never taken from the client)
  TERMS_VERSION: documentVersion,
  PRIVACY_VERSION: documentVersion,
}).superRefine((env, context) => {
  if (Boolean(env.JWT_PRIVATE_KEY) !== Boolean(env.JWT_PUBLIC_KEY)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['JWT_PRIVATE_KEY'],
      message: 'JWT_PRIVATE_KEY and JWT_PUBLIC_KEY must be set together',
    });
  }
  if (env.JWT_PRIVATE_KEY && !normalizePem(env.JWT_PRIVATE_KEY).startsWith('-----BEGIN PRIVATE KEY-----')) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['JWT_PRIVATE_KEY'],
      message: 'JWT_PRIVATE_KEY must be a PKCS#8 PEM',
    });
  }
  if (env.JWT_PUBLIC_KEY && !normalizePem(env.JWT_PUBLIC_KEY).startsWith('-----BEGIN PUBLIC KEY-----')) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['JWT_PUBLIC_KEY'],
      message: 'JWT_PUBLIC_KEY must be an SPKI PEM',
    });
  }
  if (env.TRUST_PROXY && env.TRUSTED_PROXY_CIDRS.split(',').every((value) => !value.trim())) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['TRUSTED_PROXY_CIDRS'],
      message: 'At least one trusted proxy IP or CIDR is required when TRUST_PROXY=true',
    });
  }
  if (env.NODE_ENV === 'production' && !env.DATA_ENCRYPTION_KEY) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['DATA_ENCRYPTION_KEY'],
      message: 'Required in production to encrypt MFA and webhook secrets at rest',
    });
  }
  if (env.NODE_ENV === 'production' && !env.ADMIN_MFA_REQUIRED) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['ADMIN_MFA_REQUIRED'], message: 'ADMIN_MFA_REQUIRED cannot be false in production' });
  }
  for (const key of ['TERMS_VERSION', 'PRIVACY_VERSION'] as const) {
    if (env.NODE_ENV === 'production' && !env[key]) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: 'Required in production to record accepted document versions' });
    }
  }
  if (env.NODE_ENV === 'production' && env.CORS_ORIGIN.split(',').map((value) => value.trim()).includes('*')) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['CORS_ORIGIN'], message: 'Wildcard CORS is forbidden in production' });
  }
  if (env.NODE_ENV === 'production' && env.EMAIL_PROVIDER === 'console') {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['EMAIL_PROVIDER'], message: 'Console email provider is forbidden in production' });
  }
  for (const [applicationId, appUrl] of Object.entries(env.AUTH_APP_URLS)) {
    const parsed = new URL(appUrl);
    if (
      (env.NODE_ENV === 'production' && parsed.protocol !== 'https:') ||
      !['http:', 'https:'].includes(parsed.protocol) || parsed.search || parsed.hash
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_APP_URLS'],
        message: `Invalid verification frontend URL configured for application ${applicationId}`,
      });
    }
  }
  for (const [applicationId, application] of Object.entries(env.AUTH_APPLICATIONS ?? {})) {
    // Zod may still run this refinement after a field-level failure; malformed entries already carry their own issue.
    if (!URL.canParse(String(application?.appUrl))) continue;
    const parsed = new URL(application.appUrl);
    if (
      (env.NODE_ENV === 'production' && parsed.protocol !== 'https:') ||
      !['http:', 'https:'].includes(parsed.protocol) || parsed.search || parsed.hash
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_APPLICATIONS'],
        message: `Invalid frontend URL configured for application ${applicationId}`,
      });
    }
  }
  {
    const products = env.AUTH_PRODUCTS ?? {};
    const productIds = Object.keys(products);
    const reserved = new Set([env.JWT_AUDIENCE, 'mfa-challenge']);
    const seen = new Set<string>();
    for (const [productId, product] of Object.entries(products)) {
      const audience = product?.audience;
      if (typeof audience !== 'string') continue;
      if (reserved.has(audience)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['AUTH_PRODUCTS'],
          message: `Product ${productId} uses a reserved audience`,
        });
      }
      if (seen.has(audience)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['AUTH_PRODUCTS'],
          message: `Product ${productId} shares its audience with another product`,
        });
      }
      seen.add(audience);
    }
    if (productIds.length === 0 && reserved.has(env.VETORTHOPLAN_AUDIENCE)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['VETORTHOPLAN_AUDIENCE'],
        message: 'VETORTHOPLAN_AUDIENCE uses a reserved audience',
      });
    }
    if (productIds.length > 0 && !productIds.includes(env.DEFAULT_PRODUCT_ID)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_PRODUCTS'],
        message: 'AUTH_PRODUCTS must contain DEFAULT_PRODUCT_ID',
      });
    }
    // Legacy (no productId) tokens use the default product audience; it must stay the one the VetOrthoPlan API accepts.
    const defaultAudience = products[env.DEFAULT_PRODUCT_ID]?.audience;
    if (productIds.length > 0 && typeof defaultAudience === 'string' && defaultAudience !== env.VETORTHOPLAN_AUDIENCE) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['AUTH_PRODUCTS'],
        message: 'AUTH_PRODUCTS[DEFAULT_PRODUCT_ID].audience must equal VETORTHOPLAN_AUDIENCE',
      });
    }
    const known = new Set(productIds.length > 0 ? productIds : [env.DEFAULT_PRODUCT_ID]);
    for (const [applicationId, application] of Object.entries(env.AUTH_APPLICATIONS ?? {})) {
      for (const productId of application?.products ?? []) {
        if (!known.has(productId)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['AUTH_APPLICATIONS'],
            message: `Application ${applicationId} references unknown product ${productId}`,
          });
        }
      }
    }
  }
  if (env.NODE_ENV === 'production' && !env.REDIS_PASSWORD) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['REDIS_PASSWORD'], message: 'Redis authentication is required in production' });
  }
  if (env.REQUIRE_DATASTORE_TLS) {
    // Loopback Redis (sidecar in the same task) never leaves the network namespace, so TLS is waived only there.
    const redisIsLoopback = ['127.0.0.1', '::1', 'localhost'].includes(env.REDIS_HOST);
    if (!env.REDIS_TLS && !redisIsLoopback) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_TLS'],
        message: 'REDIS_TLS must be true when REQUIRE_DATASTORE_TLS=true',
      });
    }
    // Message never includes the URL: it carries credentials.
    // Prisma only supports disable|prefer|require and applies the last sslmode, so every value must be require.
    const sslmodes = safeSslmodes(env.DATABASE_URL);
    if (sslmodes.length === 0 || sslmodes.some((mode) => mode !== 'require')) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message:
          'DATABASE_URL must use sslmode=require (Prisma does not support verify-ca/verify-full; use sslcert + sslaccept=strict for certificate verification)',
      });
    }
  }
});

export type Env = z.infer<typeof envSchema>;

export type ParseEnvResult =
  | { success: true; data: Env }
  | { success: false; issues: { path: string; message: string }[] };

export function parseEnv(source: NodeJS.ProcessEnv): ParseEnvResult {
  const result = envSchema.safeParse(source);
  if (result.success) return { success: true, data: result.data };
  // Only paths and messages: received values (secrets, PEMs) are never included.
  return {
    success: false,
    issues: result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  };
}

export function loadEnv(): Env {
  const result = parseEnv(process.env);

  if (!result.success) {
    console.error('❌ Invalid environment variables:');
    for (const issue of result.issues) {
      console.error(`  ${issue.path || '(root)'}: ${issue.message}`);
    }
    process.exit(1);
  }

  return result.data;
}
