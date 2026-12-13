import { readFileSync } from "node:fs";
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

describe("parseEnv datastore TLS", () => {
	const tlsDatabaseUrl =
		"postgresql://user:s3cr3t@db.example.com:5432/db?sslmode=require";

	it("defaults to not requiring TLS", () => {
		const result = parseEnv({ ...base, REDIS_TLS: "false" });

		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.REQUIRE_DATASTORE_TLS).toBe(false);
		}
	});

	it("REQUIRE_DATASTORE_TLS rejects REDIS_TLS=false", () => {
		const result = parseEnv({
			...base,
			DATABASE_URL: tlsDatabaseUrl,
			REDIS_HOST: "redis.example.com",
			REDIS_TLS: "false",
			REQUIRE_DATASTORE_TLS: "true",
		});

		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.issues).toContainEqual({
				path: "REDIS_TLS",
				message: "REDIS_TLS must be true when REQUIRE_DATASTORE_TLS=true",
			});
		}
	});

	it.each(["127.0.0.1", "::1", "localhost"])(
		"REQUIRE_DATASTORE_TLS waives Redis TLS for loopback host %s",
		(host) => {
			const result = parseEnv({
				...base,
				DATABASE_URL: tlsDatabaseUrl,
				REDIS_HOST: host,
				REDIS_TLS: "false",
				REQUIRE_DATASTORE_TLS: "true",
			});

			expect(result.success).toBe(true);
		},
	);

	it.each(["redis.example.com", "10.0.0.5", "127.0.0.2", "localhost.evil.com"])(
		"REQUIRE_DATASTORE_TLS still rejects REDIS_TLS=false for non-loopback host %s",
		(host) => {
			const result = parseEnv({
				...base,
				DATABASE_URL: tlsDatabaseUrl,
				REDIS_HOST: host,
				REDIS_TLS: "false",
				REQUIRE_DATASTORE_TLS: "true",
			});

			expect(result.success).toBe(false);
			if (!result.success) {
				expect(result.issues.map((i) => i.path)).toContain("REDIS_TLS");
			}
		},
	);

	it("REQUIRE_DATASTORE_TLS with loopback Redis still rejects DATABASE_URL without sslmode", () => {
		const result = parseEnv({
			...base,
			REDIS_HOST: "127.0.0.1",
			REDIS_TLS: "false",
			REQUIRE_DATASTORE_TLS: "true",
		});

		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.issues.map((i) => i.path)).toContain("DATABASE_URL");
		}
	});

	it("REQUIRE_DATASTORE_TLS rejects DATABASE_URL without sslmode", () => {
		const result = parseEnv({
			...base,
			REDIS_TLS: "true",
			REQUIRE_DATASTORE_TLS: "true",
		});

		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.issues).toContainEqual({
				path: "DATABASE_URL",
				message:
					"DATABASE_URL must use sslmode=require (Prisma does not support verify-ca/verify-full; use sslcert + sslaccept=strict for certificate verification)",
			});
		}
	});

	it("REQUIRE_DATASTORE_TLS rejects sslmode=prefer", () => {
		const result = parseEnv({
			...base,
			DATABASE_URL: "postgresql://user:pass@localhost:5432/db?sslmode=prefer",
			REDIS_TLS: "true",
			REQUIRE_DATASTORE_TLS: "true",
		});

		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.issues.map((i) => i.path)).toContain("DATABASE_URL");
		}
	});

	it("REQUIRE_DATASTORE_TLS accepts sslmode=require with REDIS_TLS=true", () => {
		const result = parseEnv({
			...base,
			DATABASE_URL: tlsDatabaseUrl,
			REDIS_TLS: "true",
			REQUIRE_DATASTORE_TLS: "true",
		});

		expect(result.success).toBe(true);
	});

	it.each([
		["verify-full", "sslmode=verify-full"],
		["verify-ca", "sslmode=verify-ca"],
		["disable", "sslmode=disable"],
		["duplicate require then disable", "sslmode=require&sslmode=disable"],
		["duplicate disable then require", "sslmode=disable&sslmode=require"],
	])("REQUIRE_DATASTORE_TLS rejects %s", (_name, query) => {
		const result = parseEnv({
			...base,
			DATABASE_URL: `postgresql://user:s3cr3t@db.example.com:5432/db?${query}`,
			REDIS_TLS: "true",
			REQUIRE_DATASTORE_TLS: "true",
		});

		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.issues.map((i) => i.path)).toContain("DATABASE_URL");
		}
	});

	it("datastore TLS issue messages never contain the database password", () => {
		const result = parseEnv({
			...base,
			DATABASE_URL: "postgresql://user:s3cr3t@localhost:5432/db?sslmode=prefer",
			REDIS_TLS: "false",
			REQUIRE_DATASTORE_TLS: "true",
		});

		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.issues.length).toBeGreaterThan(0);
			expect(JSON.stringify(result.issues)).not.toContain("s3cr3t");
		}
	});
});

describe("parseEnv AUTH_APPLICATIONS", () => {
	const app = {
		appUrl: "https://vet.example",
		productName: "VetOrthoPlan",
		fromAddress: "no-reply@vet.example",
		products: ["vetorthoplan"],
	};
	const apps = (value: unknown) => ({
		...base,
		AUTH_APPLICATIONS: JSON.stringify(value),
	});
	const messages = (r: ReturnType<typeof parseEnv>) =>
		r.success ? [] : r.issues.map((i) => `${i.path}: ${i.message}`);

	it("defaults to {} and APP_PRODUCT_NAME to 'Sua conta'", () => {
		const result = parseEnv(base);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.AUTH_APPLICATIONS).toEqual({});
			expect(result.data.APP_PRODUCT_NAME).toBe("Sua conta");
		}
	});

	it("accepts a valid registry with optional https logoUrl", () => {
		const result = parseEnv(
			apps({ vetorthoplan: { ...app, logoUrl: "https://vet.example/l.png" } }),
		);
		expect(result.success).toBe(true);
	});

	it("rejects http appUrl in production", () => {
		const result = parseEnv({
			...apps({ vetorthoplan: { ...app, appUrl: "http://vet.example" } }),
			NODE_ENV: "production",
		});
		expect(result.success).toBe(false);
		expect(messages(result).join("|")).toContain("AUTH_APPLICATIONS");
	});

	it("rejects appUrl with query or hash", () => {
		expect(
			parseEnv(apps({ a: { ...app, appUrl: "https://vet.example/?x=1" } }))
				.success,
		).toBe(false);
		expect(
			parseEnv(apps({ a: { ...app, appUrl: "https://vet.example/#x" } }))
				.success,
		).toBe(false);
	});

	it("rejects invalid JSON without echoing it", () => {
		const result = parseEnv({ ...base, AUTH_APPLICATIONS: "{secret-not-json" });
		expect(result.success).toBe(false);
		expect(JSON.stringify(messages(result))).not.toContain("secret-not-json");
		expect(messages(result).join("|")).toContain("AUTH_APPLICATIONS");
	});

	it("rejects invalid ids, non-email sender and non-https logoUrl", () => {
		expect(parseEnv(apps({ "Bad Id": app })).success).toBe(false);
		expect(
			parseEnv(apps({ a: { ...app, fromAddress: "not-an-email" } })).success,
		).toBe(false);
		expect(
			parseEnv(apps({ a: { ...app, logoUrl: "http://vet.example/l.png" } }))
				.success,
		).toBe(false);
		expect(
			parseEnv(apps({ a: { ...app, logoUrl: "javascript:alert(1)" } })).success,
		).toBe(false);
	});

	it("requires fromAddress and productName per application", () => {
		const { fromAddress: _f, ...noFrom } = app;
		expect(parseEnv(apps({ a: noFrom })).success).toBe(false);
		expect(parseEnv(apps({ a: { ...app, productName: "" } })).success).toBe(
			false,
		);
	});
});

describe("parseEnv document versions", () => {
	const issuesFor = (source: NodeJS.ProcessEnv) => {
		const result = parseEnv(source);
		return result.success ? [] : result.issues.map((issue) => issue.path);
	};

	it("requires TERMS_VERSION and PRIVACY_VERSION in production", () => {
		const paths = issuesFor({ ...base, NODE_ENV: "production" });
		expect(paths).toContain("TERMS_VERSION");
		expect(paths).toContain("PRIVACY_VERSION");
	});

	it("accepts the versions in production and exposes them", () => {
		const paths = issuesFor({
			...base,
			NODE_ENV: "production",
			TERMS_VERSION: "2026-12",
			PRIVACY_VERSION: "2026-12",
		});
		expect(paths).not.toContain("TERMS_VERSION");
		expect(paths).not.toContain("PRIVACY_VERSION");
		const dev = parseEnv({ ...base, TERMS_VERSION: "2026-12", PRIVACY_VERSION: "2026-11" });
		expect(dev.success && [dev.data.TERMS_VERSION, dev.data.PRIVACY_VERSION]).toEqual(["2026-12", "2026-11"]);
	});

	it("rejects ADMIN_MFA_REQUIRED=false in production and allows it elsewhere", () => {
		expect(
			issuesFor({ ...base, NODE_ENV: "production", ADMIN_MFA_REQUIRED: "false" }),
		).toContain("ADMIN_MFA_REQUIRED");
		const dev = parseEnv({ ...base, ADMIN_MFA_REQUIRED: "false" });
		expect(dev.success && dev.data.ADMIN_MFA_REQUIRED).toBe(false);
		const def = parseEnv(base);
		expect(def.success && def.data.ADMIN_MFA_REQUIRED).toBe(true);
	});

	it("parses ONBOARDING_ENABLED with default true", () => {
		const def = parseEnv(base);
		expect(def.success && def.data.ONBOARDING_ENABLED).toBe(true);
		const off = parseEnv({ ...base, ONBOARDING_ENABLED: "false" });
		expect(off.success && off.data.ONBOARDING_ENABLED).toBe(false);
		expect(issuesFor({ ...base, ONBOARDING_ENABLED: "maybe" })).toContain("ONBOARDING_ENABLED");
	});

	it("is optional outside production", () => {
		const result = parseEnv({ ...base, TERMS_VERSION: "" });
		expect(result.success).toBe(true);
		if (result.success) expect(result.data.TERMS_VERSION).toBeUndefined();
	});

	it("rejects versions longer than the 20-char column or with unsafe characters", () => {
		expect(issuesFor({ ...base, TERMS_VERSION: "x".repeat(21) })).toContain("TERMS_VERSION");
		expect(issuesFor({ ...base, PRIVACY_VERSION: "v 1<script>" })).toContain("PRIVACY_VERSION");
	});
});

describe("parseEnv AUTH_PRODUCTS", () => {
	const prod = (audience: string, extra: object = {}) => ({
		audience,
		name: "Produto",
		...extra,
	});
	const withProducts = (value: unknown, extra: Record<string, string> = {}) => ({
		...base,
		AUTH_PRODUCTS: JSON.stringify(value),
		...extra,
	});
	const valid = {
		vetorthoplan: prod("vetorthoplan-api"),
		segundo: prod("segundo-api", { termsVersion: "2026-12" }),
	};

	it("defaults: no products, default id vetorthoplan, observe", () => {
		const result = parseEnv(base);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.AUTH_PRODUCTS).toEqual({});
			expect(result.data.DEFAULT_PRODUCT_ID).toBe("vetorthoplan");
			expect(result.data.PRODUCT_ENTRY_ENFORCEMENT).toBe("observe");
		}
	});

	it("treats empty string as {}", () => {
		const result = parseEnv({ ...base, AUTH_PRODUCTS: "" });
		expect(result.success).toBe(true);
	});

	it("accepts a valid registry", () => {
		const result = parseEnv(withProducts(valid, { PRODUCT_ENTRY_ENFORCEMENT: "enforce" }));
		expect(result.success).toBe(true);
	});

	it("rejects audience equal to JWT_AUDIENCE", () => {
		const result = parseEnv(
			withProducts({ vetorthoplan: prod("authentication-api") }),
		);
		expect(result.success).toBe(false);
	});

	it("rejects audience mfa-challenge", () => {
		expect(
			parseEnv(withProducts({ vetorthoplan: prod("mfa-challenge") })).success,
		).toBe(false);
	});

	it("rejects duplicated audiences", () => {
		expect(
			parseEnv(
				withProducts({ vetorthoplan: prod("same"), segundo: prod("same") }),
			).success,
		).toBe(false);
	});

	it("rejects AUTH_APPLICATIONS citing an unknown product", () => {
		const result = parseEnv({
			...base,
			AUTH_APPLICATIONS: JSON.stringify({
				app: {
					appUrl: "https://a.example",
					productName: "A",
					fromAddress: "no-reply@a.example",
					products: ["inexistente"],
				},
			}),
		});
		expect(result.success).toBe(false);
	});

	it("accepts AUTH_APPLICATIONS citing a configured product", () => {
		const result = parseEnv({
			...withProducts(valid),
			AUTH_APPLICATIONS: JSON.stringify({
				app: {
					appUrl: "https://a.example",
					productName: "A",
					fromAddress: "no-reply@a.example",
					products: ["segundo"],
				},
			}),
		});
		expect(result.success).toBe(true);
	});

	it("rejects AUTH_PRODUCTS without DEFAULT_PRODUCT_ID among keys", () => {
		expect(parseEnv(withProducts({ segundo: prod("segundo-api") })).success).toBe(false);
	});

	it("rejects invalid product keys", () => {
		expect(
			parseEnv(
				withProducts({ ...valid, "Bad Key": prod("x-api") }),
			).success,
		).toBe(false);
	});

	it("limits termsVersion to 20 chars", () => {
		const long = "x".repeat(21);
		expect(
			parseEnv(
				withProducts({ vetorthoplan: prod("vetorthoplan-api", { termsVersion: long }) }),
			).success,
		).toBe(false);
		expect(
			parseEnv(
				withProducts({ vetorthoplan: prod("vetorthoplan-api", { termsVersion: "x".repeat(20) }) }),
			).success,
		).toBe(true);
	});

	it("rejects invalid JSON", () => {
		expect(parseEnv({ ...base, AUTH_PRODUCTS: "{nope" }).success).toBe(false);
	});

	it("rejects invalid PRODUCT_ENTRY_ENFORCEMENT", () => {
		expect(parseEnv({ ...base, PRODUCT_ENTRY_ENFORCEMENT: "x" }).success).toBe(false);
	});
});

describe("parseEnv default product audience", () => {
	const products = (audience: string) =>
		JSON.stringify({
			vetorthoplan: { audience, name: "VetOrthoPlan" },
			segundo: { audience: "segundo-api", name: "Segundo" },
		});

	it("rejects when AUTH_PRODUCTS default audience differs from VETORTHOPLAN_AUDIENCE", () => {
		const result = parseEnv({
			...base,
			VETORTHOPLAN_AUDIENCE: "vetorthoplan-api",
			AUTH_PRODUCTS: products("vet-api"),
		});
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.issues).toContainEqual({
				path: "AUTH_PRODUCTS",
				message: expect.stringContaining("VETORTHOPLAN_AUDIENCE"),
			});
		}
	});

	it("accepts when AUTH_PRODUCTS default audience equals VETORTHOPLAN_AUDIENCE", () => {
		const result = parseEnv({
			...base,
			VETORTHOPLAN_AUDIENCE: "vet-api",
			AUTH_PRODUCTS: products("vet-api"),
		});
		expect(result.success).toBe(true);
	});

	it("does not apply the check when AUTH_PRODUCTS is empty", () => {
		expect(parseEnv({ ...base, VETORTHOPLAN_AUDIENCE: "anything-api" }).success).toBe(true);
	});

	it("boots with the homolog tfvars values (auth_products + applications)", () => {
		const tfvars = readFileSync(
			new URL("../../../infra-terraform-proposta/envs/homolog.tfvars", import.meta.url),
			"utf8",
		);
		const line = tfvars.match(/^auth_products\s*=\s*(".*")\s*$/m);
		expect(line).not.toBeNull();
		const authProducts = JSON.parse(line![1]) as string;
		const result = parseEnv({
			...base,
			AUTH_PRODUCTS: authProducts,
			DEFAULT_PRODUCT_ID: "vetorthoplan",
			AUTH_APPLICATIONS: JSON.stringify({
				vetorthoplan: {
					appUrl: "https://homolog.vetorthoplan.exemplo.com.br",
					productName: "VetOrthoPlan",
					fromAddress: "no-reply@vetorthoplan.exemplo.com.br",
					products: ["vetorthoplan"],
				},
				"segundo-app": {
					appUrl: "https://homolog.segundoapp.exemplo.com.br",
					productName: "Segundo App",
					fromAddress: "no-reply@segundoapp.exemplo.com.br",
					products: ["segundo-app"],
				},
			}),
		});
		expect(result).toEqual({ success: true, data: expect.anything() });
	});
});

describe("parseEnv service token settings", () => {
	it("defaults to the billing-api audience and a 300 s TTL", () => {
		const result = parseEnv(base);
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.SERVICE_TOKEN_AUDIENCES).toEqual(["billing-api"]);
			expect(result.data.SERVICE_TOKEN_TTL_SECONDS).toBe(300);
		}
	});

	it("parses a CSV of audiences", () => {
		const result = parseEnv({ ...base, SERVICE_TOKEN_AUDIENCES: " billing-api , other-api ," });
		expect(result.success).toBe(true);
		if (result.success) {
			expect(result.data.SERVICE_TOKEN_AUDIENCES).toEqual(["billing-api", "other-api"]);
		}
	});

	it.each(["59", "901", "abc"])("rejects SERVICE_TOKEN_TTL_SECONDS=%s", (value) => {
		const result = parseEnv({ ...base, SERVICE_TOKEN_TTL_SECONDS: value });
		expect(result.success).toBe(false);
		if (!result.success) {
			expect(result.issues.map((i) => i.path)).toContain("SERVICE_TOKEN_TTL_SECONDS");
		}
	});

	it.each(["60", "900"])("accepts SERVICE_TOKEN_TTL_SECONDS=%s", (value) => {
		expect(parseEnv({ ...base, SERVICE_TOKEN_TTL_SECONDS: value }).success).toBe(true);
	});
});

describe("parseEnv application config source", () => {
	it("defaults", () => {
		const r = parseEnv(base);
		expect(r.success && r.data.APPLICATION_CONFIG_SOURCE).toBe("database");
		expect(r.success && r.data.APPLICATION_CONFIG_REFRESH_SECONDS).toBe(30);
		expect(r.success && r.data.EMAIL_ALLOWED_SENDER_DOMAINS).toEqual([]);
	});

	it("accepts env source", () => {
		const r = parseEnv({ ...base, APPLICATION_CONFIG_SOURCE: "env" });
		expect(r.success && r.data.APPLICATION_CONFIG_SOURCE).toBe("env");
		expect(parseEnv({ ...base, APPLICATION_CONFIG_SOURCE: "file" }).success).toBe(false);
	});

	it("env_rejects_refresh_seconds_out_of_range", () => {
		expect(parseEnv({ ...base, APPLICATION_CONFIG_REFRESH_SECONDS: "4" }).success).toBe(false);
		expect(parseEnv({ ...base, APPLICATION_CONFIG_REFRESH_SECONDS: "301" }).success).toBe(false);
		const ok = parseEnv({ ...base, APPLICATION_CONFIG_REFRESH_SECONDS: "5" });
		expect(ok.success && ok.data.APPLICATION_CONFIG_REFRESH_SECONDS).toBe(5);
	});

	it("parses sender domains lowercased and trimmed", () => {
		const r = parseEnv({ ...base, EMAIL_ALLOWED_SENDER_DOMAINS: " Foo.com, bar.org ,," });
		expect(r.success && r.data.EMAIL_ALLOWED_SENDER_DOMAINS).toEqual(["foo.com", "bar.org"]);
	});
});
