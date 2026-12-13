import { VersionConflictError } from "../../../domain/errors/domain-errors.js";
import {
	type FieldChanges,
	diffFields,
} from "../../../domain/services/config-diff.js";

/**
 * Shared "check version, diff" step of the admin PATCH use cases.
 * Throws VersionConflictError when `expectedVersion` is stale (even for a
 * no-op patch). Returns null when nothing changed (caller returns `before`,
 * writing neither row nor audit), otherwise the audit `changes`.
 */
export function planVersionedUpdate<T extends { version: number }>(
	before: T,
	after: T,
	expectedVersion: number,
	auditFields: readonly (keyof T)[],
): FieldChanges | null {
	if (expectedVersion !== before.version) throw new VersionConflictError();
	const changes = diffFields(before, after, auditFields);
	return Object.keys(changes).length === 0 ? null : changes;
}
