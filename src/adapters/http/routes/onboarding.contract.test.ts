import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../../../app.js";
import {
	EmailNotVerifiedError,
	OnboardingAlreadyCompletedError,
	OnboardingPausedError,
} from "../../../domain/errors/domain-errors.js";
import { OnboardingController } from "../controllers/onboarding.controller.js";

const URL = "/authentication_api/api/v1/onboarding";
const execute = vi.fn();
let app: FastifyInstance;

const individual = {
	accountType: "INDIVIDUAL",
	name: "Joao Silva",
	acceptedTerms: true,
	marketingOptIn: false,
};
const organization = {
	accountType: "ORGANIZATION",
	organizationName: "Clinica Ortho",
	acceptedTerms: true,
	marketingOptIn: true,
};

const useCaseResult = {
	organization: {
		id: "org-1",
		name: "Joao Silva",
		type: "INDIVIDUAL",
		plan: "STARTER",
		slug: "must-not-leak",
	},
	onboarding: { status: "completed", completedAt: "2026-12-12T10:00:00.000Z" },
	extra: "must-not-leak",
};

function post(body: unknown, authenticated = true) {
	return app.inject({
		method: "POST",
		url: URL,
		headers: authenticated ? { authorization: "Bearer valid" } : {},
		payload: body as never,
	});
}

beforeAll(async () => {
	const unusedController = new Proxy({}, { get: () => vi.fn() });
	const authMiddleware = vi.fn(async (request, reply) => {
		if (request.headers.authorization !== "Bearer valid") {
			return reply
				.status(401)
				.send({ statusCode: 401, error: "Unauthorized", code: "MISSING_TOKEN", message: "x" });
		}
		request.user = { sub: "user-from-token" };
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
			authController: unusedController,
			userController: unusedController,
			clientAppController: unusedController,
			sessionController: unusedController,
			organizationController: unusedController,
			rbacController: unusedController,
			webhookController: unusedController,
			oauthController: unusedController,
			mfaController: unusedController,
			onboardingController: new OnboardingController({ execute } as never),
			authMiddleware,
			mfaRequiredMiddleware: vi.fn(),
			orgRepository: unusedController,
		} as never,
	);
	await app.ready();
});

afterAll(async () => {
	await app.close();
});

beforeEach(() => {
	execute.mockReset();
	execute.mockResolvedValue(useCaseResult);
});

describe("POST /onboarding contract", () => {
	it("returns 503 ONBOARDING_PAUSED when the switch is off, after authentication", async () => {
		execute.mockRejectedValue(new OnboardingPausedError());
		const res = await post(individual);
		expect(res.statusCode).toBe(503);
		expect(res.json().code).toBe("ONBOARDING_PAUSED");
		expect((await post(individual, false)).statusCode).toBe(401);
	});

	it("rejects unauthenticated requests with 401", async () => {
		const res = await post(individual, false);
		expect(res.statusCode).toBe(401);
		expect(execute).not.toHaveBeenCalled();
	});

	it.each([
		["INDIVIDUAL without name", { ...individual, name: undefined }],
		["acceptedTerms false", { ...individual, acceptedTerms: false }],
		["marketingOptIn missing", { ...individual, marketingOptIn: undefined }],
		["empty name", { ...individual, name: "" }],
		["name of 101 chars", { ...individual, name: "a".repeat(101) }],
		["name of 1 char", { ...individual, name: "a" }],
		["ORGANIZATION with occupation", { ...organization, occupation: "student" }],
		["INDIVIDUAL with teamSize", { ...individual, teamSize: "solo" }],
		["invalid teamSize", { ...organization, teamSize: "huge" }],
		["invalid occupation", { ...individual, occupation: "astronaut" }],
		["invalid memberJobTitle", { ...organization, memberJobTitle: "ceo" }],
		["locale too long", { ...individual, locale: "pt-BR-extra-long" }],
		["empty locale", { ...individual, locale: "" }],
		["referralSource over 200", { ...individual, referralSource: "a".repeat(201) }],
		["empty organizationName", { ...organization, organizationName: "" }],
		["userId in body (IDOR)", { ...individual, userId: "someone-else" }],
		["unknown accountType", { ...individual, accountType: "OTHER" }],
		["whitespace-only name", { ...individual, name: "   " }],
		["name with trailing space ('  a ')", { ...individual, name: "  a " }],
		["name with leading space", { ...individual, name: " Ana" }],
		["whitespace-only organizationName", { ...organization, organizationName: "     " }],
		["organizationName padded", { ...organization, organizationName: " Clinica " }],
		["whitespace-only referralSource", { ...individual, referralSource: "   " }],
		["acceptedTerms as string 'true'", { ...individual, acceptedTerms: "true" }],
		["acceptedTerms as 1", { ...individual, acceptedTerms: 1 }],
		["acceptedTerms as [true]", { ...individual, acceptedTerms: [true] }],
		["marketingOptIn as string 'false'", { ...individual, marketingOptIn: "false" }],
		["marketingOptIn as 0", { ...individual, marketingOptIn: 0 }],
		["marketingOptIn as null", { ...individual, marketingOptIn: null }],
	])("returns 400 for %s and does not call the use case", async (_label, body) => {
		const res = await post(body);
		expect(res.statusCode).toBe(400);
		expect(execute).not.toHaveBeenCalled();
	});

	it("returns 201 with the documented shape and takes userId from the token", async () => {
		const res = await post({ ...individual, locale: "pt-BR", occupation: "student" });
		expect(res.statusCode).toBe(201);
		expect(res.json()).toEqual({
			organization: { id: "org-1", name: "Joao Silva", type: "INDIVIDUAL", plan: "STARTER" },
			onboarding: { status: "completed", completedAt: "2026-12-12T10:00:00.000Z" },
		});
		expect(execute).toHaveBeenCalledWith(
			expect.objectContaining({
				userId: "user-from-token",
				accountType: "INDIVIDUAL",
				name: "Joao Silva",
				locale: "pt-BR",
				occupation: "student",
				ipAddress: expect.any(String),
				userAgent: "lightMyRequest",
			}),
		);
	});

	it("accepts names with inner spaces and a referralSource with inner spaces", async () => {
		const res = await post({ ...individual, name: "Ana  Maria", referralSource: "a friend" });
		expect(res.statusCode).toBe(201);
	});

	it("accepts a valid ORGANIZATION body", async () => {
		const res = await post({ ...organization, memberJobTitle: "owner", teamSize: "small" });
		expect(res.statusCode).toBe(201);
		expect(execute).toHaveBeenCalledWith(
			expect.objectContaining({ accountType: "ORGANIZATION", organizationName: "Clinica Ortho", teamSize: "small" }),
		);
	});

	it("maps OnboardingAlreadyCompletedError to 409", async () => {
		execute.mockRejectedValue(new OnboardingAlreadyCompletedError());
		const res = await post(individual);
		expect(res.statusCode).toBe(409);
		expect(res.json().code).toBe("ONBOARDING_ALREADY_COMPLETED");
	});

	it("maps EmailNotVerifiedError to 403", async () => {
		execute.mockRejectedValue(new EmailNotVerifiedError());
		const res = await post(individual);
		expect(res.statusCode).toBe(403);
	});
});
