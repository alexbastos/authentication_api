import { describe, expect, it } from "vitest";
import { jwtKeySourceFromEnv, normalizePem } from "./jwt-key-source.js";

describe("normalizePem", () => {
	it("converts literal \\n sequences into newlines", () => {
		const result = normalizePem(
			"-----BEGIN PUBLIC KEY-----\\nABC\\n-----END PUBLIC KEY-----",
		);

		expect(result).toBe(
			"-----BEGIN PUBLIC KEY-----\nABC\n-----END PUBLIC KEY-----\n",
		);
		expect(result.trimEnd().split("\n")).toHaveLength(3);
	});

	it("converts literal \\n sequences even with surrounding whitespace", () => {
		const escaped =
			"-----BEGIN PUBLIC KEY-----\\nABC\\n-----END PUBLIC KEY-----";

		for (const raw of [`${escaped}\n`, `  \n${escaped}\r\n`]) {
			expect(normalizePem(raw)).toBe(
				"-----BEGIN PUBLIC KEY-----\nABC\n-----END PUBLIC KEY-----\n",
			);
		}
	});

	it("keeps real newlines untouched", () => {
		const pem = "-----BEGIN PUBLIC KEY-----\nABC\n-----END PUBLIC KEY-----\n";

		expect(normalizePem(pem)).toBe(pem);
	});
});

describe("jwtKeySourceFromEnv", () => {
	it("prefers PEM values when both are set", () => {
		const source = jwtKeySourceFromEnv({
			JWT_PRIVATE_KEY: "private-pem",
			JWT_PUBLIC_KEY: "public-pem",
			JWT_PRIVATE_KEY_PATH: "./keys/private.pem",
			JWT_PUBLIC_KEY_PATH: "./keys/public.pem",
		});

		expect(source).toEqual({
			privateKey: { pem: "private-pem" },
			publicKey: { pem: "public-pem" },
		});
	});

	it("falls back to paths when PEMs are absent", () => {
		const source = jwtKeySourceFromEnv({
			JWT_PRIVATE_KEY: undefined,
			JWT_PUBLIC_KEY: undefined,
			JWT_PRIVATE_KEY_PATH: "./keys/private.pem",
			JWT_PUBLIC_KEY_PATH: "./keys/public.pem",
		});

		expect(source).toEqual({
			privateKey: { path: "./keys/private.pem" },
			publicKey: { path: "./keys/public.pem" },
		});
	});
});
