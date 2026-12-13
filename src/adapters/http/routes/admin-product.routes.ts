// ─── Admin Product Routes ─────────────────────────────────────────────

import type { FastifyInstance, preHandlerHookHandler } from "fastify";
import { Role } from "../../../domain/entities/role.entity.js";
import type { AdminProductController } from "../controllers/admin-product.controller.js";
import { createRoleMiddleware } from "../middlewares/role.middleware.js";
import {
	CreateProductBodySchema,
	HistoryQuerySchema,
	ProductIdParamsSchema,
	UpdateProductBodySchema,
} from "../schemas/admin-product.schema.js";
import { ErrorResponseSchema } from "../schemas/auth.schema.js";
import { strictBodyValidatorCompiler } from "../strict-validator.js";

const BASE = "/authentication_api/api/v1/admin/products";
const MUTATION_RATE_LIMIT = { rateLimit: { max: 60, timeWindow: "1 minute" } };

export function registerAdminProductRoutes(
	app: FastifyInstance,
	controller: AdminProductController,
	authMiddleware: preHandlerHookHandler,
	mfaRequiredMiddleware: preHandlerHookHandler,
) {
	const preHandler = [
		authMiddleware,
		createRoleMiddleware(Role.ADMIN),
		mfaRequiredMiddleware,
	];
	const errors = {
		400: ErrorResponseSchema,
		401: ErrorResponseSchema,
		403: ErrorResponseSchema,
		404: ErrorResponseSchema,
	};
	const security = [{ bearerAuth: [] }];

	app.route({
		method: "GET",
		url: BASE,
		preHandler,
		schema: {
			tags: ["Admin Products"],
			summary: "List products, merging database and env sources (Admin + MFA)",
			response: { 401: ErrorResponseSchema, 403: ErrorResponseSchema },
			security,
		},
		handler: (request, reply) => controller.list(request, reply),
	});

	app.route({
		method: "GET",
		url: `${BASE}/:productId`,
		preHandler,
		schema: {
			tags: ["Admin Products"],
			summary: "Get a persisted product with its ETag (Admin + MFA)",
			params: ProductIdParamsSchema,
			response: errors,
			security,
		},
		handler: (request, reply) => controller.get(request as never, reply),
	});

	app.route({
		method: "POST",
		url: BASE,
		preHandler,
		config: MUTATION_RATE_LIMIT,
		validatorCompiler: strictBodyValidatorCompiler,
		schema: {
			tags: ["Admin Products"],
			summary: "Create a product (Admin + MFA)",
			body: CreateProductBodySchema,
			response: { ...errors, 409: ErrorResponseSchema },
			security,
		},
		handler: (request, reply) => controller.create(request as never, reply),
	});

	app.route({
		method: "PATCH",
		url: `${BASE}/:productId`,
		preHandler,
		config: MUTATION_RATE_LIMIT,
		validatorCompiler: strictBodyValidatorCompiler,
		schema: {
			tags: ["Admin Products"],
			summary: "Update a product; requires If-Match (Admin + MFA)",
			params: ProductIdParamsSchema,
			body: UpdateProductBodySchema,
			response: {
				...errors,
				412: ErrorResponseSchema,
				428: ErrorResponseSchema,
			},
			security,
		},
		handler: (request, reply) => controller.update(request as never, reply),
	});

	app.route({
		method: "GET",
		url: `${BASE}/:productId/history`,
		preHandler,
		schema: {
			tags: ["Admin Products"],
			summary: "Audit history of a product, newest first (Admin + MFA)",
			params: ProductIdParamsSchema,
			querystring: HistoryQuerySchema,
			response: errors,
			security,
		},
		handler: (request, reply) => controller.history(request as never, reply),
	});
}
