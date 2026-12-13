import type { OrganizationProduct } from "../entities/organization-product.entity.js";

export interface EnterProductInput {
	organizationId: string;
	productId: string;
	createdBy: string;
	consent: {
		userId: string;
		version: string;
		ipAddress: string | null;
		userAgent: string | null;
	} | null;
}

export interface IOrganizationProductRepository {
	/** Idempotente: cria ou devolve a existente. `consent` gravado só quando a linha é criada, na mesma transação. */
	enter(
		input: EnterProductInput,
	): Promise<{ entry: OrganizationProduct; created: boolean }>;
	find(
		organizationId: string,
		productId: string,
	): Promise<OrganizationProduct | null>;
	listByOrganization(organizationId: string): Promise<OrganizationProduct[]>;
}
