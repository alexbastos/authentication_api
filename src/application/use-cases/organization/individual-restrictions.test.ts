import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { Organization, OrganizationMember, type OrganizationType } from '../../../domain/entities/organization.entity.js';
import { OrgInvitation } from '../../../domain/entities/org-invitation.entity.js';
import { OrgRole } from '../../../domain/entities/role.entity.js';
import { IndividualAccountRestrictedError, InvitationNotFoundError } from '../../../domain/errors/domain-errors.js';
import { AcceptInvitationUseCase } from './accept-invitation.use-case.js';
import { ChangeMemberRoleUseCase } from './change-member-role.use-case.js';
import { InviteMemberUseCase } from './invite-member.use-case.js';
import { RemoveMemberUseCase } from './remove-member.use-case.js';

const ORG_ID = 'org-1';
const OWNER_ID = 'owner-1';
const registry = { isKnown: vi.fn().mockReturnValue(true) };
const TARGET_ID = 'target-1';

function org(type: OrganizationType): Organization {
  return new Organization({
    id: ORG_ID,
    name: 'Org',
    slug: 'org',
    description: null,
    logoUrl: null,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    type,
    plan: 'STARTER',
    ownerUserId: type === 'INDIVIDUAL' ? OWNER_ID : null,
    teamSize: null,
  });
}

function member(userId: string, role: OrgRole): OrganizationMember {
  return new OrganizationMember({ id: `m-${userId}`, userId, organizationId: ORG_ID, role, joinedAt: new Date() });
}

function orgRepository(type: OrganizationType) {
  return {
    findById: vi.fn().mockResolvedValue(org(type)),
    findMember: vi.fn(async (_orgId: string, userId: string) =>
      userId === OWNER_ID ? member(OWNER_ID, OrgRole.OWNER) : member(userId, OrgRole.MEMBER),
    ),
    updateMemberRole: vi.fn(async (_orgId: string, userId: string, role: OrgRole) => member(userId, role)),
    removeMember: vi.fn().mockResolvedValue(undefined),
  };
}

function invitationRepository(invitation?: OrgInvitation) {
  return {
    createPending: vi.fn(async (inv: OrgInvitation) => inv),
    findByTokenHash: vi.fn().mockResolvedValue(invitation ?? null),
    acceptAndAddMember: vi.fn().mockResolvedValue(true),
  };
}

describe('InviteMemberUseCase — individual accounts', () => {
  it('rejects inviting into an INDIVIDUAL organization without creating the invitation', async () => {
    const orgs = orgRepository('INDIVIDUAL');
    const invitations = invitationRepository();
    const useCase = new InviteMemberUseCase(orgs as never, invitations as never, registry as never);

    await expect(
      useCase.execute({ orgId: ORG_ID, requesterId: OWNER_ID, email: 'x@example.com' }),
    ).rejects.toBeInstanceOf(IndividualAccountRestrictedError);
    expect(invitations.createPending).not.toHaveBeenCalled();
  });

  it('keeps inviting into an ORGANIZATION', async () => {
    const orgs = orgRepository('ORGANIZATION');
    const invitations = invitationRepository();
    const useCase = new InviteMemberUseCase(orgs as never, invitations as never, registry as never);

    const result = await useCase.execute({ orgId: ORG_ID, requesterId: OWNER_ID, email: 'x@example.com' });
    expect(invitations.createPending).toHaveBeenCalledOnce();
    expect(result.token).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('AcceptInvitationUseCase — individual accounts', () => {
  const token = 'plain-token';
  const invitation = new OrgInvitation({
    id: 'inv-1',
    email: 'guest@example.com',
    organizationId: ORG_ID,
    role: OrgRole.MEMBER,
    invitedBy: OWNER_ID,
    tokenHash: createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(Date.now() + 3_600_000),
    acceptedAt: null,
    createdAt: new Date(),
  });
  const users = { findById: vi.fn().mockResolvedValue({ id: TARGET_ID, email: 'guest@example.com' }) };

  it('rejects an old invitation of an INDIVIDUAL organization before accepting it', async () => {
    const orgs = orgRepository('INDIVIDUAL');
    const invitations = invitationRepository(invitation);
    const useCase = new AcceptInvitationUseCase(orgs as never, invitations as never, users as never);

    await expect(useCase.execute({ token, userId: TARGET_ID })).rejects.toBeInstanceOf(
      IndividualAccountRestrictedError,
    );
    expect(invitations.acceptAndAddMember).not.toHaveBeenCalled();
  });

  it('propagates the in-transaction refusal from the repository', async () => {
    // Organization read as ORGANIZATION outside the transaction, INDIVIDUAL inside it.
    const orgs = orgRepository('ORGANIZATION');
    const invitations = invitationRepository(invitation);
    invitations.acceptAndAddMember.mockRejectedValue(new IndividualAccountRestrictedError());
    const useCase = new AcceptInvitationUseCase(orgs as never, invitations as never, users as never);

    await expect(useCase.execute({ token, userId: TARGET_ID })).rejects.toBeInstanceOf(
      IndividualAccountRestrictedError,
    );
  });

  it('keeps accepting invitations of an ORGANIZATION', async () => {
    const orgs = orgRepository('ORGANIZATION');
    const invitations = invitationRepository(invitation);
    const useCase = new AcceptInvitationUseCase(orgs as never, invitations as never, users as never);

    const result = await useCase.execute({ token, userId: TARGET_ID });
    expect(invitations.acceptAndAddMember).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ organizationId: ORG_ID, role: OrgRole.MEMBER });
  });
});

describe('ChangeMemberRoleUseCase — individual accounts', () => {
  it('rejects changing a role in an INDIVIDUAL organization', async () => {
    const orgs = orgRepository('INDIVIDUAL');
    const useCase = new ChangeMemberRoleUseCase(orgs as never);

    await expect(
      useCase.execute({ orgId: ORG_ID, targetUserId: TARGET_ID, newRole: OrgRole.ADMIN, requesterId: OWNER_ID }),
    ).rejects.toBeInstanceOf(IndividualAccountRestrictedError);
    expect(orgs.updateMemberRole).not.toHaveBeenCalled();
  });

  it('keeps changing roles in an ORGANIZATION', async () => {
    const orgs = orgRepository('ORGANIZATION');
    const useCase = new ChangeMemberRoleUseCase(orgs as never);

    await useCase.execute({ orgId: ORG_ID, targetUserId: TARGET_ID, newRole: OrgRole.ADMIN, requesterId: OWNER_ID });
    expect(orgs.updateMemberRole).toHaveBeenCalledWith(ORG_ID, TARGET_ID, OrgRole.ADMIN);
  });
});

describe('RemoveMemberUseCase — individual accounts', () => {
  it('rejects removing a member from an INDIVIDUAL organization', async () => {
    const orgs = orgRepository('INDIVIDUAL');
    const useCase = new RemoveMemberUseCase(orgs as never);

    await expect(
      useCase.execute({ orgId: ORG_ID, targetUserId: TARGET_ID, requesterId: OWNER_ID }),
    ).rejects.toBeInstanceOf(IndividualAccountRestrictedError);
    expect(orgs.removeMember).not.toHaveBeenCalled();
  });

  it('keeps removing members from an ORGANIZATION', async () => {
    const orgs = orgRepository('ORGANIZATION');
    const useCase = new RemoveMemberUseCase(orgs as never);

    await useCase.execute({ orgId: ORG_ID, targetUserId: TARGET_ID, requesterId: OWNER_ID });
    expect(orgs.removeMember).toHaveBeenCalledWith(ORG_ID, TARGET_ID);
  });
});

describe('Individual restriction does not leak the account type to outsiders', () => {
  it('a non-member trying to invite into an INDIVIDUAL organization gets the usual membership error', async () => {
    const orgs = orgRepository('INDIVIDUAL');
    orgs.findMember.mockResolvedValue(null as never);
    const useCase = new InviteMemberUseCase(orgs as never, invitationRepository() as never, registry as never);

    await expect(
      useCase.execute({ orgId: ORG_ID, requesterId: 'stranger', email: 'x@example.com' }),
    ).rejects.not.toBeInstanceOf(IndividualAccountRestrictedError);
  });

  it('a non-recipient using an INDIVIDUAL invitation token gets the usual e-mail mismatch error', async () => {
    const orgs = orgRepository('INDIVIDUAL');
    const invitation = new OrgInvitation({
      id: 'inv-2',
      email: 'guest@example.com',
      organizationId: ORG_ID,
      role: OrgRole.MEMBER,
      invitedBy: OWNER_ID,
      tokenHash: 'h',
      expiresAt: new Date(Date.now() + 3_600_000),
      acceptedAt: null,
      createdAt: new Date(),
    });
    const users = { findById: vi.fn().mockResolvedValue({ id: 'other', email: 'other@example.com' }) };
    const useCase = new AcceptInvitationUseCase(orgs as never, invitationRepository(invitation) as never, users as never);

    await expect(useCase.execute({ token: 't', userId: 'other' })).rejects.toMatchObject({
      code: 'INVITATION_EMAIL_MISMATCH',
    });
  });
});

describe('AcceptInvitationUseCase - revoked invitations', () => {
  it('treats a revoked invitation as not found', async () => {
    const token = 'plain-token';
    const revoked = new OrgInvitation({
      id: 'inv-r', email: 'target@example.com', organizationId: ORG_ID, role: OrgRole.MEMBER, invitedBy: OWNER_ID,
      tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3_600_000),
      acceptedAt: null, revokedAt: new Date(), createdAt: new Date(),
    });
    const invitations = invitationRepository(revoked);
    const useCase = new AcceptInvitationUseCase(orgRepository('ORGANIZATION') as never, invitations as never, {} as never);
    await expect(useCase.execute({ token, userId: TARGET_ID })).rejects.toBeInstanceOf(InvitationNotFoundError);
    expect(invitations.acceptAndAddMember).not.toHaveBeenCalled();
  });
});
