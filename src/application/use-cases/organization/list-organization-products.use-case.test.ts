import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	NotOrganizationMemberError,
	OrganizationNotFoundError,
} from "../../../domain/errors/domain-errors.js";
import { ListOrganizationProductsUseCase } from "./list-organization-products.use-case.js";

const orgRepo = { findById: vi.fn(), findMember: vi.fn() };
const productRepo = { listByOrganization: vi.fn() };
const uc = new ListOrganizationProductsUseCase(orgRepo as never, productRepo as never);

beforeEach(() => {
	vi.resetAllMocks();
	orgRepo.findById.mockResolvedValue({ isActive: true });
	orgRepo.findMember.mockResolvedValue({ role: "VIEWER" });
});

describe("ListOrganizationProductsUseCase", () => {
	it("404 for missing or inactive org", async () => {
		orgRepo.findById.mockResolvedValue(null);
		await expect(uc.execute("o", "u")).rejects.toBeInstanceOf(OrganizationNotFoundError);
		orgRepo.findById.mockResolvedValue({ isActive: false });
		await expect(uc.execute("o", "u")).rejects.toBeInstanceOf(OrganizationNotFoundError);
	});

	it("403 for non member", async () => {
		orgRepo.findMember.mockResolvedValue(null);
		await expect(uc.execute("o", "u")).rejects.toBeInstanceOf(NotOrganizationMemberError);
		expect(productRepo.listByOrganization).not.toHaveBeenCalled();
	});

	it("lists any member's entries with public fields only", async () => {
		const createdAt = new Date();
		productRepo.listByOrganization.mockResolvedValue([
			{ productId: "p", status: "ACTIVE", createdAt, createdBy: "secret", id: "i" },
		]);
		await expect(uc.execute("o", "u")).resolves.toEqual({
			products: [{ productId: "p", status: "ACTIVE", createdAt }],
		});
	});
});
