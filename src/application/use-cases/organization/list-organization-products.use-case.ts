import {
  NotOrganizationMemberError,
  OrganizationNotFoundError,
} from '../../../domain/errors/domain-errors.js';
import type { IOrganizationRepository } from '../../../domain/repositories/organization.repository.js';
import type { IOrganizationProductRepository } from '../../../domain/repositories/organization-product.repository.js';

export class ListOrganizationProductsUseCase {
  constructor(
    private readonly orgRepository: IOrganizationRepository,
    private readonly orgProductRepository: IOrganizationProductRepository,
  ) {}

  async execute(orgId: string, requesterId: string) {
    const org = await this.orgRepository.findById(orgId);
    if (!org || !org.isActive) throw new OrganizationNotFoundError(orgId);

    const member = await this.orgRepository.findMember(orgId, requesterId);
    if (!member) throw new NotOrganizationMemberError();

    const entries = await this.orgProductRepository.listByOrganization(orgId);
    return {
      products: entries.map((entry) => ({
        productId: entry.productId,
        status: entry.status,
        createdAt: entry.createdAt,
      })),
    };
  }
}
