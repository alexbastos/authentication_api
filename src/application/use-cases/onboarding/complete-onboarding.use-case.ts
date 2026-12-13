// ─── Use Case: Complete Onboarding ────────────────────────────────────────

import type { IUserRepository } from '../../../domain/repositories/user.repository.js';
import type {
  CompleteOnboardingCommand,
  CompleteOnboardingResult,
  IOnboardingRepository,
} from '../../../domain/repositories/onboarding.repository.js';
import {
  EmailNotVerifiedError,
  OnboardingAlreadyCompletedError,
  OnboardingPausedError,
  UserNotFoundError,
} from '../../../domain/errors/domain-errors.js';
import { slugify } from '../../services/slug.service.js';

interface OnboardingCommonInput {
  /** Must come from the verified access token, never from the request body. */
  userId: string;
  locale?: string;
  acceptedTerms: true;
  marketingOptIn: boolean;
  ipAddress: string | null;
  userAgent: string | null;
}

export type CompleteOnboardingInput =
  | (OnboardingCommonInput & { accountType: 'INDIVIDUAL'; name: string; occupation?: string; referralSource?: string })
  | (OnboardingCommonInput & { accountType: 'ORGANIZATION'; organizationName: string; memberJobTitle?: string; teamSize?: string });

export interface CompleteOnboardingOutput {
  organization: CompleteOnboardingResult['organization'];
  onboarding: { status: 'completed'; completedAt: string };
}

export interface DocumentVersions {
  terms: string;
  privacy: string;
}

export class CompleteOnboardingUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly onboarding: IOnboardingRepository,
    private readonly versions: DocumentVersions,
    private readonly options: { onboardingEnabled: boolean },
  ) {}

  async execute(input: CompleteOnboardingInput): Promise<CompleteOnboardingOutput> {
    // Kill switch first: nothing is read or written while onboarding is paused.
    if (!this.options.onboardingEnabled) throw new OnboardingPausedError();

    const user = await this.users.findById(input.userId);
    if (!user) throw new UserNotFoundError(input.userId);
    if (!user.emailVerified) throw new EmailNotVerifiedError();
    // Fast path only: the repository re-checks under a row lock.
    if (user.onboardingCompletedAt) throw new OnboardingAlreadyCompletedError();

    const result = await this.onboarding.complete(this.toCommand(input));

    return {
      organization: result.organization,
      onboarding: { status: 'completed', completedAt: result.completedAt.toISOString() },
    };
  }

  private toCommand(input: CompleteOnboardingInput): CompleteOnboardingCommand {
    // Document versions are always the server's; scope per product arrives in E3.
    const consents: CompleteOnboardingCommand['consents'] = [
      { kind: 'TERMS', version: this.versions.terms, granted: true, scope: null },
      { kind: 'PRIVACY', version: this.versions.privacy, granted: true, scope: null },
      { kind: 'MARKETING', version: this.versions.privacy, granted: input.marketingOptIn, scope: null },
    ];
    const client = { ipAddress: input.ipAddress, userAgent: input.userAgent };

    if (input.accountType === 'INDIVIDUAL') {
      const name = input.name.trim();
      return {
        userId: input.userId,
        user: { name, locale: input.locale, occupation: input.occupation, referralSource: input.referralSource },
        organization: { name, baseSlug: slugify(name), type: 'INDIVIDUAL', teamSize: null },
        member: { jobTitle: null },
        consents,
        client,
      };
    }

    const organizationName = input.organizationName.trim();
    return {
      userId: input.userId,
      user: { locale: input.locale },
      organization: {
        name: organizationName,
        baseSlug: slugify(organizationName),
        type: 'ORGANIZATION',
        teamSize: input.teamSize ?? null,
      },
      member: { jobTitle: input.memberJobTitle ?? null },
      consents,
      client,
    };
  }
}
