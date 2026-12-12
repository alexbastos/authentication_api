import { beforeEach, describe, expect, it, vi } from "vitest";
import { Role } from "../../../domain/entities/role.entity.js";
import {
	NotOrganizationMemberError,
	ProductNotEnabledError,
	UnknownProductError,
} from "../../../domain/errors/domain-errors.js";
import { IssueOrganizationTokenUseCase } from "./issue-organization-token.use-case.js";

const products: Record<string, { id: string; audience: string }> = {
	a: { id: "a", audience: "aud-a" },
	b: { id: "b", audience: "aud-b" },
};

function build(enforcement: "observe" | "enforce" = "observe") {
	const orgRepo = {
		findById: vi.fn().mockResolvedValue({ id: "org-1", isActive: true }),
		findMember: vi.fn().mockResolvedValue({ userId: "u1" }),
	};
	const refreshRepo = { create: vi.fn() };
	const sessionRepo = { create: vi.fn(), revokeByFamily: vi.fn() };
	const tokenManager = {
		generateRefreshToken: vi.fn(() => "rt"),
		generateAccessToken: vi.fn().mockResolvedValue("at"),
	};
	const registry = {
		resolve: vi.fn((id: string) => products[id] ?? null),
		defaultProduct: vi.fn(() => products.a),
	};
	const entries = { find: vi.fn() };
	const onWouldBlock = vi.fn();
	const useCase = new IssueOrganizationTokenUseCase(
		orgRepo as never,
		refreshRepo as never,
		sessionRepo as never,
		tokenManager as never,
		{ lookup: vi.fn().mockReturnValue(null) } as never,
		{ digest: (v: string) => `d:${v}` } as never,
		registry as never,
		entries as never,
		enforcement,
		onWouldBlock,
		7,
		900,
	);
	return {
		useCase,
		orgRepo,
		refreshRepo,
		sessionRepo,
		tokenManager,
		entries,
		onWouldBlock,
	};
}

const input = (over: Record<string, unknown> = {}) => ({
	userId: "u1",
	email: "u1@example.com",
	role: Role.USER,
	organizationId: "org-1",
	...over,
});
const active = { isActive: true };

describe("IssueOrganizationTokenUseCase product scoping", () => {
	let ctx: ReturnType<typeof build>;
	beforeEach(() => {
		ctx = build();
	});

	it("binds token and refresh token to the explicit product with its audience", async () => {
		ctx.entries.find.mockResolvedValue(active);
		await ctx.useCase.execute(input({ productId: "b" }));
		expect(ctx.entries.find).toHaveBeenCalledWith("org-1", "b");
		expect(ctx.tokenManager.generateAccessToken).toHaveBeenCalledWith(
			expect.objectContaining({
				aud: "aud-b",
				productId: "b",
				organizationId: "org-1",
			}),
		);
		expect(ctx.refreshRepo.create).toHaveBeenCalledWith(
			expect.objectContaining({ audience: "aud-b", productId: "b" }),
		);
	});

	it("rejects an unknown product with UnknownProductError", async () => {
		await expect(
			ctx.useCase.execute(input({ productId: "zzz" })),
		).rejects.toBeInstanceOf(UnknownProductError);
		expect(ctx.sessionRepo.create).not.toHaveBeenCalled();
	});

	it.each([
		["missing", null],
		["suspended", { isActive: false }],
	])("rejects an explicit product whose entry is %s", async (_n, entry) => {
		ctx.entries.find.mockResolvedValue(entry);
		await expect(
			ctx.useCase.execute(input({ productId: "b" })),
		).rejects.toBeInstanceOf(ProductNotEnabledError);
		expect(ctx.sessionRepo.create).not.toHaveBeenCalled();
		expect(ctx.tokenManager.generateAccessToken).not.toHaveBeenCalled();
	});

	it("checks membership before resolving the product or looking up the entry", async () => {
		ctx.orgRepo.findMember.mockResolvedValue(null);
		await expect(
			ctx.useCase.execute(input({ productId: "zzz" })),
		).rejects.toBeInstanceOf(NotOrganizationMemberError);
		expect(ctx.entries.find).not.toHaveBeenCalled();
	});

	it("observe: legacy call without entry issues an unbound token and reports would-block", async () => {
		ctx.entries.find.mockResolvedValue(null);
		await ctx.useCase.execute(input());
		const claims = ctx.tokenManager.generateAccessToken.mock.calls[0][0];
		expect(claims.aud).toBe("aud-a");
		expect(claims.productId).toBeUndefined();
		expect(ctx.refreshRepo.create.mock.calls[0][0].productId).toBeNull();
		expect(ctx.onWouldBlock).toHaveBeenCalledWith({
			event: "product_entry_would_block",
			organizationId: "org-1",
			productId: "a",
		});
	});

	it("observe: legacy call with an entry stays unbound and does not report", async () => {
		ctx.entries.find.mockResolvedValue(active);
		await ctx.useCase.execute(input());
		expect(
			ctx.tokenManager.generateAccessToken.mock.calls[0][0].productId,
		).toBeUndefined();
		expect(ctx.refreshRepo.create.mock.calls[0][0].productId).toBeNull();
		expect(ctx.onWouldBlock).not.toHaveBeenCalled();
	});

	it("enforce: legacy call without entry is refused", async () => {
		const e = build("enforce");
		e.entries.find.mockResolvedValue(null);
		await expect(e.useCase.execute(input())).rejects.toBeInstanceOf(
			ProductNotEnabledError,
		);
		expect(e.onWouldBlock).not.toHaveBeenCalled();
	});

	it("enforce: legacy call with an entry binds to the default product", async () => {
		const e = build("enforce");
		e.entries.find.mockResolvedValue(active);
		await e.useCase.execute(input());
		expect(e.tokenManager.generateAccessToken).toHaveBeenCalledWith(
			expect.objectContaining({ aud: "aud-a", productId: "a" }),
		);
		expect(e.refreshRepo.create.mock.calls[0][0].productId).toBe("a");
	});
});

describe("IssueOrganizationTokenUseCase org_role", () => {
	it.each(["OWNER", "ADMIN", "MEMBER", "VIEWER"])(
		"emits orgRole %s from the membership",
		async (role) => {
			const ctx = build();
			ctx.entries.find.mockResolvedValue({ isActive: true });
			ctx.orgRepo.findMember.mockResolvedValue({ userId: "u1", role });
			await ctx.useCase.execute(input({ productId: "b" }));
			expect(ctx.tokenManager.generateAccessToken).toHaveBeenCalledWith(
				expect.objectContaining({ orgRole: role }),
			);
		},
	);
});
