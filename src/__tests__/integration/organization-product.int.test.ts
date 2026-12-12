import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaOrganizationProductRepository } from "../../infrastructure/database/repositories/prisma-organization-product.repository";
import { resetDb, testPrisma } from "./helpers/db";

describe.skipIf(!process.env.DATABASE_URL_TEST)(
	"PrismaOrganizationProductRepository",
	() => {
		let p: PrismaClient;
		let repo: PrismaOrganizationProductRepository;
		let userId: string;
		let organizationId: string;

		const consent = () => ({
			userId,
			version: "2026-12",
			ipAddress: "203.0.113.7",
			userAgent: "Mozilla/5.0",
		});
		const input = (over: Record<string, unknown> = {}) => ({
			organizationId,
			productId: "vetorthoplan",
			createdBy: userId,
			consent: consent(),
			...over,
		});

		beforeAll(() => {
			p = testPrisma();
			repo = new PrismaOrganizationProductRepository(p);
		});

		beforeEach(async () => {
			await resetDb(p);
			const u = await p.user.create({
				data: { name: "Ana", email: "ana@example.com", emailVerified: true },
			});
			userId = u.id;
			const o = await p.organization.create({
				data: { name: "Clinica", slug: "clinica" },
			});
			organizationId = o.id;
		});

		afterAll(async () => {
			await p.$disconnect();
		});

		it("creates the entry and one TERMS consent scoped to the product", async () => {
			const { entry, created } = await repo.enter(input());
			expect(created).toBe(true);
			expect(entry).toMatchObject({
				organizationId,
				productId: "vetorthoplan",
				status: "ACTIVE",
				createdBy: userId,
			});
			expect(entry.isActive).toBe(true);

			const consents = await p.userConsent.findMany({ where: { userId } });
			expect(consents).toHaveLength(1);
			expect(consents[0]).toMatchObject({
				kind: "TERMS",
				version: "2026-12",
				granted: true,
				scope: "product:vetorthoplan",
				ipAddress: "203.0.113.7",
			});
		});

		it("is idempotent: second call returns the existing entry without a new consent", async () => {
			const first = await repo.enter(input());
			const second = await repo.enter(input());
			expect(second.created).toBe(false);
			expect(second.entry.id).toBe(first.entry.id);
			expect(await p.userConsent.count({ where: { userId } })).toBe(1);
			expect(await p.organizationProduct.count()).toBe(1);
		});

		it("10 parallel entries yield one row, one consent and exactly one created=true", async () => {
			const results = await Promise.all(
				Array.from({ length: 10 }, () => repo.enter(input())),
			);
			expect(results.filter((r) => r.created)).toHaveLength(1);
			expect(new Set(results.map((r) => r.entry.id)).size).toBe(1);
			expect(await p.organizationProduct.count()).toBe(1);
			expect(await p.userConsent.count({ where: { userId } })).toBe(1);
		});

		it("writes no consent when consent is null", async () => {
			const { created } = await repo.enter(input({ consent: null }));
			expect(created).toBe(true);
			expect(await p.userConsent.count()).toBe(0);
		});

		it("rolls the entry back when the consent write fails", async () => {
			const bad = { ...consent(), userId: "missing-user" };
			await expect(repo.enter(input({ consent: bad }))).rejects.toThrow();
			expect(await p.organizationProduct.count()).toBe(0);
			expect(await p.userConsent.count()).toBe(0);
		});

		it("find and listByOrganization read back entries", async () => {
			expect(await repo.find(organizationId, "vetorthoplan")).toBeNull();
			await repo.enter(input());
			await repo.enter(input({ productId: "other" }));
			expect((await repo.find(organizationId, "other"))?.productId).toBe(
				"other",
			);
			expect(
				(await repo.listByOrganization(organizationId)).map((e) => e.productId),
			).toEqual(["vetorthoplan", "other"]);
		});

		describe("org_invitations_one_pending_per_email", () => {
			const insert = (id: string, email: string, revoked = false) =>
				p.$executeRaw`INSERT INTO org_invitations (id, email, organization_id, invited_by, token_hash, expires_at, revoked_at)
        VALUES (${id}, ${email}, ${organizationId}, ${userId}, ${`hash-${id}`}, now() + interval '1 day', ${revoked ? new Date() : null})`;

			it("rejects a second pending invitation for the same organization and email (case-insensitive)", async () => {
				await insert("i1", "x@example.com");
				await expect(insert("i2", "X@Example.com")).rejects.toThrow(
					/23505[\s\S]*lower\(email::text\)/,
				);
			});

			it("does not count revoked invitations", async () => {
				await insert("i1", "x@example.com", true);
				await insert("i2", "x@example.com");
				await insert("i3", "x@example.com", true);
				expect(
					await p.orgInvitation.count({ where: { email: "x@example.com" } }),
				).toBe(3);
			});
		});
	},
);
