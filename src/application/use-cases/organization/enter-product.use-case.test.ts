import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	InsufficientOrgRoleError,
	NotOrganizationMemberError,
	OrganizationNotFoundError,
	ProductNotAllowedForApplicationError,
	ProductTermsNotAcceptedError,
	UnknownApplicationError,
	UnknownProductError,
} from "../../../domain/errors/domain-errors.js";
import { EnterProductUseCase } from "./enter-product.use-case.js";

const entry = {
	organizationId: "org-1",
	productId: "vetorthoplan",
	status: "ACTIVE",
	createdAt: new Date("2026-12-12T10:00:00Z"),
	createdBy: "u1",
	id: "x",
};
const orgRepo = { findById: vi.fn(), findMember: vi.fn() };
const productRepo = { enter: vi.fn() };
const apps = { resolve: vi.fn() };
const products = { resolve: vi.fn() };
const uc = new EnterProductUseCase(
	orgRepo as never,
	productRepo as never,
	apps as never,
	products as never,
);
const input = {
	orgId: "org-1",
	requesterId: "u1",
	applicationId: "vetorthoplan-web",
	productId: "vetorthoplan",
	acceptedTerms: true,
	ipAddress: "1.2.3.4",
	userAgent: "ua",
};

beforeEach(() => {
	vi.resetAllMocks();
	orgRepo.findById.mockResolvedValue({ isActive: true, isIndividual: true });
	orgRepo.findMember.mockResolvedValue({ role: "OWNER" });
	apps.resolve.mockReturnValue({ products: ["vetorthoplan"] });
	products.resolve.mockReturnValue({ id: "vetorthoplan", termsVersion: "2026-12" });
	productRepo.enter.mockResolvedValue({ entry, created: true });
});

describe("EnterProductUseCase", () => {
	it("rejects missing or inactive organization before anything else", async () => {
		orgRepo.findById.mockResolvedValue(null);
		await expect(uc.execute(input)).rejects.toBeInstanceOf(OrganizationNotFoundError);
		orgRepo.findById.mockResolvedValue({ isActive: false });
		await expect(uc.execute(input)).rejects.toBeInstanceOf(OrganizationNotFoundError);
		expect(apps.resolve).not.toHaveBeenCalled();
	});

	it("rejects non members without consulting registries", async () => {
		orgRepo.findMember.mockResolvedValue(null);
		await expect(uc.execute(input)).rejects.toBeInstanceOf(NotOrganizationMemberError);
		expect(apps.resolve).not.toHaveBeenCalled();
		expect(products.resolve).not.toHaveBeenCalled();
	});

	it.each(["MEMBER", "VIEWER"])("rejects role %s", async (role) => {
		orgRepo.findMember.mockResolvedValue({ role });
		await expect(uc.execute(input)).rejects.toBeInstanceOf(InsufficientOrgRoleError);
		expect(apps.resolve).not.toHaveBeenCalled();
	});

	it("allows ADMIN", async () => {
		orgRepo.findMember.mockResolvedValue({ role: "ADMIN" });
		await expect(uc.execute(input)).resolves.toBeDefined();
	});

	it("lets the OWNER of an INDIVIDUAL organization enter a product", async () => {
		orgRepo.findById.mockResolvedValue({ isActive: true, isIndividual: true });
		orgRepo.findMember.mockResolvedValue({ role: "OWNER" });
		const result = await uc.execute(input);
		expect(result.created).toBe(true);
		expect(productRepo.enter).toHaveBeenCalledWith(
			expect.objectContaining({ organizationId: "org-1", productId: "vetorthoplan", createdBy: "u1" }),
		);
	});

	it("rejects unknown application", async () => {
		apps.resolve.mockReturnValue(null);
		await expect(uc.execute(input)).rejects.toBeInstanceOf(UnknownApplicationError);
	});

	it("rejects unknown product", async () => {
		products.resolve.mockReturnValue(null);
		await expect(uc.execute(input)).rejects.toBeInstanceOf(UnknownProductError);
	});

	it("rejects product not enabled for the application", async () => {
		apps.resolve.mockReturnValue({ products: ["other"] });
		await expect(uc.execute(input)).rejects.toBeInstanceOf(ProductNotAllowedForApplicationError);
	});

	it("requires acceptedTerms when the product has termsVersion", async () => {
		await expect(uc.execute({ ...input, acceptedTerms: undefined })).rejects.toBeInstanceOf(
			ProductTermsNotAcceptedError,
		);
		expect(productRepo.enter).not.toHaveBeenCalled();
	});

	it("passes server termsVersion as consent version with client context", async () => {
		await uc.execute(input);
		expect(productRepo.enter).toHaveBeenCalledWith({
			organizationId: "org-1",
			productId: "vetorthoplan",
			createdBy: "u1",
			consent: { userId: "u1", version: "2026-12", ipAddress: "1.2.3.4", userAgent: "ua" },
		});
	});

	it("sends consent null when the product has no termsVersion", async () => {
		products.resolve.mockReturnValue({ id: "vetorthoplan", termsVersion: null });
		await uc.execute({ ...input, acceptedTerms: undefined });
		expect(productRepo.enter).toHaveBeenCalledWith(expect.objectContaining({ consent: null }));
	});

	it("returns created flag and public entry fields only", async () => {
		const result = await uc.execute(input);
		expect(result).toEqual({
			created: true,
			entry: {
				organizationId: "org-1",
				productId: "vetorthoplan",
				status: "ACTIVE",
				createdAt: entry.createdAt,
			},
		});
	});
});
