import { describe, expect, it, vi } from 'vitest';
import { User } from '../../../domain/entities/user.entity.js';
import { Role, UserStatus } from '../../../domain/entities/role.entity.js';
import {
  EmailNotVerifiedError,
  OnboardingAlreadyCompletedError,
  OnboardingPausedError,
  UserNotFoundError,
} from '../../../domain/errors/domain-errors.js';
import type { IUserRepository } from '../../../domain/repositories/user.repository.js';
import type {
  CompleteOnboardingCommand,
  CompleteOnboardingResult,
  IOnboardingRepository,
} from '../../../domain/repositories/onboarding.repository.js';
import { CompleteOnboardingUseCase, type CompleteOnboardingInput } from './complete-onboarding.use-case.js';

const COMPLETED_AT = new Date('2026-12-12T10:00:00.000Z');

function makeUser(overrides: Partial<{ emailVerified: boolean; onboardingCompletedAt: Date | null }> = {}): User {
  return new User({
    id: 'user-1',
    name: 'Placeholder',
    email: 'ana@example.com',
    passwordHash: null,
    emailVerified: overrides.emailVerified ?? true,
    role: Role.USER,
    status: UserStatus.ACTIVE,
    socialAccounts: [],
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    onboardingCompletedAt: overrides.onboardingCompletedAt ?? null,
  });
}

function setup(user: User | null = makeUser(), onboardingEnabled = true) {
  const findById = vi.fn().mockResolvedValue(user);
  const users = { findById } as unknown as IUserRepository;
  const complete = vi.fn(async (cmd: CompleteOnboardingCommand): Promise<CompleteOnboardingResult> => ({
    organization: { id: 'org-1', name: cmd.organization.name, type: cmd.organization.type, plan: 'STARTER' },
    completedAt: COMPLETED_AT,
  }));
  const onboarding: IOnboardingRepository = { complete };
  const useCase = new CompleteOnboardingUseCase(users, onboarding, { terms: '2026-12', privacy: '2026-12' }, {
    onboardingEnabled,
  });
  return { useCase, complete, findById };
}

const individual: CompleteOnboardingInput = {
  userId: 'user-1',
  accountType: 'INDIVIDUAL',
  name: 'Ana Souza',
  occupation: 'orthopedic-surgeon',
  referralSource: 'congresso',
  locale: 'pt-BR',
  acceptedTerms: true,
  marketingOptIn: false,
  ipAddress: '203.0.113.7',
  userAgent: 'Mozilla/5.0',
};

const organization: CompleteOnboardingInput = {
  userId: 'user-1',
  accountType: 'ORGANIZATION',
  organizationName: 'Clínica Boa Vista',
  memberJobTitle: 'clinical-director',
  teamSize: 'small',
  locale: 'pt-BR',
  acceptedTerms: true,
  marketingOptIn: true,
  ipAddress: null,
  userAgent: null,
};

describe('CompleteOnboardingUseCase', () => {
  it('paused_throws_before_any_read', async () => {
    const { useCase, complete, findById } = setup(makeUser(), false);
    await expect(useCase.execute(individual)).rejects.toBeInstanceOf(OnboardingPausedError);
    expect(findById).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('INDIVIDUAL: names the organization after the user and updates the user name', async () => {
    const { useCase, complete } = setup();
    await useCase.execute(individual);

    const cmd = complete.mock.calls[0][0];
    expect(cmd.userId).toBe('user-1');
    expect(cmd.organization).toEqual({ name: 'Ana Souza', baseSlug: 'ana-souza', type: 'INDIVIDUAL', teamSize: null });
    expect(cmd.user.name).toBe('Ana Souza');
    expect(cmd.user.occupation).toBe('orthopedic-surgeon');
    expect(cmd.user.referralSource).toBe('congresso');
    expect(cmd.user.locale).toBe('pt-BR');
    expect(cmd.client).toEqual({ ipAddress: '203.0.113.7', userAgent: 'Mozilla/5.0' });
  });

  it('ORGANIZATION: uses organizationName, teamSize and jobTitle and leaves the user name untouched', async () => {
    const { useCase, complete } = setup();
    await useCase.execute(organization);

    const cmd = complete.mock.calls[0][0];
    expect(cmd.organization.name).toBe('Clínica Boa Vista');
    expect(cmd.organization.baseSlug).toBe('clinica-boa-vista');
    expect(cmd.organization.type).toBe('ORGANIZATION');
    expect(cmd.organization.teamSize).toBe('small');
    expect(cmd.member.jobTitle).toBe('clinical-director');
    expect(cmd.user.name).toBeUndefined();
  });

  it('records TERMS, PRIVACY and MARKETING consents with server-side versions', async () => {
    const { useCase, complete } = setup();
    await useCase.execute(individual);

    const { consents } = complete.mock.calls[0][0];
    expect(consents).toHaveLength(3);
    expect(consents).toEqual([
      { kind: 'TERMS', version: '2026-12', granted: true, scope: null },
      { kind: 'PRIVACY', version: '2026-12', granted: true, scope: null },
      { kind: 'MARKETING', version: '2026-12', granted: false, scope: null },
    ]);
  });

  it('MARKETING consent follows marketingOptIn', async () => {
    const { useCase, complete } = setup();
    await useCase.execute(organization);

    const marketing = complete.mock.calls[0][0].consents.find((c) => c.kind === 'MARKETING');
    expect(marketing?.granted).toBe(true);
  });

  it('rejects an unverified e-mail without touching the repository', async () => {
    const { useCase, complete } = setup(makeUser({ emailVerified: false }));
    await expect(useCase.execute(individual)).rejects.toBeInstanceOf(EmailNotVerifiedError);
    expect(complete).not.toHaveBeenCalled();
  });

  it('rejects an unknown user', async () => {
    const { useCase, complete } = setup(null);
    await expect(useCase.execute(individual)).rejects.toBeInstanceOf(UserNotFoundError);
    expect(complete).not.toHaveBeenCalled();
  });

  it('short-circuits a user that already completed onboarding', async () => {
    const { useCase, complete } = setup(makeUser({ onboardingCompletedAt: COMPLETED_AT }));
    await expect(useCase.execute(individual)).rejects.toBeInstanceOf(OnboardingAlreadyCompletedError);
    expect(complete).not.toHaveBeenCalled();
  });

  it('returns the organization and a completed onboarding status with an ISO timestamp', async () => {
    const { useCase } = setup();
    const result = await useCase.execute(individual);

    expect(result).toEqual({
      organization: { id: 'org-1', name: 'Ana Souza', type: 'INDIVIDUAL', plan: 'STARTER' },
      onboarding: { status: 'completed', completedAt: '2026-12-12T10:00:00.000Z' },
    });
  });
});
