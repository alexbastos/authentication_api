import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../../app.js";
import { ListUserOrganizationsUseCase } from "../../../application/use-cases/organization/list-user-organizations.use-case.js";
import { OrganizationController } from "../controllers/organization.controller.js";
import { UserController } from "../controllers/user.controller.js";

const baseUser = {
	id: "user-1",
	name: "Ana",
	email: "ana@example.com",
	role: "USER",
	status: "ACTIVE",
	emailVerified: true,
	socialProviders: [],
	profile: {
		avatarUrl: null, phone: null, birthDate: null, bio: null, locale: null, timezone: null,
		address: { street: null, city: null, state: null, zipCode: null, country: null },
	},
	createdAt: new Date("2026-01-01T00:00:00.000Z"),
	updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};
const getUser = vi.fn();
const getOnboarding = vi.fn();
const listByUserId = vi.fn();
let app: FastifyInstance;

beforeAll(async () => {
	const unused = new Proxy({}, { get: () => vi.fn() });
	const none = { execute: vi.fn() } as never;
	const authMiddleware = vi.fn(async (request) => {
		request.user = { sub: "user-1", role: "USER" };
	});
	app = await buildApp(
		{
			LOG_LEVEL: "fatal",
			NODE_ENV: "test",
			CORS_ORIGIN: "*",
			RATE_LIMIT_MAX: 100,
			RATE_LIMIT_WINDOW_MS: 60_000,
			AVATAR_MAX_SIZE_MB: 5,
		} as never,
		{
			redis: { getClient: () => ({ ping: async () => { throw new Error("off"); } }) },
			authController: unused,
			userController: new UserController(
				{ execute: getUser } as never, none, none, none, none, none, 5,
				{ execute: getOnboarding } as never,
			),
			clientAppController: unused,
			sessionController: unused,
			organizationController: new OrganizationController(
				none,
				new ListUserOrganizationsUseCase({ listByUserId } as never),
				none, none, none, none, none, none, none,
			),
			rbacController: unused,
			webhookController: unused,
			oauthController: unused,
			mfaController: unused,
			onboardingController: unused,
			authMiddleware,
			mfaRequiredMiddleware: vi.fn(),
			orgRepository: unused,
		} as never,
	);
	await app.ready();
});

afterAll(async () => {
	await app.close();
});

describe("GET /users/me onboarding", () => {
	it("serializes pending onboarding with the invitation count", async () => {
		getUser.mockResolvedValue({ ...baseUser });
		getOnboarding.mockResolvedValue({ status: "pending", completedAt: null, available: false, pendingInvitations: 2 });
		const res = await app.inject({ method: "GET", url: "/authentication_api/api/v1/users/me" });
		expect(res.statusCode).toBe(200);
		expect(res.json().onboarding).toEqual({ status: "pending", completedAt: null, available: false, pendingInvitations: 2 });
		expect(getOnboarding).toHaveBeenCalledWith("user-1");
	});

	it("serializes completed onboarding without pendingInvitations", async () => {
		getUser.mockResolvedValue({ ...baseUser });
		getOnboarding.mockResolvedValue({ status: "completed", completedAt: "2026-12-12T10:00:00.000Z", available: true });
		const res = await app.inject({ method: "GET", url: "/authentication_api/api/v1/users/me" });
		expect(res.json().onboarding).toEqual({ status: "completed", completedAt: "2026-12-12T10:00:00.000Z", available: true });
	});
});

describe("GET /organizations type/plan", () => {
	it("exposes type and plan but not ownerUserId/teamSize", async () => {
		const now = new Date("2026-12-12T10:00:00.000Z");
		listByUserId.mockResolvedValue([
			{
				id: "org-1", name: "Ana", slug: "ana", description: null, logoUrl: null, isActive: true,
				type: "INDIVIDUAL", plan: "STARTER", ownerUserId: "user-1", teamSize: "solo",
				memberRole: "OWNER", createdAt: now, updatedAt: now,
			},
		]);
		const res = await app.inject({ method: "GET", url: "/authentication_api/api/v1/organizations" });
		expect(res.statusCode).toBe(200);
		const [item] = res.json();
		expect(item).toMatchObject({ type: "INDIVIDUAL", plan: "STARTER" });
		expect(item).not.toHaveProperty("ownerUserId");
		expect(item).not.toHaveProperty("teamSize");
	});
});
