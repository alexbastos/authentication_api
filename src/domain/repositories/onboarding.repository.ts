// ─── Domain Repository Contract — Onboarding ─────────────────────────────

export type OnboardingAccountType = 'INDIVIDUAL' | 'ORGANIZATION';
export type ConsentKind = 'TERMS' | 'PRIVACY' | 'MARKETING';

export interface CompleteOnboardingCommand {
  userId: string;
  /** Fields left undefined are not changed. `name` is only applied to INDIVIDUAL accounts. */
  user: { name?: string; locale?: string; occupation?: string | null; referralSource?: string | null };
  organization: { name: string; baseSlug: string; type: OnboardingAccountType; teamSize: string | null };
  member: { jobTitle: string | null };
  consents: Array<{ kind: ConsentKind; version: string; granted: boolean; scope: string | null }>;
  client: { ipAddress: string | null; userAgent: string | null };
}

export interface CompleteOnboardingResult {
  organization: { id: string; name: string; type: string; plan: string };
  completedAt: Date;
}

export interface IOnboardingRepository {
  /**
   * Atomically creates the user's first organization (OWNER membership), records consents
   * and marks onboarding as completed. Throws OnboardingAlreadyCompletedError when the user
   * already completed onboarding (including concurrent attempts).
   */
  complete(cmd: CompleteOnboardingCommand): Promise<CompleteOnboardingResult>;
}
