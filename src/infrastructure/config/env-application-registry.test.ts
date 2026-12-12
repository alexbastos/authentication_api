import { describe, expect, it } from "vitest";
import { EnvApplicationRegistry } from "./env-application-registry.js";

const registry = new EnvApplicationRegistry({
	applications: {
		vetorthoplan: {
			appUrl: "https://vet.example/",
			productName: "VetOrthoPlan",
			fromAddress: "no-reply@vet.example",
			products: ["vetorthoplan"],
		},
		both: { appUrl: "https://new.example", productName: "New" },
	},
	legacyAppUrls: {
		captagov: "https://capta.example",
		both: "https://old.example",
	},
	defaultAppUrl: "https://default.example",
	defaultFromAddress: "no-reply@default.example",
	defaultProductName: "Sua conta",
});

describe("EnvApplicationRegistry", () => {
	it("returns default context when applicationId is omitted", () => {
		expect(registry.resolve()).toEqual({
			id: null,
			appUrl: "https://default.example",
			productName: "Sua conta",
			fromAddress: "no-reply@default.example",
			logoUrl: null,
			products: [],
		});
	});

	it("returns configured application with its own sender and trims trailing slash", () => {
		expect(registry.resolve("vetorthoplan")).toMatchObject({
			id: "vetorthoplan",
			appUrl: "https://vet.example",
			productName: "VetOrthoPlan",
			fromAddress: "no-reply@vet.example",
			products: ["vetorthoplan"],
		});
	});

	it("falls back to default sender for legacy AUTH_APP_URLS entries", () => {
		expect(registry.resolve("captagov")).toMatchObject({
			id: "captagov",
			appUrl: "https://capta.example",
			fromAddress: "no-reply@default.example",
			productName: "Sua conta",
		});
	});

	it("prefers AUTH_APPLICATIONS over AUTH_APP_URLS for the same id", () => {
		expect(registry.resolve("both")).toMatchObject({
			appUrl: "https://new.example",
			productName: "New",
			fromAddress: "no-reply@default.example",
		});
	});

	it("returns null for unknown applicationId", () => {
		expect(registry.resolve("unknown")).toBeNull();
		expect(registry.isKnown("unknown")).toBe(false);
		expect(registry.isKnown("captagov")).toBe(true);
	});

	it("does not treat Object.prototype keys as known applications", () => {
		expect(registry.resolve("constructor")).toBeNull();
		expect(registry.resolve("__proto__")).toBeNull();
	});
});
