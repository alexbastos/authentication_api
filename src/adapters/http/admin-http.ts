// ─── Shared HTTP glue for admin configuration controllers ─────────────────

import type { FastifyReply, FastifyRequest } from "fastify";
import { PreconditionRequiredError } from "../../domain/errors/domain-errors.js";
import { formatEtag, parseIfMatch } from "./etag.js";

export function actorId(request: FastifyRequest): string {
	const sub = request.user?.sub;
	if (!sub) throw new Error("Authenticated user missing on admin route");
	return sub;
}

/** Parses `If-Match`; throws PreconditionRequiredError (428) when missing or malformed. */
export function requireIfMatch(request: FastifyRequest): number {
	const expected = parseIfMatch(request.headers["if-match"]);
	if (expected === null) throw new PreconditionRequiredError();
	return expected;
}

/** Sends a versioned resource with its `ETag` header. */
export function sendVersioned<T extends { version: number }>(
	reply: FastifyReply,
	resource: T,
	status = 200,
) {
	return reply
		.status(status)
		.header("ETag", formatEtag(resource.version))
		.send(resource);
}
