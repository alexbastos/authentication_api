import { describe, expect, it } from "vitest";
import { Organization, type OrganizationProps } from "./organization.entity.js";

function build(overrides: Partial<OrganizationProps> = {}): Organization {
	return new Organization({
		id: "org-1",
		name: "Clinica",
		slug: "clinica",
		description: null,
		logoUrl: null,
		isActive: true,
		createdAt: new Date("2026-01-01"),
		updatedAt: new Date("2026-01-01"),
		type: "ORGANIZATION",
		plan: "STARTER",
		ownerUserId: null,
		teamSize: null,
		...overrides,
	});
}

describe("Organization type and plan", () => {
	it("isIndividual is true only for INDIVIDUAL", () => {
		expect(build({ type: "INDIVIDUAL" }).isIndividual).toBe(true);
		expect(build({ type: "ORGANIZATION" }).isIndividual).toBe(false);
	});

	it("toJSON exposes type and plan but not internal fields", () => {
		const json = build({ type: "INDIVIDUAL", plan: "PRO", ownerUserId: "u1", teamSize: "solo" }).toJSON();
		expect(json).toMatchObject({ type: "INDIVIDUAL", plan: "PRO" });
		expect(json).not.toHaveProperty("ownerUserId");
		expect(json).not.toHaveProperty("teamSize");
	});
});
