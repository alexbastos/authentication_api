import type {
	AdminAuditEvent,
	NewProductConfig,
	ProductConfig,
	ProductConfigPatch,
} from "../../../domain/entities/index.js";
import {
	ConfigNotFoundError,
	InvalidProductConfigError,
} from "../../../domain/errors/domain-errors.js";
import { diffFields } from "../../../domain/services/config-diff.js";
import {
	checkProductAudiences,
	type ProductAudienceContext,
} from "../../../domain/services/product-audience-rules.js";
import type { IAdminConfigRepository } from "../../ports/admin-config.repository.port.js";
import type { ProductContext } from "../../ports/product-registry.port.js";
import { planVersionedUpdate } from "./versioned-update.js";

export const PRODUCT_AUDIT_FIELDS = [
	"audience",
	"name",
	"termsVersion",
] as const satisfies readonly (keyof ProductConfig)[];

export interface ProductConfigDeps extends ProductAudienceContext {
	repo: IAdminConfigRepository;
	/** Entries known only to the environment (resolved through the env registry). */
	envProducts: () => ProductContext[];
	/** Called after a successful write; must not throw. */
	refreshSnapshot: () => Promise<void>;
}

export type ProductListItem = Omit<
	ProductConfig,
	"version" | "createdAt" | "updatedAt" | "updatedBy"
> & {
	source: "database" | "env";
	version: number | null;
};

const TERMS_VERSION = /^[A-Za-z0-9._-]{1,20}$/;

/** Defense in depth: the HTTP schema already enforces these. */
function validate(input: ProductConfigPatch): string[] {
	const errors: string[] = [];
	if (
		input.audience !== undefined &&
		!(input.audience.trim().length >= 1 && input.audience.length <= 255)
	) {
		errors.push("audience must be 1..255 characters");
	}
	if (
		input.name !== undefined &&
		!(input.name.trim().length >= 1 && input.name.length <= 100)
	) {
		errors.push("name must be 1..100 characters");
	}
	if (input.termsVersion != null && !TERMS_VERSION.test(input.termsVersion)) {
		errors.push("termsVersion must match [A-Za-z0-9._-]{1,20}");
	}
	return errors;
}

/**
 * Effective products (env entries, overridden by database rows) with the candidate
 * applied. Runs the same audience invariants the env layer enforces at boot.
 */
async function assertAudienceInvariants(
	deps: ProductConfigDeps,
	candidate: { productId: string; audience: string },
): Promise<void> {
	const effective = new Map<string, string>();
	for (const e of deps.envProducts()) effective.set(e.id, e.audience);
	for (const r of await deps.repo.listProducts())
		effective.set(r.productId, r.audience);
	effective.set(candidate.productId, candidate.audience);
	const errors = checkProductAudiences(
		[...effective].map(([id, audience]) => ({ id, audience })),
		deps,
	);
	if (errors.length > 0) invalid(errors);
}

function invalid(messages: string[]): never {
	throw new InvalidProductConfigError(messages.join("; "));
}

export class ListProductConfigsUseCase {
	constructor(private readonly deps: ProductConfigDeps) {}

	async execute(): Promise<ProductListItem[]> {
		const rows = await this.deps.repo.listProducts();
		const db = new Set(rows.map((r) => r.productId));
		const items: ProductListItem[] = rows.map((r) => ({
			productId: r.productId,
			audience: r.audience,
			name: r.name,
			termsVersion: r.termsVersion,
			source: "database",
			version: r.version,
		}));
		for (const env of this.deps.envProducts()) {
			if (db.has(env.id)) continue;
			items.push({
				productId: env.id,
				audience: env.audience,
				name: env.name,
				termsVersion: env.termsVersion,
				source: "env",
				version: null,
			});
		}
		return items.sort((a, b) => a.productId.localeCompare(b.productId));
	}
}

export class GetProductConfigUseCase {
	constructor(private readonly deps: ProductConfigDeps) {}

	async execute(productId: string): Promise<ProductConfig> {
		const found = await this.deps.repo.getProduct(productId);
		if (!found) throw new ConfigNotFoundError("product", productId);
		return found;
	}
}

export class CreateProductConfigUseCase {
	constructor(private readonly deps: ProductConfigDeps) {}

	async execute(
		input: NewProductConfig,
		actorId: string,
	): Promise<ProductConfig> {
		const errors = validate(input);
		if (errors.length > 0) invalid(errors);

		await assertAudienceInvariants(this.deps, input);

		const draft = {
			productId: input.productId,
			audience: input.audience,
			name: input.name,
			termsVersion: input.termsVersion ?? null,
		};
		const created = await this.deps.repo.createProduct(draft, {
			actorId,
			action: "product.created",
			changes: diffFields(null, draft, PRODUCT_AUDIT_FIELDS),
		});
		await this.deps.refreshSnapshot();
		return created;
	}
}

export class UpdateProductConfigUseCase {
	constructor(private readonly deps: ProductConfigDeps) {}

	async execute(
		productId: string,
		expectedVersion: number,
		patch: ProductConfigPatch,
		actorId: string,
	): Promise<ProductConfig> {
		const before = await this.deps.repo.getProduct(productId);
		if (!before) throw new ConfigNotFoundError("product", productId);
		if (Object.keys(patch).length === 0)
			invalid(["no updatable fields provided"]);

		const errors = validate(patch);
		if (errors.length > 0) invalid(errors);

		if (patch.audience !== undefined)
			await assertAudienceInvariants(this.deps, {
				productId,
				audience: patch.audience,
			});

		const changes = planVersionedUpdate(
			before,
			{ ...before, ...patch },
			expectedVersion,
			PRODUCT_AUDIT_FIELDS,
		);
		if (changes === null) return before;
		const updated = await this.deps.repo.updateProduct(
			productId,
			expectedVersion,
			patch,
			{
				actorId,
				action: "product.updated",
				changes,
			},
		);
		await this.deps.refreshSnapshot();
		return updated;
	}
}

export class ProductConfigHistoryUseCase {
	constructor(private readonly deps: ProductConfigDeps) {}

	async execute(productId: string, limit: number): Promise<AdminAuditEvent[]> {
		if (!(await this.deps.repo.getProduct(productId)))
			throw new ConfigNotFoundError("product", productId);
		return this.deps.repo.listAuditEvents(
			"product",
			productId,
			Math.min(Math.max(limit, 1), 100),
		);
	}
}
