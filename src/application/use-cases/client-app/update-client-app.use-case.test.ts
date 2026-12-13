import { describe, expect, it } from "vitest";
import { ClientApp } from "../../../domain/entities/client-app.entity.js";
import { VersionConflictError } from "../../../domain/errors/domain-errors.js";
import type {
	ClientAppAudit,
	ClientAppPatch,
	IClientAppRepository,
} from "../../../domain/repositories/client-app.repository.js";
import { UpdateClientAppUseCase } from "./update-client-app.use-case.js";

const HASH = "$argon2id$v=19$hash-must-not-leak";

function makeApp(over: Partial<ConstructorParameters<typeof ClientApp>[0]> = {}) {
	return new ClientApp({
		id: "c1",
		name: "Old name",
		clientId: "app_x",
		clientSecret: HASH,
		redirectUrls: ["https://a.example.com/cb"],
		isActive: true,
		grantTypes: ["authorization_code"],
		scopes: ["openid"],
		tokenEndpointAuth: "client_secret_post",
		serviceAudience: null,
		version: 1,
		createdAt: new Date(0),
		updatedAt: new Date(0),
		...over,
	});
}

function setup(app = makeApp()) {
	const calls: Array<{ patch: ClientAppPatch; audit: ClientAppAudit }> = [];
	const repo = {
		findById: async () => app,
		updateWithVersion: async (_id: string, expected: number, patch: ClientAppPatch, audit: ClientAppAudit) => {
			if (expected !== app.version) throw new VersionConflictError();
			calls.push({ patch, audit });
			return makeApp({ ...app.toJSON(), ...patch, version: app.version + 1 });
		},
	} as unknown as IClientAppRepository;
	return { uc: new UpdateClientAppUseCase(repo), calls };
}

describe("UpdateClientAppUseCase", () => {
	it("updates and audits only changed fields", async () => {
		const { uc, calls } = setup();
		const out = await uc.execute("c1", 1, { name: "New" }, "admin-1");
		expect(out.version).toBe(2);
		expect(calls[0]?.audit.action).toBe("client_app.updated");
		expect(calls[0]?.audit.changes).toEqual({ name: { from: "Old name", to: "New" } });
	});

	it("audit_changes_never_contain_secret", async () => {
		const { uc, calls } = setup();
		await uc.execute("c1", 1, { name: "N", redirectUrls: ["https://b.example.com/cb"], scopes: ["openid", "email"] }, "admin-1");
		const stored = JSON.stringify(calls[0]?.audit);
		expect(stored).not.toContain("clientSecret");
		expect(stored).not.toContain(HASH);
		expect(Object.keys(calls[0]?.audit.changes ?? {}).sort()).toEqual(["name", "redirectUrls", "scopes"]);
	});

	it("no-op returns current without writing, but stale version still 412", async () => {
		const { uc, calls } = setup();
		const out = await uc.execute("c1", 1, { name: "Old name" }, "admin-1");
		expect(out.version).toBe(1);
		expect(calls).toHaveLength(0);
		await expect(uc.execute("c1", 7, { name: "Old name" }, "admin-1")).rejects.toBeInstanceOf(VersionConflictError);
	});

	it("rejects http, fragment, credentials and empty redirect urls for normal clients", async () => {
		const { uc } = setup();
		for (const urls of [["http://example.com/cb"], ["https://a.example.com/cb#frag"], ["https://u:p@a.example.com/cb"], []]) {
			await expect(uc.execute("c1", 1, { redirectUrls: urls }, "a")).rejects.toMatchObject({ code: "INVALID_REDIRECT_URI" });
		}
		await expect(uc.execute("c1", 1, { redirectUrls: ["http://127.0.0.1:3000/cb"] }, "a")).resolves.toBeDefined();
	});

	it("service_client_rejects_redirect_urls", async () => {
		const { uc } = setup(
			makeApp({ grantTypes: ["client_credentials"], redirectUrls: [], scopes: ["billing:read:invoices"], serviceAudience: "billing-api" }),
		);
		await expect(uc.execute("c1", 1, { redirectUrls: ["https://a.example.com/cb"] }, "a")).rejects.toMatchObject({
			code: "INVALID_SERVICE_CLIENT",
		});
		await expect(uc.execute("c1", 1, { scopes: ["openid"] }, "a")).rejects.toMatchObject({ code: "INVALID_SERVICE_CLIENT" });
		await expect(uc.execute("c1", 1, { redirectUrls: [], name: "Svc" }, "a")).resolves.toBeDefined();
	});
});
