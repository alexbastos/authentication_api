import { describe, expect, it, vi } from 'vitest';
import { User } from '../../../domain/entities/user.entity.js';
import { Role, UserStatus } from '../../../domain/entities/role.entity.js';
import { UserNotFoundError } from '../../../domain/errors/domain-errors.js';
import type { IUserRepository } from '../../../domain/repositories/user.repository.js';
import type { IOrgInvitationRepository } from '../../../domain/repositories/org-invitation.repository.js';
import { GetOnboardingStatusUseCase } from './get-onboarding-status.use-case.js';

function makeUser(overrides: Partial<{ passwordHash: string | null; onboardingCompletedAt: Date | null }> = {}): User {
  return new User({
    id: 'user-1',
    name: 'Ana',
    email: 'Ana@Example.com',
    passwordHash: overrides.passwordHash === undefined ? 'hash' : overrides.passwordHash,
    emailVerified: true,
    role: Role.USER,
    status: UserStatus.ACTIVE,
    socialAccounts: [],
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    onboardingCompletedAt: overrides.onboardingCompletedAt ?? null,
  });
}

function setup(user: User | null, pending = 0, onboardingEnabled = true) {
  const findById = vi.fn().mockResolvedValue(user);
  const countPendingByEmail = vi.fn().mockResolvedValue(pending);
  const uc = new GetOnboardingStatusUseCase(
    { findById } as unknown as IUserRepository,
    { countPendingByEmail } as unknown as IOrgInvitationRepository,
    { onboardingEnabled },
  );
  return { uc, findById, countPendingByEmail };
}

describe('GetOnboardingStatusUseCase', () => {
  it('pending with the switch off is unavailable', async () => {
    const { uc } = setup(makeUser(), 1, false);
    await expect(uc.execute('user-1')).resolves.toMatchObject({ status: 'pending', available: false });
  });

  it('completed stays available even with the switch off', async () => {
    const { uc } = setup(makeUser({ onboardingCompletedAt: new Date('2026-12-12T10:00:00.000Z') }), 0, false);
    await expect(uc.execute('user-1')).resolves.toMatchObject({ status: 'completed', available: true });
  });

  it('returns pending with the pending invitation count', async () => {
    const { uc, countPendingByEmail } = setup(makeUser(), 2);
    await expect(uc.execute('user-1')).resolves.toEqual({
      status: 'pending',
      completedAt: null,
      available: true,
      pendingInvitations: 2,
    });
    expect(countPendingByEmail).toHaveBeenCalledWith('ana@example.com');
  });

  it('returns completed with ISO date and no pendingInvitations', async () => {
    const { uc, countPendingByEmail } = setup(
      makeUser({ onboardingCompletedAt: new Date('2026-12-12T10:00:00.000Z') }),
      3,
    );
    const result = await uc.execute('user-1');
    expect(result).toEqual({
      status: 'completed',
      completedAt: '2026-12-12T10:00:00.000Z',
      available: true,
    });
    expect('pendingInvitations' in result).toBe(false);
    expect(countPendingByEmail).not.toHaveBeenCalled();
  });

  it('treats a Google user (no password) without completion as pending', async () => {
    const { uc } = setup(makeUser({ passwordHash: null }), 0);
    await expect(uc.execute('user-1')).resolves.toEqual({
      status: 'pending',
      completedAt: null,
      available: true,
      pendingInvitations: 0,
    });
  });

  it('throws UserNotFoundError for an unknown user', async () => {
    const { uc } = setup(null);
    await expect(uc.execute('nope')).rejects.toBeInstanceOf(UserNotFoundError);
  });
});
