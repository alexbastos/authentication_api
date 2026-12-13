import type { VerificationToken } from '../entities/verification-token.entity.js';
import type { VerificationTokenType } from '../entities/role.entity.js';

export interface IVerificationTokenRepository {
  create(token: VerificationToken): Promise<VerificationToken>;
  findByTokenHash(tokenHash: string, type: VerificationTokenType): Promise<VerificationToken | null>;
  findActiveByUserId(userId: string, type: VerificationTokenType): Promise<VerificationToken | null>;
  consume(id: string): Promise<boolean>;
  /**
   * `applicationId` omitted: delete every pending token of the type.
   * `null`: only tokens without application (legacy). string: only that application's tokens.
   */
  deleteByUserId(userId: string, type: VerificationTokenType, applicationId?: string | null): Promise<void>;
  findLatestByUserIdAndType(userId: string, type: VerificationTokenType): Promise<VerificationToken | null>;
}
