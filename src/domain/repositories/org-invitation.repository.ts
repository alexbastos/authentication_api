// ─── Domain Repository Contract — OrgInvitation ──────────────────────────

import type { OrgInvitation } from '../entities/org-invitation.entity.js';
import type { OrgRole } from '../entities/role.entity.js';

export interface IOrgInvitationRepository {
  /**
   * Atomically revokes the expired pending invitation(s) of the same (organization, e-mail,
   * case-insensitive) and inserts. Throws InvitationAlreadyPendingError when a live pending
   * invitation exists (including a lost race on the partial unique index).
   */
  createPending(invitation: OrgInvitation): Promise<OrgInvitation>;
  findByTokenHash(tokenHash: string): Promise<OrgInvitation | null>;
  findPendingByEmail(email: string): Promise<OrgInvitation[]>;
  /** Counts unaccepted, unexpired invitations of active organizations for the e-mail. */
  countPendingByEmail(email: string): Promise<number>;
  findByOrganizationId(organizationId: string): Promise<OrgInvitation[]>;
  acceptAndAddMember(input: {
    invitationId: string;
    organizationId: string;
    userId: string;
    role: OrgRole;
  }): Promise<boolean>;
}
