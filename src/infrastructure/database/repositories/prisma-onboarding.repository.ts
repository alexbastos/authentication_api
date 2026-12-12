// ─── Prisma Onboarding Repository ─────────────────────────────────────────
// Concurrency is enforced by the database: the user row is locked (SELECT … FOR UPDATE)
// for the whole transaction, and the partial unique index
// organizations_one_individual_per_owner is the last line of defence.

import { randomInt } from 'node:crypto';
import { Prisma, type PrismaClient } from '@prisma/client';
import type {
  CompleteOnboardingCommand,
  CompleteOnboardingResult,
  IOnboardingRepository,
} from '../../../domain/repositories/onboarding.repository.js';
import { OrgRole } from '../../../domain/entities/role.entity.js';
import { OnboardingAlreadyCompletedError, UserNotFoundError } from '../../../domain/errors/domain-errors.js';

type Tx = Prisma.TransactionClient;
type OrganizationRow = { id: string; name: string; type: string; plan: string };

const MAX_SUFFIX_ATTEMPTS = 5;
const SUFFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const SUFFIX_LENGTH = 4;
const IP_ADDRESS_MAX = 45;
const USER_AGENT_MAX = 500;
const INDIVIDUAL_OWNER_INDEX = 'organizations_one_individual_per_owner';

/** Crypto-secure 4-char [a-z0-9] suffix. */
export function randomSlugSuffix(): string {
  let suffix = '';
  for (let i = 0; i < SUFFIX_LENGTH; i += 1) suffix += SUFFIX_ALPHABET[randomInt(SUFFIX_ALPHABET.length)];
  return suffix;
}

function uniqueViolationTargets(error: unknown): string[] | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return null;
  // meta.target is an array of columns, or the constraint/index name depending on the engine path.
  const target = error.meta?.target;
  if (Array.isArray(target)) return target.map(String);
  if (typeof target === 'string') return [target];
  return [];
}

function isSlugConflict(targets: string[]): boolean {
  return targets.some((t) => t === 'slug' || t === 'organizations_slug_key');
}

function isIndividualOwnerConflict(targets: string[]): boolean {
  // The only unique constraint on owner_user_id is the partial INDIVIDUAL index.
  return targets.some((t) => t === 'owner_user_id' || t === INDIVIDUAL_OWNER_INDEX);
}

function truncate(value: string | null, max: number): string | null {
  return value === null ? null : value.slice(0, max);
}

export class PrismaOnboardingRepository implements IOnboardingRepository {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly slugSuffix: () => string = randomSlugSuffix,
  ) {}

  async complete(cmd: CompleteOnboardingCommand): Promise<CompleteOnboardingResult> {
    return this.prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<{ onboarding_completed_at: Date | null }[]>`
          SELECT onboarding_completed_at FROM users WHERE id = ${cmd.userId} FOR UPDATE`;
        if (rows.length === 0) throw new UserNotFoundError(cmd.userId);
        if (rows[0].onboarding_completed_at !== null) throw new OnboardingAlreadyCompletedError();

        const organization = await this.createOrganization(tx, cmd);

        // Same membership semantics as PrismaOrganizationRepository.createWithOwner.
        await tx.organizationMember.create({
          data: {
            organizationId: organization.id,
            userId: cmd.userId,
            role: OrgRole.OWNER,
            jobTitle: cmd.member.jobTitle,
          },
        });

        if (cmd.consents.length > 0) {
          const ipAddress = truncate(cmd.client.ipAddress, IP_ADDRESS_MAX);
          const userAgent = truncate(cmd.client.userAgent, USER_AGENT_MAX);
          await tx.userConsent.createMany({
            data: cmd.consents.map((consent) => ({
              userId: cmd.userId,
              kind: consent.kind,
              version: consent.version,
              granted: consent.granted,
              scope: consent.scope,
              ipAddress,
              userAgent,
            })),
          });
        }

        const completedAt = new Date();
        await tx.user.update({
          where: { id: cmd.userId },
          data: {
            ...(cmd.organization.type === 'INDIVIDUAL' && cmd.user.name !== undefined ? { name: cmd.user.name } : {}),
            ...(cmd.user.locale !== undefined ? { locale: cmd.user.locale } : {}),
            ...(cmd.user.occupation !== undefined ? { occupation: cmd.user.occupation } : {}),
            ...(cmd.user.referralSource !== undefined ? { referralSource: cmd.user.referralSource } : {}),
            onboardingCompletedAt: completedAt,
          },
        });

        return {
          organization: {
            id: organization.id,
            name: organization.name,
            type: organization.type,
            plan: organization.plan,
          },
          completedAt,
        };
      },
      // Concurrent attempts queue on the row lock; give them room before timing out.
      { maxWait: 5000, timeout: 10000 },
    );
  }

  /**
   * Inserts the organization with baseSlug, retrying with a random suffix on slug collisions.
   * Each attempt runs under a savepoint: in Postgres a failed statement aborts the whole
   * transaction unless it is rolled back to a savepoint first.
   */
  private async createOrganization(tx: Tx, cmd: CompleteOnboardingCommand): Promise<OrganizationRow> {
    const { name, baseSlug, type, teamSize } = cmd.organization;

    for (let attempt = 0; attempt <= MAX_SUFFIX_ATTEMPTS; attempt += 1) {
      const slug = attempt === 0 ? baseSlug : `${baseSlug}-${this.slugSuffix()}`;
      await tx.$executeRaw`SAVEPOINT onboarding_create_org`;
      try {
        const created = await tx.organization.create({
          data: { name, slug, type, teamSize, ownerUserId: cmd.userId },
          select: { id: true, name: true, type: true, plan: true },
        });
        await tx.$executeRaw`RELEASE SAVEPOINT onboarding_create_org`;
        return created;
      } catch (error) {
        const targets = uniqueViolationTargets(error);
        if (targets === null) throw error;
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT onboarding_create_org`;
        if (isIndividualOwnerConflict(targets)) throw new OnboardingAlreadyCompletedError();
        if (!isSlugConflict(targets)) throw error;
      }
    }

    throw new Error(`Unable to allocate a unique organization slug after ${MAX_SUFFIX_ATTEMPTS} suffixed attempts`);
  }
}
