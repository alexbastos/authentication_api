// ─── Enterprise Business Rules ────────────────────────────────────────────
// Immutable record of an administrative change. `changes` never holds secrets.

export type AuditTargetType = 'application' | 'product' | 'client_app';

export interface AdminAuditEvent {
  id: string;
  actorId: string;
  action: string;
  targetType: AuditTargetType;
  targetId: string;
  changes: Record<string, { from: unknown; to: unknown }>;
  createdAt: Date;
}
