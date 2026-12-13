import { describe, expect, it } from "vitest";
import type { ClientApp } from "../../../domain/entities/client-app.entity.js";
import { Role } from "../../../domain/entities/role.entity.js";
import type { IClientAppRepository } from "../../../domain/repositories/client-app.repository.js";
import type { IHasher } from "../../ports/hasher.port.js";
import { RegisterClientAppUseCase } from "./register-client-app.use-case.js";

class InMemoryClientAppRepository implements IClientAppRepository {
	readonly items: ClientApp[] = [];
	async create(clientApp: ClientApp) {
		this.items.push(clientApp);
		return clientApp;
	}
	async findById() {
		return null;
	}
	async findByClientId() {
		return null;
	}
	async list() {
		return this.items;
	}
	async update(clientApp: ClientApp) {
		return clientApp;
	}
	async updateWithVersion(): Promise<ClientApp> {
		throw new Error("not used");
	}
}

const hasher: IHasher = {
	hash: async (value: string) => `hashed:${value}`,
	compare: async () => true,
} as unknown as IHasher;

function setup() {
	const repo = new InMemoryClientAppRepository();
	const uc = new RegisterClientAppUseCase(
		repo,
		hasher,
		["billing-api"],
		"authentication-api",
	);
	return { repo, uc };
}

const serviceInput = {
	name: "orthovetia_backend",
	redirectUrls: [] as string[],
	grantTypes: ["client_credentials"],
	scopes: ["billing:read:vetorthoplan"],
	tokenEndpointAuth: "client_secret_basic",
	serviceAudience: "billing-api",
	requesterRole: Role.ADMIN,
};

describe("RegisterClientAppUseCase service clients", () => {
	it("registers the orthovetia_backend service client with billing-api audience and billing:read:vetorthoplan", async () => {
		const { uc, repo } = setup();
		const out = await uc.execute(serviceInput);

		expect(out.clientSecret).toMatch(/^secret_/);
		expect(out.grantTypes).toEqual(["client_credentials"]);
		expect(out.serviceAudience).toBe("billing-api");
		expect(out.scopes).toEqual(["billing:read:vetorthoplan"]);
		expect(repo.items[0].serviceAudience).toBe("billing-api");
		expect(repo.items[0].clientSecret).toBe(`hashed:${out.clientSecret}`);
	});

	it.each([
		["audience outside the allowlist", { serviceAudience: "other-api" }],
		["no audience", { serviceAudience: undefined }],
		["the default audience of the auth", { serviceAudience: "authentication-api" }],
		["tokenEndpointAuth none", { tokenEndpointAuth: "none" }],
		["non-empty redirectUrls", { redirectUrls: ["https://app.example.com/cb"] }],
		["mixing with authorization_code", { grantTypes: ["client_credentials", "authorization_code"] }],
		["scope without product", { scopes: ["billing:read"] }],
		["scope with uppercase", { scopes: ["Billing:read:vetorthoplan"] }],
		["empty scopes", { scopes: [] }],
	])("rejects %s", async (_label, override) => {
		const { uc } = setup();
		await expect(
			uc.execute({ ...serviceInput, ...override }),
		).rejects.toMatchObject({ code: "INVALID_SERVICE_CLIENT" });
	});

	it("rejects serviceAudience on a user-facing client", async () => {
		const { uc } = setup();
		await expect(
			uc.execute({
				name: "web",
				redirectUrls: ["https://app.example.com/cb"],
				serviceAudience: "billing-api",
				requesterRole: Role.ADMIN,
			}),
		).rejects.toMatchObject({ code: "INVALID_SERVICE_CLIENT" });
	});

	it("still registers a user-facing client without serviceAudience", async () => {
		const { uc } = setup();
		const out = await uc.execute({
			name: "web",
			redirectUrls: ["https://app.example.com/cb"],
			requesterRole: Role.ADMIN,
		});
		expect(out.serviceAudience).toBeNull();
	});
});
