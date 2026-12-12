import * as jose from "jose";
import { describe, expect, it } from "vitest";
import { parseEnv } from "./env.js";

const base = { DATABASE_URL: "postgresql://user:pass@localhost:5432/db" };

async function pems() {
	const { privateKey, publicKey } = await jose.generateKeyPair("RS256", {
		extractable: true,
	});
	return {
		privatePem: await jose.exportPKCS8(privateKey),
		publicPem: await jose.exportSPKI(publicKey),
	};
}

describe("parseEnv JWT PEM variables", () => {
	it("rejects only one JWT PEM variable", async () => {
		const { privatePem } = await pems();
		const result = parseEnv({ ...base, JWT_PRIVATE_KEY: privatePem });

		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.issues).toContainEqual({
				path: "JWT_PRIVATE_KEY",
				message: "JWT_PRIVATE_KEY and JWT_PUBLIC_KEY must be set together",
			});
		}
	});

	it("rejects a private PEM that is not PKCS#8", async () => {
		const { publicPem } = await pems();
		const result = parseEnv({
			...base,
			JWT_PRIVATE_KEY:
				"-----BEGIN RSA PRIVATE KEY-----\nAAAA\n-----END RSA PRIVATE KEY-----",
			JWT_PUBLIC_KEY: publicPem,
		});

		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.issues.map((i) => i.message)).toContain(
				"JWT_PRIVATE_KEY must be a PKCS#8 PEM",
			);
			expect(JSON.stringify(result.issues)).not.toContain("AAAA");
		}
	});

	it("accepts escaped-newline PEMs", async () => {
		const { privatePem, publicPem } = await pems();
		const result = parseEnv({
			...base,
			JWT_PRIVATE_KEY: privatePem.trim().replace(/\n/g, "\\n"),
			JWT_PUBLIC_KEY: publicPem.trim().replace(/\n/g, "\\n"),
		});

		expect(result.success).toBe(true);
	});

	it("keeps defaults when no JWT PEM is set", () => {
		const result = parseEnv({
			...base,
			JWT_PRIVATE_KEY: "",
			JWT_PUBLIC_KEY: "",
		});

		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.JWT_PRIVATE_KEY).toBeUndefined();
			expect(result.data.JWT_PUBLIC_KEY).toBeUndefined();
			expect(result.data.JWT_PRIVATE_KEY_PATH).toBe("./keys/private.pem");
			expect(result.data.JWT_PUBLIC_KEY_PATH).toBe("./keys/public.pem");
		}
	});
});
