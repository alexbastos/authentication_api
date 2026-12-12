// ─── Auth Routes ──────────────────────────────────────────────────────────

import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { strictBodyValidatorCompiler } from '../strict-validator.js';
import type { AuthController } from '../controllers/auth.controller.js';
import {
  LoginBodySchema,
  LoginResponseSchema,
  RegisterBodySchema,
  RegisterResponseSchema,
  SocialLoginBodySchema,
  SocialLoginResponseSchema,
  RefreshTokenBodySchema,
  RefreshTokenResponseSchema,
  OrganizationTokenParamsSchema,
  OrganizationTokenBodySchema,
  OrganizationTokenResponseSchema,
  LogoutBodySchema,
  ValidateTokenBodySchema,
  ValidateTokenResponseSchema,
  JWKSResponseSchema,
  ErrorResponseSchema,
  MessageResponseSchema,
  VerifyEmailBodySchema,
  ForgotPasswordBodySchema,
  ResetPasswordBodySchema,
  ChangePasswordBodySchema,
  ResendVerificationBodySchema,
  ForwardedClientContextHeadersSchema,
} from '../schemas/auth.schema.js';

export function registerAuthRoutes(
  app: FastifyInstance,
  controller: AuthController,
  authMiddleware: preHandlerHookHandler,
) {
  // ─── POST /authentication_api/api/v1/auth/register ─────────────────────────────────────
  app.post('/authentication_api/api/v1/auth/register', {
    schema: {
      tags: ['Auth'],
      summary: 'Register a new user',
      description: 'Creates a new user account with email and password. Validates password complexity. Sends a verification email automatically. Optional applicationId selects the link URL, sender (fromAddress) and product name; AUTH_APPLICATIONS takes precedence over legacy AUTH_APP_URLS; an unknown id returns 400 AUTH_APP_URL_UNCONFIGURED. When omitted, APP_URL preserves the legacy default.',
      body: RegisterBodySchema,
      response: {
        201: RegisterResponseSchema,
        400: ErrorResponseSchema,
        409: ErrorResponseSchema,
      },
    },
    handler: controller.register.bind(controller),
  });

  // ─── POST /authentication_api/api/v1/auth/login ────────────────────────────────────────
  app.post('/authentication_api/api/v1/auth/login', {
    schema: {
      tags: ['Auth'],
      summary: 'Login with email and password',
      description: 'Authenticates the credentials. Returns type=authenticated with final session tokens when MFA is not required, or type=mfa_required with a single-use 5-minute mfaToken and the methods accepted for that attempt. TOTP accounts may use TOTP or EMAIL; EMAIL accounts may use EMAIL. RECOVERY is included only while unused recovery codes remain. The MFA challenge uses HTTP 200 and never includes access or refresh tokens. Requires email verification and includes brute-force protection (5 attempts / 15 min).',
      headers: ForwardedClientContextHeadersSchema,
      body: LoginBodySchema,
      response: {
        200: LoginResponseSchema,
        401: ErrorResponseSchema,
        403: ErrorResponseSchema,
        429: ErrorResponseSchema,
      },
    },
    handler: controller.login.bind(controller),
  });

  // ─── POST /authentication_api/api/v1/auth/login/social ─────────────────────────────────
  app.post('/authentication_api/api/v1/auth/login/social', {
    schema: {
      tags: ['Auth', 'Social Login'],
      summary: 'Login with social provider (Google, Apple, etc.)',
      description: 'Validates the social provider token and returns either a completed session or the same MFA challenge used by password login. No session token is issued before MFA succeeds.',
      headers: ForwardedClientContextHeadersSchema,
      body: SocialLoginBodySchema,
      response: {
        200: SocialLoginResponseSchema,
        400: ErrorResponseSchema,
        401: ErrorResponseSchema,
        403: ErrorResponseSchema,
      },
    },
    handler: controller.socialLogin.bind(controller),
  });

  // ─── POST /authentication_api/api/v1/auth/verify-email ─────────────────────────────────
  app.post('/authentication_api/api/v1/auth/verify-email', {
    schema: {
      tags: ['Auth', 'Email Verification'],
      summary: 'Verify email address',
      description: 'Confirms the user email address using the token received by email. Must be called before user can log in. The optional applicationId identifies the application the link was opened from; if the token was issued for a different application the request fails with APPLICATION_MISMATCH (400). Tokens issued without an application, and requests without applicationId, are accepted. An applicationId that is not configured returns 400 AUTH_APP_URL_UNCONFIGURED before the token is looked up.',
      body: VerifyEmailBodySchema,
      response: {
        200: MessageResponseSchema,
        400: ErrorResponseSchema,
      },
    },
    handler: controller.verifyEmail.bind(controller),
  });

  // ─── POST /authentication_api/api/v1/auth/resend-verification ──────────────────────────
  app.post('/authentication_api/api/v1/auth/resend-verification', {
    config: {
      rateLimit: {
        max: 3,
        timeWindow: '15 minutes',
      },
    },
    schema: {
      tags: ['Auth', 'Email Verification'],
      summary: 'Resend verification email',
      description: 'Resends the verification email to the given address. Optional applicationId selects the link URL, sender (fromAddress) and product name; AUTH_APPLICATIONS takes precedence over legacy AUTH_APP_URLS; an unknown id returns 400 AUTH_APP_URL_UNCONFIGURED. Always returns success to prevent user enumeration.\n\n**Security Protections:**\n- Rate Limited to 3 requests per 15 minutes per IP.\n- Cooldown mechanism: will silently ignore requests if the last token was generated less than 2 minutes ago.',
      body: ResendVerificationBodySchema,
      response: {
        200: MessageResponseSchema,
        400: ErrorResponseSchema,
        429: ErrorResponseSchema,
      },
    },
    handler: controller.resendVerification.bind(controller),
  });

  // ─── POST /authentication_api/api/v1/auth/forgot-password ──────────────────────────────
  app.post('/authentication_api/api/v1/auth/forgot-password', {
    config: {
      rateLimit: {
        max: 3,
        timeWindow: '15 minutes',
      },
    },
    schema: {
      tags: ['Auth', 'Password Recovery'],
      summary: 'Request password reset',
      description: 'Sends a password reset email to the given address. Optional applicationId selects the link URL, sender (fromAddress) and product name; AUTH_APPLICATIONS takes precedence over legacy AUTH_APP_URLS; an unknown id returns 400 AUTH_APP_URL_UNCONFIGURED. Always returns success to prevent user enumeration. Token expiry follows PASSWORD_RESET_TOKEN_EXPIRY_HOURS. Limited to 3 requests per 15 minutes per network identity.',
      body: ForgotPasswordBodySchema,
      response: {
        200: MessageResponseSchema,
        400: ErrorResponseSchema,
        429: ErrorResponseSchema,
      },
    },
    handler: controller.forgotPassword.bind(controller),
  });

  // ─── POST /authentication_api/api/v1/auth/reset-password ───────────────────────────────
  app.post('/authentication_api/api/v1/auth/reset-password', {
    schema: {
      tags: ['Auth', 'Password Recovery'],
      summary: 'Reset password with token',
      description: 'Resets the user password using the token received by email. Revokes all active sessions for security.',
      body: ResetPasswordBodySchema,
      response: {
        200: MessageResponseSchema,
        400: ErrorResponseSchema,
      },
    },
    handler: controller.resetPassword.bind(controller),
  });

  // ─── PUT /authentication_api/api/v1/auth/change-password ───────────────────────────────
  app.route({
    method: 'PUT',
    url: '/authentication_api/api/v1/auth/change-password',
    preHandler: [authMiddleware],
    schema: {
      tags: ['Auth'],
      summary: 'Change password (authenticated)',
      description: 'Changes the password for the authenticated user. Requires current password for confirmation. New password must meet complexity requirements and differ from current.',
      body: ChangePasswordBodySchema,
      response: {
        200: MessageResponseSchema,
        400: ErrorResponseSchema,
        401: ErrorResponseSchema,
      },
      security: [{ bearerAuth: [] }],
    },
    handler: controller.changePassword.bind(controller),
  });

  // ─── POST /authentication_api/api/v1/auth/refresh ──────────────────────────────────────
  app.post('/authentication_api/api/v1/auth/refresh', {
    schema: {
      tags: ['Auth'],
      summary: 'Refresh access token',
      description: 'Exchanges a valid refresh token for a new access token + refresh token pair. Implements token rotation: the old refresh token is invalidated.',
      headers: ForwardedClientContextHeadersSchema,
      body: RefreshTokenBodySchema,
      response: {
        200: RefreshTokenResponseSchema,
        401: ErrorResponseSchema,
      },
    },
    handler: controller.refresh.bind(controller),
  });

  // ─── POST /authentication_api/api/v1/auth/organizations/:orgId/token ───
  app.post<{ Params: { orgId: string }; Body?: { productId?: string } | null }>('/authentication_api/api/v1/auth/organizations/:orgId/token', {
    preHandler: authMiddleware,
    validatorCompiler: strictBodyValidatorCompiler,
    // Legacy clients send no body at all: treat it as `{}` so it stays valid.
    preValidation: async (request) => {
      if (request.body === undefined || request.body === null) request.body = {};
    },
    config: {
      rateLimit: {
        max: 10,
        timeWindow: '1 minute',
      },
    },
    schema: {
      tags: ['Auth', 'Organizations'],
      summary: 'Issue a product-scoped access token for an organization',
      description: 'Requires a valid authentication-api access token. Verifies active organization membership, then returns an RS256 access token for the audience of the requested product (body.productId, optional; defaults to the default product) with org_id and org_role (the caller\'s role in the organization: OWNER, ADMIN, MEMBER or VIEWER), and a separate refresh-token session. When productId is given, the organization must have an ACTIVE entry in that product (403 PRODUCT_NOT_ENABLED otherwise; 400 UNKNOWN_PRODUCT for an unregistered id) and the token carries a product_id claim. The body is optional.',
      params: OrganizationTokenParamsSchema,
      body: OrganizationTokenBodySchema,
      response: {
        200: OrganizationTokenResponseSchema,
        400: ErrorResponseSchema,
        401: ErrorResponseSchema,
        403: ErrorResponseSchema,
        404: ErrorResponseSchema,
        429: ErrorResponseSchema,
      },
      security: [{ bearerAuth: [] }],
    },
    handler: controller.issueOrganizationToken.bind(controller),
  });

  // ─── POST /authentication_api/api/v1/auth/logout ───────────────────────────────────────
  app.post('/authentication_api/api/v1/auth/logout', {
    schema: {
      tags: ['Auth'],
      summary: 'Logout (revoke tokens)',
      description: 'Revokes the authenticated logical session, its complete refresh-token family, and the access-token JTI. Requires a valid internal Bearer token in Authorization.',
      body: LogoutBodySchema,
      response: {
        204: { type: 'null', description: 'Successfully logged out' },
        401: ErrorResponseSchema,
      },
      security: [{ bearerAuth: [] }],
    },
    handler: controller.logout.bind(controller),
  });

  // ─── POST /authentication_api/api/v1/auth/validate ─────────────────────────────────────
  app.post('/authentication_api/api/v1/auth/validate', {
    schema: {
      tags: ['Auth', 'API Gateway'],
      summary: 'Validate a JWT token',
      description: 'Used by the API Gateway or other microservices to validate an access token. Checks signature, expiration, and Redis blocklist.',
      body: ValidateTokenBodySchema,
      response: {
        200: ValidateTokenResponseSchema,
        401: ErrorResponseSchema,
      },
    },
    handler: controller.validate.bind(controller),
  });

  // ─── GET /authentication_api/api/v1/auth/.well-known/jwks.json ─────────────────────────
  app.get('/authentication_api/api/v1/auth/.well-known/jwks.json', {
    schema: {
      tags: ['Auth', 'OIDC'],
      summary: 'JSON Web Key Set (JWKS)',
      description: 'Public endpoint that exposes the RS256 public key for JWT verification. Other microservices can use this to verify tokens without shared secrets.',
      response: {
        200: JWKSResponseSchema,
      },
    },
    handler: controller.jwks.bind(controller),
  });
}
