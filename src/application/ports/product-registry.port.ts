export interface ProductContext {
	id: string;
	audience: string;
	name: string;
	termsVersion: string | null;
}

export interface IProductRegistry {
	/** null when the product is unknown (own-property lookup). */
	resolve(productId: string): ProductContext | null;
	defaultProduct(): ProductContext;
}
