import type { Prisma } from '@prisma/client';
import type { AuditInput } from '../../../application/ports/admin-config.repository.port.js';

/** Writes one audit event using the caller's transaction so it commits atomically with the change. */
export async function writeAuditEvent(
  tx: Prisma.TransactionClient,
  event: AuditInput & { targetType: 'application' | 'product' | 'client_app'; targetId: string },
): Promise<void> {
  await tx.adminAuditEvent.create({
    data: {
      actorId: event.actorId,
      action: event.action,
      targetType: event.targetType,
      targetId: event.targetId,
      changes: event.changes as Prisma.InputJsonValue,
    },
  });
}
