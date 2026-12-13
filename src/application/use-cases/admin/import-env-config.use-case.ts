import type { NewApplicationConfig, NewProductConfig } from "../../../domain/entities/index.js";
import { ConfigAlreadyExistsError } from "../../../domain/errors/domain-errors.js";
import { diffFields } from "../../../domain/services/config-diff.js";
import type { IAdminConfigRepository } from "../../ports/admin-config.repository.port.js";
import {
	validateApplicationConfig,
	type ValidationContext,
} from "./application-config-validator.js";
import { APPLICATION_AUDIT_FIELDS } from "./manage-application-config.use-case.js";
import { PRODUCT_AUDIT_FIELDS } from "./manage-product-config.use-case.js";

export const IMPORT_ACTOR_ID = "system:import-env";

export interface ImportProductInput {
	productId: string;
	audience: string;
	name: string;
	termsVersion?: string | null;
}

export interface ImportApplicationInput {
	applicationId: string;
	appUrl: string;
	productName: string;
	fromAddress: string;
	products: string[];
	logoUrl?: string | null;
}

export interface ImportEnvConfigInput {
	dryRun: boolean;
	/** What the env product registry resolves (already includes the synthesized default). */
	products: ImportProductInput[];
	/** AUTH_APPLICATIONS plus legacy AUTH_APP_URLS entries with their defaults applied. */
	applications: ImportApplicationInput[];
}

export interface ImportEnvConfigResult {
	/** Entries as `product:<id>` / `application:<id>`. With dryRun: what would be created. */
	created: string[];
	skipped: string[];
	/** `application:<id>: <validator messages>`; never contains configuration values. */
	warnings: string[];
}

/** Copies env-only configuration into the database. Never overwrites an existing row. */
export class ImportEnvConfigUseCase {
	constructor(
		private readonly repo: IAdminConfigRepository,
		/** When given, imported applications are checked against the current rules (warn only). */
		private readonly validation?: ValidationContext,
	) {}

	async execute(input: ImportEnvConfigInput): Promise<ImportEnvConfigResult> {
		const result: ImportEnvConfigResult = { created: [], skipped: [], warnings: [] };

		// Products first: applications reference them.
		for (const p of input.products) {
			const label = `product:${p.productId}`;
			if (await this.repo.getProduct(p.productId)) {
				result.skipped.push(label);
				continue;
			}
			if (input.dryRun) {
				result.created.push(label);
				continue;
			}
			const draft: NewProductConfig = {
				productId: p.productId,
				audience: p.audience,
				name: p.name,
				termsVersion: p.termsVersion ?? null,
			};
			await this.createOrSkip(label, result, () =>
				this.repo.createProduct(draft, {
					actorId: IMPORT_ACTOR_ID,
					action: "product.imported",
					changes: diffFields(null, draft, PRODUCT_AUDIT_FIELDS),
				}),
			);
		}

		for (const a of input.applications) {
			const label = `application:${a.applicationId}`;
			if (await this.repo.getApplication(a.applicationId)) {
				result.skipped.push(label);
				continue;
			}
			this.warnIfInvalid(a, label, result);
			if (input.dryRun) {
				result.created.push(label);
				continue;
			}
			const draft: NewApplicationConfig = {
				applicationId: a.applicationId,
				clientAppId: null,
				appUrl: a.appUrl,
				productName: a.productName,
				fromAddress: a.fromAddress,
				logoUrl: a.logoUrl ?? null,
				products: [...a.products],
			};
			await this.createOrSkip(label, result, () =>
				this.repo.createApplication(draft, {
					actorId: IMPORT_ACTOR_ID,
					action: "application.imported",
					changes: diffFields(null, draft, APPLICATION_AUDIT_FIELDS),
				}),
			);
		}
		return result;
	}

	private warnIfInvalid(
		a: ImportApplicationInput,
		label: string,
		result: ImportEnvConfigResult,
	): void {
		if (!this.validation) return;
		const messages = validateApplicationConfig(a, this.validation);
		if (messages.length > 0) result.warnings.push(`${label}: ${messages.join("; ")}`);
	}

	/** A duplicate raised by a concurrent run counts as skipped. */
	private async createOrSkip(
		label: string,
		result: ImportEnvConfigResult,
		create: () => Promise<unknown>,
	): Promise<void> {
		try {
			await create();
			result.created.push(label);
		} catch (err) {
			if (!(err instanceof ConfigAlreadyExistsError)) throw err;
			result.skipped.push(label);
		}
	}
}
