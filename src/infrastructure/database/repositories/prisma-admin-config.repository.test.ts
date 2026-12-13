import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { ConfigAlreadyExistsError, InvalidApplicationConfigError } from "../../../domain/errors/domain-errors.js";
import { PrismaAdminConfigRepository } from "./prisma-admin-config.repository.js";

function p2002(target: unknown) {
	return new Prisma.PrismaClientKnownRequestError("unique", {
		code: "P2002",
		clientVersion: "test",
		meta: { target },
	});
}

function repoThrowing(err: unknown) {
	const prisma = { $transaction: async () => { throw err; } } as unknown as PrismaClient;
	return new PrismaAdminConfigRepository(prisma);
}

const audit = { actorId: "a", action: "x", changes: {} };
const cfg = { applicationId: "app", appUrl: "https://a.example.com", productName: "P", fromAddress: "a@b.c", products: [] };

describe("PrismaAdminConfigRepository P2002 mapping", () => {
	it("create: client_app_id conflict -> INVALID_APPLICATION_CONFIG", async () => {
		await expect(repoThrowing(p2002(["client_app_id"])).createApplication(cfg, audit)).rejects.toBeInstanceOf(InvalidApplicationConfigError);
	});
	it("create: primary key conflict -> ALREADY_EXISTS", async () => {
		await expect(repoThrowing(p2002(["application_id"])).createApplication(cfg, audit)).rejects.toBeInstanceOf(ConfigAlreadyExistsError);
	});
	it("update: client_app_id conflict -> INVALID_APPLICATION_CONFIG", async () => {
		await expect(repoThrowing(p2002(["client_app_id"])).updateApplication("app", 1, { clientAppId: "c" }, audit)).rejects.toBeInstanceOf(InvalidApplicationConfigError);
	});
	it("update: unrelated errors propagate", async () => {
		const boom = new Error("boom");
		await expect(repoThrowing(boom).updateApplication("app", 1, {}, audit)).rejects.toBe(boom);
	});
});
