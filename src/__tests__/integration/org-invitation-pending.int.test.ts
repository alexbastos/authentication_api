import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OrgInvitation } from "../../domain/entities/org-invitation.entity";
import { OrgRole } from "../../domain/entities/role.entity";
import { InvitationAlreadyPendingError } from "../../domain/errors/domain-errors";
import {
	PrismaOrgInvitationRepository,
	isPendingIndexViolation,
} from "../../infrastructure/database/repositories/prisma-org-invitation.repository";
import { resetDb, testPrisma } from "./helpers/db";

const DAY = 86_400_000;

describe.skipIf(!process.env.DATABASE_URL_TEST)(
	"PrismaOrgInvitationRepository.createPending",
	() => {
		let p: PrismaClient;
		let repo: PrismaOrgInvitationRepository;
		let inviterId: string;
		let orgId: string;
		let otherOrgId: string;
		let seq = 0;

		const build = (
			email: string,
			over: { organizationId?: string; applicationId?: string | null } = {},
		) => {
			seq += 1;
			return new OrgInvitation({
				id: crypto.randomUUID(),
				email,
				organizationId: over.organizationId ?? orgId,
				role: OrgRole.MEMBER,
				invitedBy: inviterId,
				tokenHash: `hash-${seq}-${Math.random()}`,
				expiresAt: new Date(Date.now() + 7 * DAY),
				acceptedAt: null,
				applicationId: over.applicationId ?? null,
				createdAt: new Date(),
			});
		};

		beforeAll(() => {
			p = testPrisma();
			repo = new PrismaOrgInvitationRepository(p);
		});

		beforeEach(async () => {
			await resetDb(p);
			inviterId = (
				await p.user.create({
					data: {
						name: "Inviter",
						email: "inviter@example.com",
						emailVerified: true,
					},
				})
			).id;
			orgId = (
				await p.organization.create({
					data: { name: "Org", slug: "org", isActive: true },
				})
			).id;
			otherOrgId = (
				await p.organization.create({
					data: { name: "Other", slug: "other", isActive: true },
				})
			).id;
		});

		afterAll(async () => {
			await p.$disconnect();
		});

		it("stores and returns the applicationId", async () => {
			const created = await repo.createPending(
				build("ana@example.com", { applicationId: "app-a" }),
			);
			expect(created.applicationId).toBe("app-a");
			const row = await p.orgInvitation.findUniqueOrThrow({
				where: { id: created.id },
			});
			expect(row.applicationId).toBe("app-a");
		});

		it("rejects a second live pending invitation, ignoring e-mail case", async () => {
			await repo.createPending(build("ana@example.com"));
			await expect(
				repo.createPending(build("ANA@example.com")),
			).rejects.toBeInstanceOf(InvitationAlreadyPendingError);
			expect(await p.orgInvitation.count()).toBe(1);
		});

		it("allows the same e-mail in another organization", async () => {
			await repo.createPending(build("ana@example.com"));
			await repo.createPending(
				build("ana@example.com", { organizationId: otherOrgId }),
			);
			expect(await p.orgInvitation.count()).toBe(2);
		});

		it("revokes an expired pending invitation on re-invite; the old token is then invalid", async () => {
			const first = await repo.createPending(build("ana@example.com"));
			await p.$executeRaw`UPDATE org_invitations SET expires_at = now() - interval '1 hour' WHERE id = ${first.id}`;

			const second = await repo.createPending(build("Ana@example.com"));
			expect(second.id).not.toBe(first.id);

			const old = await p.orgInvitation.findUniqueOrThrow({
				where: { id: first.id },
			});
			expect(old.revokedAt).not.toBeNull();

			// A revoked invitation can never be accepted, even if its expiry were extended.
			await p.$executeRaw`UPDATE org_invitations SET expires_at = now() + interval '1 day' WHERE id = ${first.id}`;
			const user = await p.user.create({
				data: { name: "Ana", email: "ana@example.com", emailVerified: true },
			});
			expect(
				await repo.acceptAndAddMember({
					invitationId: first.id,
					organizationId: orgId,
					userId: user.id,
					role: OrgRole.MEMBER,
				}),
			).toBe(false);
		});

		it("allows a new invitation after the previous one was accepted", async () => {
			const first = await repo.createPending(build("ana@example.com"));
			await p.orgInvitation.update({
				where: { id: first.id },
				data: { acceptedAt: new Date() },
			});
			await repo.createPending(build("ana@example.com"));
			expect(await p.orgInvitation.count()).toBe(2);
		});

		it("two parallel invitations for the same e-mail: one succeeds, one is already pending", async () => {
			const results = await Promise.allSettled([
				repo.createPending(build("ana@example.com")),
				repo.createPending(build("ana@example.com")),
			]);
			expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
			const rejected = results.filter(
				(r): r is PromiseRejectedResult => r.status === "rejected",
			);
			expect(rejected).toHaveLength(1);
			expect(rejected[0].reason).toBeInstanceOf(InvitationAlreadyPendingError);
			expect(await p.orgInvitation.count()).toBe(1);
		});

		it("does not map a token hash collision to already-pending", async () => {
			const a = build("ana@example.com");
			await repo.createPending(a);
			const dup = new OrgInvitation({
				...build("bob@example.com").toJSON(),
				tokenHash: a.tokenHash,
			});
			await expect(repo.createPending(dup)).rejects.not.toBeInstanceOf(
				InvitationAlreadyPendingError,
			);
		});

		it("countPendingByEmail and findPendingByEmail ignore revoked invitations", async () => {
			const inv = await repo.createPending(build("ana@example.com"));
			expect(await repo.countPendingByEmail("ana@example.com")).toBe(1);
			await p.orgInvitation.update({
				where: { id: inv.id },
				data: { revokedAt: new Date() },
			});
			expect(await repo.countPendingByEmail("ana@example.com")).toBe(0);
			expect(await repo.findPendingByEmail("ana@example.com")).toHaveLength(0);
		});

		const capture = async (
			data: Parameters<PrismaClient["orgInvitation"]["create"]>[0]["data"],
		) => {
			try {
				await p.orgInvitation.create({ data });
			} catch (e) {
				return e;
			}
			throw new Error("expected a unique violation");
		};
		const raw = (email: string, tokenHash: string) => ({
			email,
			organizationId: orgId,
			role: "MEMBER" as const,
			invitedBy: inviterId,
			tokenHash,
			expiresAt: new Date(Date.now() + DAY),
		});

		it("discriminator matches the real Prisma error for the pending index but not for token_hash", async () => {
			await p.orgInvitation.create({ data: raw("ana@example.com", "h1") });
			const pending = await capture(raw("ANA@example.com", "h2"));
			expect((pending as { code?: string }).code).toBe("P2002");
			expect(isPendingIndexViolation(pending)).toBe(true);
			const token = await capture({ ...raw("bob@example.com", "h1") });
			expect((token as { code?: string }).code).toBe("P2002");
			expect(isPendingIndexViolation(token)).toBe(false);
		});

		it("maps a lost race (blind pre-check) to InvitationAlreadyPendingError", async () => {
			await p.orgInvitation.create({ data: raw("ana@example.com", "h1") });
			const blind = new Proxy(p, {
				get(target, prop, receiver) {
					if (prop !== "$transaction")
						return Reflect.get(target, prop, receiver);
					return (fn: (tx: unknown) => unknown, opts?: unknown) =>
						target.$transaction(
							(tx) =>
								fn(
									new Proxy(tx, {
										get(t, k, r) {
											if (k === "$queryRaw") return async () => [];
											if (k === "$executeRaw") return async () => 0;
											return Reflect.get(t, k, r);
										},
									}),
								) as Promise<unknown>,
							opts as never,
						);
				},
			});
			const racing = new PrismaOrgInvitationRepository(blind as PrismaClient);
			await expect(
				racing.createPending(build("ana@example.com")),
			).rejects.toBeInstanceOf(InvitationAlreadyPendingError);
		});
	},
);
