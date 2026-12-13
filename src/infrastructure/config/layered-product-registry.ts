import type {
	IProductRegistry,
	ProductContext,
} from "../../application/ports/product-registry.port.js";
import type { ConfigSnapshotService } from "../../application/services/config-snapshot.service.js";

/** Database snapshot first, then the env registry. */
export class LayeredProductRegistry implements IProductRegistry {
	constructor(
		private readonly snapshot: ConfigSnapshotService,
		private readonly fallback: IProductRegistry,
	) {}

	resolve(productId: string): ProductContext | null {
		const product = this.snapshot.products().get(productId);
		if (product) {
			return {
				id: product.productId,
				audience: product.audience,
				name: product.name,
				termsVersion: product.termsVersion ?? null,
			};
		}
		return this.fallback.resolve(productId);
	}

	defaultProduct(): ProductContext {
		const envDefault = this.fallback.defaultProduct();
		return this.resolve(envDefault.id) ?? envDefault;
	}
}
