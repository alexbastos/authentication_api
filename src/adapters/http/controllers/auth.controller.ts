// ─── Auth Controller ──────────────────────────────────────────────────────
// Thin adapter layer: receives HTTP, calls use case, formats response

import type { FastifyRequest, FastifyReply } from 'fastify';
import type { AuthenticateUserUseCase } from '../../../application/use-cases/auth/authenticate-user.use-case.js';
import type { AuthenticateSocialUseCase } from '../../../application/use-cases/auth/authenticate-social.use-case.js';
import type { ValidateTokenUseCase } from '../../../application/use-cases/auth/validate-token.use-case.js';
import type { RefreshTokenUseCase } from '../../../application/use-cases/auth/refresh-token.use-case.js';
import type { RevokeTokenUseCase } from '../../../application/use-cases/auth/revoke-token.use-case.js';
import type { RegisterUserUseCase } from '../../../application/use-cases/user/register-user.use-case.js';
import type { VerifyEmailUseCase } from '../../../application/use-cases/auth/verify-email.use-case.js';
import type { ResendVerificationEmailUseCase } from '../../../application/use-cases/auth/resend-verification-email.use-case.js';
import type { RequestPasswordResetUseCase } from '../../../application/use-cases/auth/request-password-reset.use-case.js';
import type { ResetPasswordUseCase } from '../../../application/use-cases/auth/reset-password.use-case.js';
import type { ChangePasswordUseCase } from '../../../application/use-cases/auth/change-password.use-case.js';
import type { ITokenManager } from '../../../application/ports/token-manager.port.js';
import type { IssueOrganizationTokenUseCase } from '../../../application/use-cases/auth/issue-organization-token.use-case.js';
import type {
  LoginBody, RegisterBody, SocialLoginBody, RefreshTokenBody,
  LogoutBody, ValidateTokenBody, VerifyEmailBody,
  ForgotPasswordBody, ResetPasswordBody, ChangePasswordBody,
  ResendVerificationBody,
} from '../schemas/auth.schema.js';
import { SocialProvider } from '../../../domain/entities/role.entity.js';
import type { IApplicationRegistry } from '../../../application/ports/application-registry.port.js';
import { resolveClientContext } from '../client-context.js';

export class AuthController {
  constructor(
    private readonly authenticateUserUC: AuthenticateUserUseCase,
    private readonly authenticateSocialUC: AuthenticateSocialUseCase,
    private readonly validateTokenUC: ValidateTokenUseCase,
    private readonly refreshTokenUC: RefreshTokenUseCase,
    private readonly revokeTokenUC: RevokeTokenUseCase,
    private readonly registerUserUC: RegisterUserUseCase,
    private readonly tokenManager: ITokenManager,
    private readonly verifyEmailUC: VerifyEmailUseCase,
    private readonly resendVerificationEmailUC: ResendVerificationEmailUseCase,
    private readonly requestPasswordResetUC: RequestPasswordResetUseCase,
    private readonly resetPasswordUC: ResetPasswordUseCase,
    private readonly changePasswordUC: ChangePasswordUseCase,
    private readonly applicationRegistry: IApplicationRegistry,
    private readonly verificationTokenExpiryHours: number,
    private readonly passwordResetTokenExpiryHours: number,
    private readonly issueOrganizationTokenUC?: IssueOrganizationTokenUseCase,
  ) {}

  async register(request: FastifyRequest<{ Body: RegisterBody }>, reply: FastifyReply) {
    const application = this.applicationRegistry.resolve(request.body.applicationId);
    if (!application) return this.unconfiguredAppResponse(reply);
    const result = await this.registerUserUC.execute({
      name: request.body.name,
      email: request.body.email,
      password: request.body.password,
      application,
      verificationTokenExpiryHours: this.verificationTokenExpiryHours,
    });

    return reply.status(201).send(result);
  }

  async login(request: FastifyRequest<{ Body: LoginBody }>, reply: FastifyReply) {
    const client = resolveClientContext(request);
    const result = await this.authenticateUserUC.execute({
      email: request.body.email,
      password: request.body.password,
      identifier: client.ipAddress,
      userAgent: client.userAgent,
      ipAddress: client.ipAddress,
    });

    return this.sendSensitiveResponse(reply, result);
  }

  async socialLogin(request: FastifyRequest<{ Body: SocialLoginBody }>, reply: FastifyReply) {
    const client = resolveClientContext(request);
    const result = await this.authenticateSocialUC.execute({
      provider: request.body.provider as SocialProvider,
      token: request.body.token,
      userAgent: client.userAgent,
      ipAddress: client.ipAddress,
    });

    return this.sendSensitiveResponse(reply, result);
  }

  async refresh(request: FastifyRequest<{ Body: RefreshTokenBody }>, reply: FastifyReply) {
    const client = resolveClientContext(request);
    const result = await this.refreshTokenUC.execute({
      refreshToken: request.body.refreshToken,
      ipAddress: client.ipAddress,
    });

    return this.sendSensitiveResponse(reply, result);
  }

  async issueOrganizationToken(
    request: FastifyRequest<{ Params: { orgId: string }; Body?: { productId?: string } | null }>,
    reply: FastifyReply,
  ) {
    if (!this.issueOrganizationTokenUC || !request.user) {
      throw new Error('Organization token issuance is not configured');
    }
    const client = resolveClientContext(request);
    const result = await this.issueOrganizationTokenUC.execute({
      userId: request.user.sub,
      email: request.user.email,
      role: request.user.role,
      organizationId: request.params.orgId,
      productId: request.body?.productId,
      userAgent: client.userAgent,
      ipAddress: client.ipAddress,
    });
    return this.sendSensitiveResponse(reply, result);
  }

  private sendSensitiveResponse(reply: FastifyReply, payload: unknown) {
    reply.header('Cache-Control', 'no-store');
    reply.header('Pragma', 'no-cache');
    return reply.status(200).send(payload);
  }

  private unconfiguredAppResponse(reply: FastifyReply) {
    return reply.status(400).send({
      statusCode: 400,
      error: 'Bad Request',
      code: 'AUTH_APP_URL_UNCONFIGURED',
      message: 'The requested application has no configured account email URL',
    });
  }

  async logout(request: FastifyRequest<{ Body: LogoutBody }>, reply: FastifyReply) {
    const authHeader = request.headers.authorization;
    const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';

    await this.revokeTokenUC.execute({
      accessToken,
      refreshToken: request.body.refreshToken,
    });

    return reply.status(204).send();
  }

  async validate(request: FastifyRequest<{ Body: ValidateTokenBody }>, reply: FastifyReply) {
    const result = await this.validateTokenUC.execute({
      token: request.body.token,
    });

    return reply.status(200).send(result);
  }

  async jwks(_request: FastifyRequest, reply: FastifyReply) {
    const jwks = await this.tokenManager.getJWKS();
    return reply.status(200).send(jwks);
  }

  // ─── New Endpoints ────────────────────────────────────────────────────

  async verifyEmail(request: FastifyRequest<{ Body: VerifyEmailBody }>, reply: FastifyReply) {
    const { applicationId } = request.body;
    if (applicationId !== undefined && !this.applicationRegistry.isKnown(applicationId)) {
      return this.unconfiguredAppResponse(reply);
    }
    const result = await this.verifyEmailUC.execute({
      token: request.body.token,
      applicationId: request.body.applicationId,
    });

    return reply.status(200).send(result);
  }

  async resendVerification(request: FastifyRequest<{ Body: ResendVerificationBody }>, reply: FastifyReply) {
    const application = this.applicationRegistry.resolve(request.body.applicationId);
    if (!application) return this.unconfiguredAppResponse(reply);
    const result = await this.resendVerificationEmailUC.execute({
      email: request.body.email,
      application,
      expiryHours: this.verificationTokenExpiryHours,
    });

    return reply.status(200).send(result);
  }

  async forgotPassword(request: FastifyRequest<{ Body: ForgotPasswordBody }>, reply: FastifyReply) {
    const application = this.applicationRegistry.resolve(request.body.applicationId);
    if (!application) return this.unconfiguredAppResponse(reply);
    const result = await this.requestPasswordResetUC.execute({
      email: request.body.email,
      application,
      expiryHours: this.passwordResetTokenExpiryHours,
    });

    return reply.status(200).send(result);
  }

  async resetPassword(request: FastifyRequest<{ Body: ResetPasswordBody }>, reply: FastifyReply) {
    const result = await this.resetPasswordUC.execute({
      token: request.body.token,
      newPassword: request.body.newPassword,
    });

    return reply.status(200).send(result);
  }

  async changePassword(request: FastifyRequest, reply: FastifyReply) {
    const body = request.body as ChangePasswordBody;
    const result = await this.changePasswordUC.execute({
      userId: request.user!.sub,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
    });

    return reply.status(200).send(result);
  }
}
