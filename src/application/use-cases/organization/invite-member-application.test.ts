import { describe, expect, it, vi } from "vitest";
import type { OrgInvitation } from "../../../domain/entities/org-invitation.entity.js";
import {
	Organization,
	OrganizationMember,
} from "../../../domain/entities/organization.entity.js";
import { OrgRole } from "../../../domain/entities/role.entity.js";
import {
	NotOrganizationMemberError,
	UnknownApplicationError,
} from "../../../domain/errors/domain-errors.js";
import { InviteMemberUseCase } from "./invite-member.use-case.js";

const ORG_ID = "org-1";
const OWNER_ID = "owner-1";

function setup(isKnown: boolean, requesterIsMember = true) {
	const orgs = {
		findById: vi.fn().mockResolvedValue(
			new Organization({
				id: ORG_ID,
				name: "Org",
				slug: "org",
				description: null,
				logoUrl: null,
				isActive: true,
				createdAt: new Date(),
				updatedAt: new Date(),
				type: "ORGANIZATION",
				plan: "STARTER",
				ownerUserId: null,
				teamSize: null,
			}),
		),
		findMember: vi
			.fn()
			.mockResolvedValue(
				requesterIsMember
					? new OrganizationMember({
							id: "m",
							userId: OWNER_ID,
							organizationId: ORG_ID,
							role: OrgRole.OWNER,
							joinedAt: new Date(),
						})
					: null,
			),
	};
	const invitations = { createPending: vi.fn(async (i: OrgInvitation) => i) };
	const registry = { isKnown: vi.fn().mockReturnValue(isKnown) };
	const uc = new InviteMemberUseCase(
		orgs as never,
		invitations as never,
		registry as never,
	);
	return { uc, invitations, registry };
}

describe("InviteMemberUseCase - originating application", () => {
	it("stores the applicationId and never returns the token hash", async () => {
		const { uc, invitations } = setup(true);
		const result = await uc.execute({
			orgId: ORG_ID,
			requesterId: OWNER_ID,
			email: "A@x.com",
			applicationId: "app-a",
		});
		expect(invitations.createPending.mock.calls[0][0].applicationId).toBe(
			"app-a",
		);
		expect(result.applicationId).toBe("app-a");
		expect("tokenHash" in result).toBe(false);
	});

	it("stores null when no applicationId is given and skips the registry", async () => {
		const { uc, registry } = setup(false);
		const result = await uc.execute({
			orgId: ORG_ID,
			requesterId: OWNER_ID,
			email: "a@x.com",
		});
		expect(result.applicationId).toBeNull();
		expect(registry.isKnown).not.toHaveBeenCalled();
	});

	it("rejects an unknown applicationId with UnknownApplicationError and creates nothing", async () => {
		const { uc, invitations } = setup(false);
		await expect(
			uc.execute({
				orgId: ORG_ID,
				requesterId: OWNER_ID,
				email: "a@x.com",
				applicationId: "nope",
			}),
		).rejects.toBeInstanceOf(UnknownApplicationError);
		expect(invitations.createPending).not.toHaveBeenCalled();
	});

	it("authorizes first: a non-member with an unknown applicationId gets the membership error", async () => {
		const { uc, registry } = setup(false, false);
		await expect(
			uc.execute({
				orgId: ORG_ID,
				requesterId: "stranger",
				email: "a@x.com",
				applicationId: "nope",
			}),
		).rejects.toBeInstanceOf(NotOrganizationMemberError);
		expect(registry.isKnown).not.toHaveBeenCalled();
	});
});
