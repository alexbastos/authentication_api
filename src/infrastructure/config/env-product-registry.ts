import type {
	IProductRegistry,
	ProductContext,
} from "../../application/ports/product-registry.port.js";

export interface ProductConfig {
	audience: string;
	name: string;
	termsVersion?: string;
}

export interface EnvProductRegistryConfig {
	products: Record<string, ProductConfig>;
	defaultProductId: string;
	/** Used only when `products` is empty (legacy single-product setup). */
	defaultAudience: string;
	defaultName: string;
}

export class EnvProductRegistry implements IProductRegistry {
	private readonly products: Map<string, ProductContext>;

	constructor(private readonly cfg: EnvProductRegistryConfig) {
		this.products = new Map();
		const entries = Object.entries(cfg.products);
		if (entries.length === 0) {
			this.products.set(cfg.defaultProductId, {
				id: cfg.defaultProductId,
				audience: cfg.defaultAudience,
				name: cfg.defaultName,
				termsVersion: null,
			});
		}
		for (const [id, p] of entries) {
			this.products.set(id, {
				id,
				audience: p.audience,
				name: p.name,
				termsVersion: p.termsVersion ?? null,
			});
		}
	}

	// Map lookup: ids like "constructor" or "__proto__" are never "known".
	resolve(productId: string): ProductContext | null {
		const product = this.products.get(productId);
		return product ? { ...product } : null;
	}

	defaultProduct(): ProductContext {
		const product = this.resolve(this.cfg.defaultProductId);
		if (!product) {
			throw new Error("Default product is not configured");
		}
		return product;
	}
}
