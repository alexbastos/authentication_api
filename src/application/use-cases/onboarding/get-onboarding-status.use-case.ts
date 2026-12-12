// ─── Use Case: Get Onboarding Status ──────────────────────────────────────

import type { IUserRepository } from '../../../domain/repositories/user.repository.js';
import type { IOrgInvitationRepository } from '../../../domain/repositories/org-invitation.repository.js';
import { UserNotFoundError } from '../../../domain/errors/domain-errors.js';

export interface OnboardingStatus {
  status: 'pending' | 'completed';
  completedAt: string | null;
  /** Only present while pending; a count only, never invitation details. */
  pendingInvitations?: number;
}

export class GetOnboardingStatusUseCase {
  constructor(
    private readonly users: IUserRepository,
    private readonly invitations: IOrgInvitationRepository,
  ) {}

  /** `userId` must come from the verified access token. */
  async execute(userId: string): Promise<OnboardingStatus> {
    const user = await this.users.findById(userId);
    if (!user) throw new UserNotFoundError(userId);

    if (user.onboardingCompletedAt) {
      return { status: 'completed', completedAt: user.onboardingCompletedAt.toISOString() };
    }
    const pendingInvitations = await this.invitations.countPendingByEmail(user.email);
    return { status: 'pending', completedAt: null, pendingInvitations };
  }
}
