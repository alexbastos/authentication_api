// ─── JWT key source (PEM from env or file path) ───────────────────────────

import { readFile } from "node:fs/promises";
import type { Env } from "../config/env.js";

export type PemSource = { pem: string } | { path: string };

export interface JwtKeySource {
	privateKey: PemSource;
	publicKey: PemSource;
}

/**
 * Env vars (e.g. injected from Secrets Manager) often carry PEMs with literal
 * "\n" sequences instead of real line breaks. Restore them, trim and make
 * sure the text ends with a single line break.
 */
export function normalizePem(raw: string): string {
	const trimmed = raw.trim();
	const withNewlines = trimmed.includes("\n")
		? trimmed
		: trimmed.replace(/\\n/g, "\n");
	return `${withNewlines}\n`;
}

export function jwtKeySourceFromEnv(
	env: Pick<
		Env,
		| "JWT_PRIVATE_KEY"
		| "JWT_PUBLIC_KEY"
		| "JWT_PRIVATE_KEY_PATH"
		| "JWT_PUBLIC_KEY_PATH"
	>,
): JwtKeySource {
	if (env.JWT_PRIVATE_KEY && env.JWT_PUBLIC_KEY) {
		return {
			privateKey: { pem: env.JWT_PRIVATE_KEY },
			publicKey: { pem: env.JWT_PUBLIC_KEY },
		};
	}
	return {
		privateKey: { path: env.JWT_PRIVATE_KEY_PATH },
		publicKey: { path: env.JWT_PUBLIC_KEY_PATH },
	};
}

export async function readPem(source: PemSource): Promise<string> {
	const raw =
		"pem" in source ? source.pem : await readFile(source.path, "utf-8");
	return normalizePem(raw);
}
