// Idempotent import of env configuration (AUTH_PRODUCTS / AUTH_APPLICATIONS / AUTH_APP_URLS)
// into the database. Never overwrites existing rows. Usage: npm run config:import-env [-- --dry-run]
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import {
	ImportEnvConfigUseCase,
	type ImportApplicationInput,
	type ImportProductInput,
} from "../src/application/use-cases/admin/import-env-config.use-case.js";
import { loadEnv } from "../src/infrastructure/config/env.js";
import { EnvProductRegistry } from "../src/infrastructure/config/env-product-registry.js";
import { PrismaAdminConfigRepository } from "../src/infrastructure/database/repositories/prisma-admin-config.repository.js";

async function main(): Promise<void> {
	const dryRun = process.argv.includes("--dry-run");
	const env = loadEnv();

	const productRegistry = new EnvProductRegistry({
		products: env.AUTH_PRODUCTS,
		defaultProductId: env.DEFAULT_PRODUCT_ID,
		defaultAudience: env.VETORTHOPLAN_AUDIENCE,
		defaultName: env.APP_PRODUCT_NAME,
	});
	const productIds = Object.keys(env.AUTH_PRODUCTS ?? {});
	const products: ImportProductInput[] = [];
	for (const id of productIds.length > 0 ? productIds : [env.DEFAULT_PRODUCT_ID]) {
		const p = productRegistry.resolve(id);
		if (p) {
			products.push({ productId: p.id, audience: p.audience, name: p.name, termsVersion: p.termsVersion });
		}
	}

	const applications: ImportApplicationInput[] = [];
	for (const [applicationId, a] of Object.entries(env.AUTH_APPLICATIONS ?? {})) {
		applications.push({
			applicationId,
			appUrl: a.appUrl,
			productName: a.productName,
			fromAddress: a.fromAddress,
			products: a.products,
			logoUrl: a.logoUrl ?? null,
		});
	}
	const declared = new Set(applications.map((a) => a.applicationId));
	for (const [applicationId, appUrl] of Object.entries(env.AUTH_APP_URLS)) {
		if (declared.has(applicationId)) continue;
		applications.push({
			applicationId,
			appUrl,
			productName: env.APP_PRODUCT_NAME,
			fromAddress: env.EMAIL_FROM_ADDRESS,
			products: [],
			logoUrl: null,
		});
	}

	const prisma = new PrismaClient({ log: ["error"] });
	try {
		const knownProducts = new Set(products.map((p) => p.productId));
		const useCase = new ImportEnvConfigUseCase(new PrismaAdminConfigRepository(prisma), {
			production: env.NODE_ENV === "production",
			allowedSenderDomains: env.EMAIL_ALLOWED_SENDER_DOMAINS,
			productExists: (id) => knownProducts.has(id),
		});
		const result = await useCase.execute({ dryRun, products, applications });
		// Warnings carry ids and validator messages only, never configuration values.
		for (const warning of result.warnings) console.error(`warning: ${warning}`);
		console.log(JSON.stringify({ dryRun, ...result }, null, 2));
	} finally {
		await prisma.$disconnect();
	}
}

main().catch((err: unknown) => {
	// Only the error class: Prisma messages may echo connection details.
	console.error(`config:import-env failed: ${err instanceof Error ? err.name : "unknown error"}`);
	process.exit(1);
});
