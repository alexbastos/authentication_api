// ─── Use Case: Invite Member ──────────────────────────────────────────────

import { v4 as uuidv4 } from 'uuid';
import { randomBytes, createHash } from 'node:crypto';
import type { IOrganizationRepository } from '../../../domain/repositories/organization.repository.js';
import type { IApplicationRegistry } from '../../ports/application-registry.port.js';
import type { IOrgInvitationRepository } from '../../../domain/repositories/org-invitation.repository.js';
import { OrgInvitation, type OrgInvitationProps } from '../../../domain/entities/org-invitation.entity.js';
import { OrgRole } from '../../../domain/entities/role.entity.js';
import {
  OrganizationNotFoundError,
  NotOrganizationMemberError,
  InsufficientOrgRoleError,
  CannotAssignOwnerError,
  IndividualAccountRestrictedError,
  UnknownApplicationError,
} from '../../../domain/errors/domain-errors.js';

export interface InviteMemberInput {
  orgId: string;
  requesterId: string;
  email: string;
  role?: OrgRole;
  applicationId?: string;
}

export class InviteMemberUseCase {
  constructor(
    private readonly orgRepository: IOrganizationRepository,
    private readonly invitationRepository: IOrgInvitationRepository,
    private readonly applicationRegistry: IApplicationRegistry,
  ) {}

  async execute(input: InviteMemberInput) {
    if (input.role === OrgRole.OWNER) throw new CannotAssignOwnerError();
    const org = await this.orgRepository.findById(input.orgId);
    if (!org) {
      throw new OrganizationNotFoundError(input.orgId);
    }

    // Verify requester is OWNER or ADMIN
    const member = await this.orgRepository.findMember(input.orgId, input.requesterId);
    if (!member) {
      throw new NotOrganizationMemberError();
    }
    if (member.role !== OrgRole.OWNER && member.role !== OrgRole.ADMIN) {
      throw new InsufficientOrgRoleError('ADMIN');
    }
    // Checked after authorization so outsiders cannot probe the account type.
    if (org.isIndividual) throw new IndividualAccountRestrictedError();

    if (input.applicationId !== undefined && !this.applicationRegistry.isKnown(input.applicationId)) {
      throw new UnknownApplicationError();
    }

    // Generate token
    const plainToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(plainToken).digest('hex');

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7); // 7-day expiry

    const invitation = new OrgInvitation({
      id: uuidv4(),
      email: input.email.toLowerCase().trim(),
      organizationId: input.orgId,
      role: input.role ?? OrgRole.MEMBER,
      invitedBy: input.requesterId,
      tokenHash,
      expiresAt,
      acceptedAt: null,
      applicationId: input.applicationId ?? null,
      createdAt: new Date(),
    });

    const created = await this.invitationRepository.createPending(invitation);

    // The hash is a credential-equivalent: never leave the use case.
    const safe: Partial<OrgInvitationProps> = created.toJSON();
    delete safe.tokenHash;
    return {
      ...safe,
      token: plainToken, // Return plain token for email delivery
    };
  }
}
