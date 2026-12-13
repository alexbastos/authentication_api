// ─── Use Case: Enter Product ──────────────────────────────────────────────

import type { IOrganizationRepository } from '../../../domain/repositories/organization.repository.js';
import type { IOrganizationProductRepository } from '../../../domain/repositories/organization-product.repository.js';
import type { IApplicationRegistry } from '../../ports/application-registry.port.js';
import type { IProductRegistry } from '../../ports/product-registry.port.js';
import { OrgRole } from '../../../domain/entities/role.entity.js';
import {
  OrganizationNotFoundError,
  NotOrganizationMemberError,
  InsufficientOrgRoleError,
  UnknownApplicationError,
  UnknownProductError,
  ProductNotAllowedForApplicationError,
  ProductTermsNotAcceptedError,
} from '../../../domain/errors/domain-errors.js';

export interface EnterProductInput {
  orgId: string;
  requesterId: string;
  applicationId: string;
  productId: string;
  acceptedTerms?: boolean;
  ipAddress: string | null;
  userAgent: string | null;
}

export class EnterProductUseCase {
  constructor(
    private readonly orgRepository: IOrganizationRepository,
    private readonly orgProductRepository: IOrganizationProductRepository,
    private readonly applicationRegistry: IApplicationRegistry,
    private readonly productRegistry: IProductRegistry,
  ) {}

  async execute(input: EnterProductInput) {
    // Authorization first: nothing about applications/products is revealed to outsiders.
    const org = await this.orgRepository.findById(input.orgId);
    if (!org || !org.isActive) throw new OrganizationNotFoundError(input.orgId);

    const member = await this.orgRepository.findMember(input.orgId, input.requesterId);
    if (!member) throw new NotOrganizationMemberError();
    if (member.role !== OrgRole.OWNER && member.role !== OrgRole.ADMIN) {
      throw new InsufficientOrgRoleError('ADMIN');
    }

    const application = this.applicationRegistry.resolve(input.applicationId);
    if (!application) throw new UnknownApplicationError();

    const product = this.productRegistry.resolve(input.productId);
    if (!product) throw new UnknownProductError();
    if (!application.products.includes(product.id)) throw new ProductNotAllowedForApplicationError();

    const requiresTerms = product.termsVersion !== null;
    if (requiresTerms && input.acceptedTerms !== true) throw new ProductTermsNotAcceptedError();

    const { entry, created } = await this.orgProductRepository.enter({
      organizationId: input.orgId,
      productId: product.id,
      createdBy: input.requesterId,
      consent: requiresTerms
        ? {
            userId: input.requesterId,
            version: product.termsVersion as string,
            ipAddress: input.ipAddress,
            userAgent: input.userAgent,
          }
        : null,
    });

    return {
      created,
      entry: {
        organizationId: entry.organizationId,
        productId: entry.productId,
        status: entry.status,
        createdAt: entry.createdAt,
      },
    };
  }
}
