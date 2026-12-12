// ─── Prisma OrganizationProduct Repository ────────────────────────────────
// `created` is decided by the INSERT itself (ON CONFLICT DO NOTHING ... RETURNING),
// so concurrent entries for the same pair yield exactly one creator.

import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import {
	OrganizationProduct,
	type OrganizationProductStatus,
} from "../../../domain/entities/organization-product.entity.js";
import type {
	EnterProductInput,
	IOrganizationProductRepository,
} from "../../../domain/repositories/organization-product.repository.js";

const IP_ADDRESS_MAX = 45;
const USER_AGENT_MAX = 500;

interface Row {
	id: string;
	organization_id: string;
	product_id: string;
	status: string;
	created_by: string | null;
	created_at: Date;
}

function truncate(value: string | null, max: number): string | null {
	return value === null ? null : value.slice(0, max);
}

export class PrismaOrganizationProductRepository
	implements IOrganizationProductRepository
{
	constructor(private readonly prisma: PrismaClient) {}

	async enter(
		input: EnterProductInput,
	): Promise<{ entry: OrganizationProduct; created: boolean }> {
		return this.prisma.$transaction(
			async (tx) => {
				const inserted = await tx.$queryRaw<Row[]>`
          INSERT INTO organization_products (id, organization_id, product_id, status, created_by)
          VALUES (${randomUUID()}, ${input.organizationId}, ${input.productId}, 'ACTIVE', ${input.createdBy})
          ON CONFLICT (organization_id, product_id) DO NOTHING
          RETURNING id, organization_id, product_id, status::text AS status, created_by, created_at`;

				if (inserted.length === 1) {
					if (input.consent) {
						await tx.userConsent.create({
							data: {
								userId: input.consent.userId,
								kind: "TERMS",
								version: input.consent.version,
								granted: true,
								scope: `product:${input.productId}`,
								ipAddress: truncate(input.consent.ipAddress, IP_ADDRESS_MAX),
								userAgent: truncate(input.consent.userAgent, USER_AGENT_MAX),
							},
						});
					}
					return { entry: this.toDomain(inserted[0]), created: true };
				}

				// Conflict: a concurrent/previous transaction owns the row (its commit is visible by now).
				const existing = await tx.organizationProduct.findUniqueOrThrow({
					where: {
						organizationId_productId: {
							organizationId: input.organizationId,
							productId: input.productId,
						},
					},
				});
				return {
					entry: new OrganizationProduct({
						id: existing.id,
						organizationId: existing.organizationId,
						productId: existing.productId,
						status: existing.status as OrganizationProductStatus,
						createdBy: existing.createdBy,
						createdAt: existing.createdAt,
					}),
					created: false,
				};
			},
			{ maxWait: 5000, timeout: 10000 },
		);
	}

	async find(
		organizationId: string,
		productId: string,
	): Promise<OrganizationProduct | null> {
		const r = await this.prisma.organizationProduct.findUnique({
			where: { organizationId_productId: { organizationId, productId } },
		});
		return r ? this.fromRecord(r) : null;
	}

	async listByOrganization(
		organizationId: string,
	): Promise<OrganizationProduct[]> {
		const rows = await this.prisma.organizationProduct.findMany({
			where: { organizationId },
			orderBy: { createdAt: "asc" },
		});
		return rows.map((r) => this.fromRecord(r));
	}

	private fromRecord(r: {
		id: string;
		organizationId: string;
		productId: string;
		status: string;
		createdBy: string | null;
		createdAt: Date;
	}): OrganizationProduct {
		return new OrganizationProduct({
			id: r.id,
			organizationId: r.organizationId,
			productId: r.productId,
			status: r.status as OrganizationProductStatus,
			createdBy: r.createdBy,
			createdAt: r.createdAt,
		});
	}

	private toDomain(row: Row): OrganizationProduct {
		return new OrganizationProduct({
			id: row.id,
			organizationId: row.organization_id,
			productId: row.product_id,
			status: row.status as OrganizationProductStatus,
			createdBy: row.created_by,
			createdAt: row.created_at,
		});
	}
}
