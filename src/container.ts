// ─── Dependency Injection Container ───────────────────────────────────────
// Manual composition root — no DI framework needed

import { PrismaClient } from '@prisma/client';
import type { Env } from './infrastructure/config/env.js';

// Infrastructure
import { PrismaUserRepository } from './infrastructure/database/repositories/prisma-user.repository.js';
import { PrismaRefreshTokenRepository } from './infrastructure/database/repositories/prisma-refresh-token.repository.js';
import { PrismaSessionRepository } from './infrastructure/database/repositories/prisma-session.repository.js';
import { PrismaClientAppRepository } from './infrastructure/database/repositories/prisma-client-app.repository.js';
import { PrismaVerificationTokenRepository } from './infrastructure/database/repositories/prisma-verification-token.repository.js';
import { PrismaLoginHistoryRepository } from './infrastructure/database/repositories/prisma-login-history.repository.js';
import { PrismaOrganizationRepository } from './infrastructure/database/repositories/prisma-organization.repository.js';
import { PrismaOrgInvitationRepository } from './infrastructure/database/repositories/prisma-org-invitation.repository.js';
import { PrismaPermissionRepository } from './infrastructure/database/repositories/prisma-permission.repository.js';
import { PrismaCustomRoleRepository } from './infrastructure/database/repositories/prisma-custom-role.repository.js';
import { PrismaWebhookRepository } from './infrastructure/database/repositories/prisma-webhook.repository.js';
import { PrismaAuthorizationCodeRepository } from './infrastructure/database/repositories/prisma-authorization-code.repository.js';
import { PrismaOAuthConsentRepository } from './infrastructure/database/repositories/prisma-oauth-consent.repository.js';
import { PrismaMfaRepository } from './infrastructure/database/repositories/prisma-mfa.repository.js';
import { PrismaAccountSecurityRepository } from './infrastructure/database/repositories/prisma-account-security.repository.js';
import { PrismaOnboardingRepository } from './infrastructure/database/repositories/prisma-onboarding.repository.js';
import { HttpWebhookDispatcher } from './infrastructure/webhook/webhook-dispatcher.js';
import { SecureWebhookUrlValidator } from './infrastructure/webhook/webhook-url-validator.js';
import { RedisCacheProvider } from './infrastructure/cache/redis-cache.provider.js';
import { BcryptHasher } from './infrastructure/security/bcrypt-hasher.js';
import { jwtKeySourceFromEnv } from './infrastructure/security/jwt-key-source.js';
import { JoseTokenManager } from './infrastructure/security/jose-token-manager.js';
import { TotpService } from './infrastructure/security/totp.service.js';
import { SecureTokenService } from './infrastructure/security/secure-token.service.js';
import { AesGcmDataProtector } from './infrastructure/security/aes-gcm-data-protector.js';
import { GeoIpService } from './infrastructure/geo/geoip.service.js';
import { S3StorageService } from './infrastructure/storage/s3-storage.service.js';
import { GoogleOAuthProvider } from './infrastructure/social/google-oauth.provider.js';
import { SocialAuthProviderRegistry } from './infrastructure/social/social-auth-registry.js';
import { ConsoleEmailService } from './infrastructure/email/console-email.service.js';
import { AwsSesEmailService } from './infrastructure/email/aws-ses-email.service.js';
// Use Cases — Auth
import { AuthenticateUserUseCase } from './application/use-cases/auth/authenticate-user.use-case.js';
import { AuthenticateSocialUseCase } from './application/use-cases/auth/authenticate-social.use-case.js';
import { ValidateTokenUseCase } from './application/use-cases/auth/validate-token.use-case.js';
import { RefreshTokenUseCase } from './application/use-cases/auth/refresh-token.use-case.js';
import { IssueOrganizationTokenUseCase } from './application/use-cases/auth/issue-organization-token.use-case.js';
import { RevokeTokenUseCase } from './application/use-cases/auth/revoke-token.use-case.js';
import { VerifyEmailUseCase } from './application/use-cases/auth/verify-email.use-case.js';
import { ResendVerificationEmailUseCase } from './application/use-cases/auth/resend-verification-email.use-case.js';
import { RequestPasswordResetUseCase } from './application/use-cases/auth/request-password-reset.use-case.js';
import { ResetPasswordUseCase } from './application/use-cases/auth/reset-password.use-case.js';
import { ChangePasswordUseCase } from './application/use-cases/auth/change-password.use-case.js';
// Use Cases — User
import { RegisterUserUseCase } from './application/use-cases/user/register-user.use-case.js';
import { GetUserUseCase } from './application/use-cases/user/get-user.use-case.js';
import { UpdateUserUseCase } from './application/use-cases/user/update-user.use-case.js';
import { DeleteUserUseCase } from './application/use-cases/user/delete-user.use-case.js';
import { ListUsersUseCase } from './application/use-cases/user/list-users.use-case.js';
import { UploadAvatarUseCase } from './application/use-cases/user/upload-avatar.use-case.js';
import { DeleteAvatarUseCase } from './application/use-cases/user/delete-avatar.use-case.js';
// Use Cases — Client App
import { RegisterClientAppUseCase } from './application/use-cases/client-app/register-client-app.use-case.js';
import { GetClientAppUseCase, ClientAppHistoryUseCase } from './application/use-cases/client-app/get-client-app.use-case.js';
import { UpdateClientAppUseCase } from './application/use-cases/client-app/update-client-app.use-case.js';
import { ListClientAppsUseCase } from './application/use-cases/client-app/list-client-apps.use-case.js';
// Use Cases — Session
import { ListSessionsUseCase } from './application/use-cases/session/list-sessions.use-case.js';
import { RevokeSessionUseCase } from './application/use-cases/session/revoke-session.use-case.js';
import { GetLoginHistoryUseCase } from './application/use-cases/session/get-login-history.use-case.js';
// Use Cases — Social
import { LinkSocialAccountUseCase } from './application/use-cases/social/link-social-account.use-case.js';
import { UnlinkSocialAccountUseCase } from './application/use-cases/social/unlink-social-account.use-case.js';
// Use Cases — Organization
import { CreateOrganizationUseCase } from './application/use-cases/organization/create-organization.use-case.js';
import { ListUserOrganizationsUseCase } from './application/use-cases/organization/list-user-organizations.use-case.js';
import { GetOrganizationUseCase } from './application/use-cases/organization/get-organization.use-case.js';
import { UpdateOrganizationUseCase } from './application/use-cases/organization/update-organization.use-case.js';
import { InviteMemberUseCase } from './application/use-cases/organization/invite-member.use-case.js';
import { AcceptInvitationUseCase } from './application/use-cases/organization/accept-invitation.use-case.js';
import { RemoveMemberUseCase } from './application/use-cases/organization/remove-member.use-case.js';
import { ChangeMemberRoleUseCase } from './application/use-cases/organization/change-member-role.use-case.js';
import { EnterProductUseCase } from './application/use-cases/organization/enter-product.use-case.js';
import { ListOrganizationProductsUseCase } from './application/use-cases/organization/list-organization-products.use-case.js';
import { PrismaOrganizationProductRepository } from './infrastructure/database/repositories/prisma-organization-product.repository.js';
import { ListOrganizationMembersUseCase } from './application/use-cases/organization/list-organization-members.use-case.js';
// Use Cases — Onboarding
import { GetOnboardingStatusUseCase } from './application/use-cases/onboarding/get-onboarding-status.use-case.js';
import { CompleteOnboardingUseCase } from './application/use-cases/onboarding/complete-onboarding.use-case.js';
// Use Cases — RBAC
import { ListPermissionsUseCase } from './application/use-cases/rbac/list-permissions.use-case.js';
import { CreateCustomRoleUseCase } from './application/use-cases/rbac/create-custom-role.use-case.js';
import { UpdateCustomRoleUseCase } from './application/use-cases/rbac/update-custom-role.use-case.js';
import { DeleteCustomRoleUseCase } from './application/use-cases/rbac/delete-custom-role.use-case.js';
import { AssignRoleToUserUseCase } from './application/use-cases/rbac/assign-role-to-user.use-case.js';
import { RemoveRoleFromUserUseCase } from './application/use-cases/rbac/remove-role-from-user.use-case.js';
import { GetUserPermissionsUseCase } from './application/use-cases/rbac/get-user-permissions.use-case.js';
import { ListRolesUseCase } from './application/use-cases/rbac/list-roles.use-case.js';
import { GetRoleUseCase } from './application/use-cases/rbac/get-role.use-case.js';
// Use Cases — Webhook
import { RegisterWebhookUseCase } from './application/use-cases/webhook/register-webhook.use-case.js';
import { ListWebhooksUseCase } from './application/use-cases/webhook/list-webhooks.use-case.js';
import { UpdateWebhookUseCase } from './application/use-cases/webhook/update-webhook.use-case.js';
import { DeleteWebhookUseCase } from './application/use-cases/webhook/delete-webhook.use-case.js';
import { DispatchEventUseCase } from './application/use-cases/webhook/dispatch-event.use-case.js';
import { RetryFailedDeliveriesUseCase } from './application/use-cases/webhook/retry-failed-deliveries.use-case.js';
import { GetWebhookUseCase } from './application/use-cases/webhook/get-webhook.use-case.js';
import { ListWebhookDeliveriesUseCase } from './application/use-cases/webhook/list-webhook-deliveries.use-case.js';
import { TestWebhookUseCase } from './application/use-cases/webhook/test-webhook.use-case.js';
// Use Cases — OAuth
import { AuthorizeUseCase } from './application/use-cases/oauth/authorize.use-case.js';
import { GrantConsentUseCase } from './application/use-cases/oauth/grant-consent.use-case.js';
import { TokenExchangeUseCase } from './application/use-cases/oauth/token-exchange.use-case.js';
import { ClientCredentialsUseCase } from './application/use-cases/oauth/client-credentials.use-case.js';
import { UserInfoUseCase } from './application/use-cases/oauth/userinfo.use-case.js';
// Use Cases — MFA
import { SetupMfaUseCase } from './application/use-cases/mfa/setup-mfa.use-case.js';
import { VerifyMfaSetupUseCase } from './application/use-cases/mfa/verify-mfa-setup.use-case.js';
import { ValidateMfaCodeUseCase } from './application/use-cases/mfa/validate-mfa-code.use-case.js';
import { DisableMfaUseCase } from './application/use-cases/mfa/disable-mfa.use-case.js';
import { GetMfaStatusUseCase } from './application/use-cases/mfa/get-mfa-status.use-case.js';
import { RegenerateRecoveryCodesUseCase } from './application/use-cases/mfa/regenerate-recovery-codes.use-case.js';
import { SendMfaEmailCodeUseCase } from './application/use-cases/mfa/send-mfa-email-code.use-case.js';
import { CompleteMfaLoginUseCase } from './application/use-cases/mfa/complete-mfa-login.use-case.js';
import { MfaChallengeService } from './application/services/mfa-challenge.service.js';

// Controllers
import type { IProductRegistry } from './application/ports/product-registry.port.js';
import { EnvProductRegistry } from './infrastructure/config/env-product-registry.js';
import { AdminApplicationController } from './adapters/http/controllers/admin-application.controller.js';
import { AdminProductController } from './adapters/http/controllers/admin-product.controller.js';
import {
  ApplicationConfigHistoryUseCase,
  CreateApplicationConfigUseCase,
  GetApplicationConfigUseCase,
  ListApplicationConfigsUseCase,
  UpdateApplicationConfigUseCase,
  type ApplicationConfigDeps,
} from './application/use-cases/admin/manage-application-config.use-case.js';
import {
  CreateProductConfigUseCase,
  GetProductConfigUseCase,
  ListProductConfigsUseCase,
  ProductConfigHistoryUseCase,
  UpdateProductConfigUseCase,
  type ProductConfigDeps,
} from './application/use-cases/admin/manage-product-config.use-case.js';
import { PrismaAdminConfigRepository } from './infrastructure/database/repositories/prisma-admin-config.repository.js';
import { ConfigSnapshotService } from './application/services/config-snapshot.service.js';
import type { IAdminConfigRepository } from './application/ports/admin-config.repository.port.js';
import { LayeredProductRegistry } from './infrastructure/config/layered-product-registry.js';
import { TemplateEmailPreviewRenderer } from './infrastructure/email/template-email-preview.renderer.js';
import { PreviewApplicationEmailUseCase } from './application/use-cases/admin/preview-application-email.use-case.js';
import { LayeredApplicationRegistry } from './infrastructure/config/layered-application-registry.js';
import { EnvApplicationRegistry } from './infrastructure/config/env-application-registry.js';
import { AuthController } from './adapters/http/controllers/auth.controller.js';
import { UserController } from './adapters/http/controllers/user.controller.js';
import { ClientAppController } from './adapters/http/controllers/client-app.controller.js';
import { SessionController } from './adapters/http/controllers/session.controller.js';
import { OrganizationController } from './adapters/http/controllers/organization.controller.js';
import { RbacController } from './adapters/http/controllers/rbac.controller.js';
import { WebhookController } from './adapters/http/controllers/webhook.controller.js';
import { OAuthController } from './adapters/http/controllers/oauth.controller.js';
import { MfaController } from './adapters/http/controllers/mfa.controller.js';
import { OnboardingController } from './adapters/http/controllers/onboarding.controller.js';

// Middleware
import { createAuthMiddleware } from './adapters/http/middlewares/auth.middleware.js';
import { createMfaRequiredMiddleware } from './adapters/http/middlewares/mfa-required.middleware.js';

export interface Container {
  // Infrastructure
  prisma: PrismaClient;
  redis: RedisCacheProvider;
  hasher: BcryptHasher;
  tokenManager: JoseTokenManager;
  socialRegistry: SocialAuthProviderRegistry;

  // Controllers
  authController: AuthController;
  userController: UserController;
  clientAppController: ClientAppController;
  adminApplicationController: AdminApplicationController;
  adminProductController: AdminProductController;
  sessionController: SessionController;
  organizationController: OrganizationController;
  rbacController: RbacController;
  webhookController: WebhookController;
  oauthController: OAuthController;
  mfaController: MfaController;
  onboardingController: OnboardingController;
  productRegistry: IProductRegistry;
  adminConfigRepository: IAdminConfigRepository;
  configSnapshot: ConfigSnapshotService;
  orgRepository: PrismaOrganizationRepository;
  completeOnboardingUseCase: CompleteOnboardingUseCase;

  // Middleware
  authMiddleware: ReturnType<typeof createAuthMiddleware>;
  oauthAuthMiddleware: ReturnType<typeof createAuthMiddleware>;
  mfaRequiredMiddleware: ReturnType<typeof createMfaRequiredMiddleware>;

  // Lifecycle
  shutdown: () => Promise<void>;
}

function parseAccessTokenTtlSeconds(value: string): number {
  const match = value.match(/^(\d+)([smhd])$/);
  if (!match) throw new Error('JWT_ACCESS_TOKEN_EXPIRY must use a numeric s, m, h, or d suffix');
  const amount = Number(match[1]);
  const multipliers = { s: 1, m: 60, h: 3600, d: 86400 } as const;
  return amount * multipliers[match[2] as keyof typeof multipliers];
}

export function createContainer(env: Env): Container {
  // ─── Infrastructure ─────────────────────────────────────────────────
  const prisma = new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['query', 'info', 'warn', 'error'] : ['error'],
  });

  const redis = new RedisCacheProvider({
    host: env.REDIS_HOST,
    port: env.REDIS_PORT,
    password: env.REDIS_PASSWORD,
    db: env.REDIS_DB,
    tls: env.REDIS_TLS,
  });

  const hasher = new BcryptHasher(env.BCRYPT_SALT_ROUNDS);

  const tokenManager = new JoseTokenManager(
    jwtKeySourceFromEnv(env),
    env.JWT_ISSUER,
    env.JWT_ACCESS_TOKEN_EXPIRY,
    env.JWT_AUDIENCE,
    env.SERVICE_TOKEN_TTL_SECONDS,
  );

  const totpService = new TotpService();
  const secureTokenService = new SecureTokenService();
  const dataProtector = env.DATA_ENCRYPTION_KEY
    ? new AesGcmDataProtector(env.DATA_ENCRYPTION_KEY)
    : undefined;
  const geoIpService = new GeoIpService();

  // Social providers
  const socialRegistry = new SocialAuthProviderRegistry();
  if (env.GOOGLE_CLIENT_ID) {
    socialRegistry.register(new GoogleOAuthProvider(env.GOOGLE_CLIENT_ID));
  }

  // Email service (console for dev, SES for prod)
  const emailService = env.EMAIL_PROVIDER === 'ses'
    ? new AwsSesEmailService(env.EMAIL_FROM_ADDRESS, env.AWS_REGION, env.AWS_ENDPOINT_URL, env.PASSWORD_RESET_TOKEN_EXPIRY_HOURS)
    : new ConsoleEmailService(env.PASSWORD_RESET_TOKEN_EXPIRY_HOURS);

  // ─── Repositories ───────────────────────────────────────────────────
  const userRepository = new PrismaUserRepository(prisma);
  const refreshTokenRepository = new PrismaRefreshTokenRepository(prisma);
  const sessionRepository = new PrismaSessionRepository(prisma);
  const clientAppRepository = new PrismaClientAppRepository(prisma);
  const verificationTokenRepository = new PrismaVerificationTokenRepository(prisma);
  const loginHistoryRepository = new PrismaLoginHistoryRepository(prisma);
  const orgRepository = new PrismaOrganizationRepository(prisma);
  const orgInvitationRepository = new PrismaOrgInvitationRepository(prisma);
  const permissionRepository = new PrismaPermissionRepository(prisma);
  const customRoleRepository = new PrismaCustomRoleRepository(prisma);
  const webhookRepository = new PrismaWebhookRepository(prisma, dataProtector);
  const authCodeRepository = new PrismaAuthorizationCodeRepository(prisma);
  const oauthConsentRepository = new PrismaOAuthConsentRepository(prisma);
  const mfaRepository = new PrismaMfaRepository(prisma, dataProtector);
  const accountSecurityRepository = new PrismaAccountSecurityRepository(prisma);
  const onboardingRepository = new PrismaOnboardingRepository(prisma);

  const webhookUrlValidator = new SecureWebhookUrlValidator();
  const webhookDispatcher = new HttpWebhookDispatcher(webhookUrlValidator, 5000);

  // Storage service
  const storageService = new S3StorageService(
    env.S3_AVATAR_BUCKET,
    env.AWS_REGION,
    env.AWS_ENDPOINT_URL,
  );

  // ─── Use Cases ──────────────────────────────────────────────────────
  const dispatchEventUC = new DispatchEventUseCase(webhookRepository, webhookDispatcher);
  const retryFailedDeliveriesUC = new RetryFailedDeliveriesUseCase(webhookRepository, webhookDispatcher);
  const mfaChallengeService = new MfaChallengeService(tokenManager, redis, env.MFA_MAX_ATTEMPTS);

  const authenticateUserUC = new AuthenticateUserUseCase(
    userRepository, refreshTokenRepository, hasher, tokenManager,
    env.JWT_REFRESH_TOKEN_EXPIRY_DAYS,
    redis, env.LOGIN_MAX_ATTEMPTS, env.LOGIN_LOCKOUT_MINUTES,
    loginHistoryRepository, dispatchEventUC, sessionRepository, geoIpService,
    mfaRepository, mfaChallengeService,
    secureTokenService,
    env.JWT_AUDIENCE,
  );
  const authenticateSocialUC = new AuthenticateSocialUseCase(
    userRepository, refreshTokenRepository, tokenManager, socialRegistry,
    env.JWT_REFRESH_TOKEN_EXPIRY_DAYS, loginHistoryRepository, sessionRepository, geoIpService,
    secureTokenService, mfaRepository, mfaChallengeService, env.JWT_AUDIENCE,
  );
  const validateTokenUC = new ValidateTokenUseCase(tokenManager, redis, userRepository, sessionRepository);
  const adminConfigRepository = new PrismaAdminConfigRepository(prisma);
  const configSnapshot = new ConfigSnapshotService(
    adminConfigRepository,
    { error: (obj, msg) => console.error(JSON.stringify({ level: 'error', msg, ...obj })) },
    { enabled: env.APPLICATION_CONFIG_SOURCE === 'database' },
  );
  const envProductRegistry = new EnvProductRegistry({
    products: env.AUTH_PRODUCTS,
    defaultProductId: env.DEFAULT_PRODUCT_ID,
    defaultAudience: env.VETORTHOPLAN_AUDIENCE,
    defaultName: env.APP_PRODUCT_NAME,
  });
  const productRegistry = new LayeredProductRegistry(configSnapshot, envProductRegistry);
  const organizationProductRepository = new PrismaOrganizationProductRepository(prisma);
  const refreshTokenUC = new RefreshTokenUseCase(
    userRepository, refreshTokenRepository, tokenManager, env.JWT_REFRESH_TOKEN_EXPIRY_DAYS, sessionRepository, geoIpService, secureTokenService, orgRepository,
    organizationProductRepository,
  );
  const issueOrganizationTokenUC = new IssueOrganizationTokenUseCase(
    orgRepository,
    refreshTokenRepository,
    sessionRepository,
    tokenManager,
    geoIpService,
    secureTokenService,
    productRegistry,
    organizationProductRepository,
    env.PRODUCT_ENTRY_ENFORCEMENT,
    (info) => console.warn(JSON.stringify({ level: 'warn', ...info })),
    env.JWT_REFRESH_TOKEN_EXPIRY_DAYS,
    parseAccessTokenTtlSeconds(env.JWT_ACCESS_TOKEN_EXPIRY),
  );
  const revokeTokenUC = new RevokeTokenUseCase(
    tokenManager,
    redis,
    accountSecurityRepository,
    dispatchEventUC,
  );
  const registerUserUC = new RegisterUserUseCase(
    userRepository, hasher, verificationTokenRepository, emailService, dispatchEventUC,
  );
  const verifyEmailUC = new VerifyEmailUseCase(
    userRepository,
    verificationTokenRepository,
    accountSecurityRepository,
    dispatchEventUC,
  );
  const resendVerificationEmailUC = new ResendVerificationEmailUseCase(
    userRepository, verificationTokenRepository, emailService,
  );
  const requestPasswordResetUC = new RequestPasswordResetUseCase(
    userRepository, verificationTokenRepository, emailService,
  );
  const resetPasswordUC = new ResetPasswordUseCase(
    userRepository, verificationTokenRepository, hasher, accountSecurityRepository,
  );
  const changePasswordUC = new ChangePasswordUseCase(
    userRepository, hasher, accountSecurityRepository, dispatchEventUC,
  );
  const getUserUC = new GetUserUseCase(userRepository, storageService);
  const updateUserUC = new UpdateUserUseCase(userRepository, storageService, dispatchEventUC);
  const deleteUserUC = new DeleteUserUseCase(userRepository, accountSecurityRepository, dispatchEventUC);
  const listUsersUC = new ListUsersUseCase(userRepository);
  const uploadAvatarUC = new UploadAvatarUseCase(userRepository, storageService);
  const deleteAvatarUC = new DeleteAvatarUseCase(userRepository, storageService);
  const registerClientAppUC = new RegisterClientAppUseCase(
    clientAppRepository, hasher, env.SERVICE_TOKEN_AUDIENCES, env.JWT_AUDIENCE,
  );
  const listClientAppsUC = new ListClientAppsUseCase(clientAppRepository);

  // Session use cases
  const listSessionsUC = new ListSessionsUseCase(sessionRepository);
  const revokeSessionUC = new RevokeSessionUseCase(accountSecurityRepository);
  const getLoginHistoryUC = new GetLoginHistoryUseCase(loginHistoryRepository);

  // Social account management use cases
  const linkSocialAccountUC = new LinkSocialAccountUseCase(userRepository, socialRegistry);
  const unlinkSocialAccountUC = new UnlinkSocialAccountUseCase(userRepository);

  const applicationRegistry = new LayeredApplicationRegistry(configSnapshot, new EnvApplicationRegistry({
    applications: env.AUTH_APPLICATIONS ?? {},
    legacyAppUrls: env.AUTH_APP_URLS,
    defaultAppUrl: env.APP_URL,
    defaultFromAddress: env.EMAIL_FROM_ADDRESS,
    defaultProductName: env.APP_PRODUCT_NAME,
  }));
  // Organization use cases
  const createOrganizationUC = new CreateOrganizationUseCase(orgRepository);
  const listUserOrganizationsUC = new ListUserOrganizationsUseCase(orgRepository);
  const getOrganizationUC = new GetOrganizationUseCase(orgRepository);
  const updateOrganizationUC = new UpdateOrganizationUseCase(orgRepository);
  const inviteMemberUC = new InviteMemberUseCase(orgRepository, orgInvitationRepository, applicationRegistry);
  const acceptInvitationUC = new AcceptInvitationUseCase(orgRepository, orgInvitationRepository, userRepository);
  const removeMemberUC = new RemoveMemberUseCase(orgRepository);
  const changeMemberRoleUC = new ChangeMemberRoleUseCase(orgRepository);
  const listOrganizationMembersUC = new ListOrganizationMembersUseCase(orgRepository);

  // Onboarding use cases (versions are required in production; "dev" only outside it)
  const completeOnboardingUC = new CompleteOnboardingUseCase(userRepository, onboardingRepository, {
    terms: env.TERMS_VERSION ?? 'dev',
    privacy: env.PRIVACY_VERSION ?? 'dev',
  }, { onboardingEnabled: env.ONBOARDING_ENABLED });

  const getOnboardingStatusUC = new GetOnboardingStatusUseCase(userRepository, orgInvitationRepository, {
    onboardingEnabled: env.ONBOARDING_ENABLED,
  });

  // RBAC use cases
  const listPermissionsUC = new ListPermissionsUseCase(permissionRepository);
  const createCustomRoleUC = new CreateCustomRoleUseCase(
    customRoleRepository,
    permissionRepository,
    orgRepository,
  );
  const updateCustomRoleUC = new UpdateCustomRoleUseCase(customRoleRepository, permissionRepository);
  const deleteCustomRoleUC = new DeleteCustomRoleUseCase(customRoleRepository);
  const assignRoleToUserUC = new AssignRoleToUserUseCase(customRoleRepository, userRepository, orgRepository);
  const removeRoleFromUserUC = new RemoveRoleFromUserUseCase(customRoleRepository);
  const getUserPermissionsUC = new GetUserPermissionsUseCase(customRoleRepository);
  const listRolesUC = new ListRolesUseCase(customRoleRepository);
  const getRoleUC = new GetRoleUseCase(customRoleRepository);

  // Webhook use cases
  const registerWebhookUC = new RegisterWebhookUseCase(
    webhookRepository,
    webhookUrlValidator,
    orgRepository,
  );
  const listWebhooksUC = new ListWebhooksUseCase(webhookRepository);
  const updateWebhookUC = new UpdateWebhookUseCase(webhookRepository, webhookUrlValidator);
  const deleteWebhookUC = new DeleteWebhookUseCase(webhookRepository);
  const getWebhookUC = new GetWebhookUseCase(webhookRepository);
  const listWebhookDeliveriesUC = new ListWebhookDeliveriesUseCase(webhookRepository);
  const testWebhookUC = new TestWebhookUseCase(webhookRepository, dispatchEventUC);

  // OAuth use cases
  const authorizeUC = new AuthorizeUseCase(
    clientAppRepository,
    authCodeRepository,
    oauthConsentRepository,
    secureTokenService,
    5,
  );
  const grantConsentUC = new GrantConsentUseCase(oauthConsentRepository, clientAppRepository);
  const tokenExchangeUC = new TokenExchangeUseCase(
    authCodeRepository,
    clientAppRepository,
    userRepository,
    tokenManager,
    hasher,
    secureTokenService,
    parseAccessTokenTtlSeconds(env.JWT_ACCESS_TOKEN_EXPIRY),
  );
  const clientCredentialsUC = new ClientCredentialsUseCase(clientAppRepository, tokenManager, hasher);
  const userInfoUC = new UserInfoUseCase(userRepository);

  // MFA use cases
  const setupMfaUC = new SetupMfaUseCase(
    userRepository, mfaRepository, totpService, emailService, redis,
    env.MFA_ISSUER_NAME, env.MFA_CODE_TTL_MINUTES, secureTokenService,
  );
  const validateMfaCodeUC = new ValidateMfaCodeUseCase(
    mfaRepository, totpService, hasher, redis, secureTokenService,
    env.MFA_MAX_ATTEMPTS,
  );
  const verifyMfaSetupUC = new VerifyMfaSetupUseCase(
    userRepository, mfaRepository, totpService, hasher, redis, secureTokenService,
  );
  const disableMfaUC = new DisableMfaUseCase(
    userRepository, mfaRepository, validateMfaCodeUC, dispatchEventUC,
  );
  const getMfaStatusUC = new GetMfaStatusUseCase(userRepository, mfaRepository);
  const regenerateRecoveryCodesUC = new RegenerateRecoveryCodesUseCase(
    userRepository, mfaRepository, hasher, validateMfaCodeUC,
  );
  const sendMfaEmailCodeUC = new SendMfaEmailCodeUseCase(
    userRepository, emailService, redis, env.MFA_CODE_TTL_MINUTES, secureTokenService,
  );
  const completeMfaLoginUC = new CompleteMfaLoginUseCase(
    validateMfaCodeUC, mfaChallengeService, tokenManager, userRepository,
    refreshTokenRepository, env.JWT_REFRESH_TOKEN_EXPIRY_DAYS,
    loginHistoryRepository, dispatchEventUC, sessionRepository, geoIpService,
    secureTokenService, env.JWT_AUDIENCE,
  );

  // ─── Middleware ─────────────────────────────────────────────────────
  const authMiddleware = createAuthMiddleware(tokenManager, redis, userRepository, sessionRepository);
  const oauthAuthMiddleware = createAuthMiddleware(
    tokenManager,
    redis,
    userRepository,
    sessionRepository,
    { allowAnyAudience: true },
  );

  const mfaRequiredMiddleware = createMfaRequiredMiddleware({ required: env.ADMIN_MFA_REQUIRED });

  // ─── Controllers ────────────────────────────────────────────────────

  const enterProductUC = new EnterProductUseCase(
    orgRepository, organizationProductRepository, applicationRegistry, productRegistry,
  );
  const listOrganizationProductsUC = new ListOrganizationProductsUseCase(
    orgRepository, organizationProductRepository,
  );
  const authController = new AuthController(
    authenticateUserUC, authenticateSocialUC, validateTokenUC,
    refreshTokenUC, revokeTokenUC, registerUserUC, tokenManager,
    verifyEmailUC, resendVerificationEmailUC,
    requestPasswordResetUC, resetPasswordUC, changePasswordUC,
    applicationRegistry, env.VERIFICATION_TOKEN_EXPIRY_HOURS, env.PASSWORD_RESET_TOKEN_EXPIRY_HOURS,
    issueOrganizationTokenUC,
  );
  const userController = new UserController(
    getUserUC, updateUserUC, deleteUserUC, listUsersUC,
    uploadAvatarUC, deleteAvatarUC, env.AVATAR_MAX_SIZE_MB,
    getOnboardingStatusUC,
  );
  const clientAppController = new ClientAppController(
    registerClientAppUC,
    listClientAppsUC,
    new GetClientAppUseCase(clientAppRepository),
    new UpdateClientAppUseCase(clientAppRepository),
    new ClientAppHistoryUseCase(clientAppRepository, adminConfigRepository),
  );
  const envApplicationRegistry = new EnvApplicationRegistry({
    applications: env.AUTH_APPLICATIONS ?? {},
    legacyAppUrls: env.AUTH_APP_URLS,
    defaultAppUrl: env.APP_URL,
    defaultFromAddress: env.EMAIL_FROM_ADDRESS,
    defaultProductName: env.APP_PRODUCT_NAME,
  });
  const applicationConfigDeps: ApplicationConfigDeps = {
    repo: adminConfigRepository,
    clientApps: clientAppRepository,
    validation: {
      production: env.NODE_ENV === 'production',
      allowedSenderDomains: env.EMAIL_ALLOWED_SENDER_DOMAINS,
      productExists: (id) => productRegistry.resolve(id) !== null,
    },
    envApplications: () =>
      [...new Set([...Object.keys(env.AUTH_APPLICATIONS ?? {}), ...Object.keys(env.AUTH_APP_URLS)])]
        .map((id) => envApplicationRegistry.resolve(id))
        .filter((a): a is NonNullable<typeof a> => a !== null),
    refreshSnapshot: () => configSnapshot.refresh().catch(() => undefined),
  };
  const adminApplicationController = new AdminApplicationController(
    new ListApplicationConfigsUseCase(applicationConfigDeps),
    new GetApplicationConfigUseCase(applicationConfigDeps),
    new CreateApplicationConfigUseCase(applicationConfigDeps),
    new UpdateApplicationConfigUseCase(applicationConfigDeps),
    new ApplicationConfigHistoryUseCase(applicationConfigDeps),
    new PreviewApplicationEmailUseCase({
      repo: adminConfigRepository,
      registry: applicationRegistry,
      validation: applicationConfigDeps.validation,
      renderer: new TemplateEmailPreviewRenderer(env.PASSWORD_RESET_TOKEN_EXPIRY_HOURS),
    }),
  );
  const productConfigDeps: ProductConfigDeps = {
    repo: adminConfigRepository,
    jwtAudience: env.JWT_AUDIENCE,
    defaultProductId: env.DEFAULT_PRODUCT_ID,
    defaultAudience: env.VETORTHOPLAN_AUDIENCE,
    envProducts: () =>
      [...new Set([...Object.keys(env.AUTH_PRODUCTS ?? {}), env.DEFAULT_PRODUCT_ID])]
        .map((id) => envProductRegistry.resolve(id))
        .filter((p): p is NonNullable<typeof p> => p !== null),
    refreshSnapshot: () => configSnapshot.refresh().catch(() => undefined),
  };
  const adminProductController = new AdminProductController(
    new ListProductConfigsUseCase(productConfigDeps),
    new GetProductConfigUseCase(productConfigDeps),
    new CreateProductConfigUseCase(productConfigDeps),
    new UpdateProductConfigUseCase(productConfigDeps),
    new ProductConfigHistoryUseCase(productConfigDeps),
  );
  const sessionController = new SessionController(
    listSessionsUC, revokeSessionUC, getLoginHistoryUC,
    linkSocialAccountUC, unlinkSocialAccountUC,
  );
  const organizationController = new OrganizationController(
    createOrganizationUC, listUserOrganizationsUC, getOrganizationUC,
    updateOrganizationUC, inviteMemberUC, acceptInvitationUC,
    removeMemberUC, changeMemberRoleUC, listOrganizationMembersUC,
    enterProductUC, listOrganizationProductsUC,
  );
  const rbacController = new RbacController(
    listPermissionsUC, createCustomRoleUC, updateCustomRoleUC,
    deleteCustomRoleUC, assignRoleToUserUC, removeRoleFromUserUC,
    getUserPermissionsUC, listRolesUC, getRoleUC,
  );
  const webhookController = new WebhookController(
    registerWebhookUC, listWebhooksUC, updateWebhookUC,
    deleteWebhookUC, getWebhookUC, listWebhookDeliveriesUC, testWebhookUC,
  );
  const oauthController = new OAuthController(
    authorizeUC, grantConsentUC, tokenExchangeUC, userInfoUC, clientCredentialsUC,
  );
  const mfaController = new MfaController(
    setupMfaUC, verifyMfaSetupUC, completeMfaLoginUC,
    disableMfaUC, getMfaStatusUC, regenerateRecoveryCodesUC,
    sendMfaEmailCodeUC, mfaChallengeService,
  );

  // ─── Shutdown ───────────────────────────────────────────────────────
  const shutdown = async () => {
    console.log('[Container] Shutting down...');
    await prisma.$disconnect();
    await redis.disconnect();
    console.log('[Container] All connections closed');
  };

  return {
    prisma,
    redis,
    hasher,
    tokenManager,
    socialRegistry,
    authController,
    userController,
    clientAppController,
    adminApplicationController,
    adminProductController,
    sessionController,
    organizationController,
    rbacController,
    webhookController,
    oauthController,
    mfaController,
    onboardingController: new OnboardingController(completeOnboardingUC),
    productRegistry,
    adminConfigRepository,
    configSnapshot,
    orgRepository,
    completeOnboardingUseCase: completeOnboardingUC,
    authMiddleware,
    oauthAuthMiddleware,
    mfaRequiredMiddleware,
    shutdown,
  };
}
