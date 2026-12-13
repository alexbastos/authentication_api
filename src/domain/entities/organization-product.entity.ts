// ─── Enterprise Business Rules ────────────────────────────────────────────
// OrganizationProduct: an organization's entry into a product

export enum OrganizationProductStatus {
	ACTIVE = "ACTIVE",
	SUSPENDED = "SUSPENDED",
}

export interface OrganizationProductProps {
	id: string;
	organizationId: string;
	productId: string;
	status: OrganizationProductStatus;
	createdBy: string | null;
	createdAt: Date;
}

export class OrganizationProduct {
	readonly id: string;
	readonly organizationId: string;
	readonly productId: string;
	readonly status: OrganizationProductStatus;
	readonly createdBy: string | null;
	readonly createdAt: Date;

	constructor(props: OrganizationProductProps) {
		this.id = props.id;
		this.organizationId = props.organizationId;
		this.productId = props.productId;
		this.status = props.status;
		this.createdBy = props.createdBy;
		this.createdAt = props.createdAt;
	}

	get isActive(): boolean {
		return this.status === OrganizationProductStatus.ACTIVE;
	}

	toJSON(): OrganizationProductProps {
		return {
			id: this.id,
			organizationId: this.organizationId,
			productId: this.productId,
			status: this.status,
			createdBy: this.createdBy,
			createdAt: this.createdAt,
		};
	}
}
