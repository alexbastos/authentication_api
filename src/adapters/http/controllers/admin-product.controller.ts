import type { FastifyReply, FastifyRequest } from "fastify";
import type {
	CreateProductConfigUseCase,
	GetProductConfigUseCase,
	ListProductConfigsUseCase,
	ProductConfigHistoryUseCase,
	UpdateProductConfigUseCase,
} from "../../../application/use-cases/admin/manage-product-config.use-case.js";
import { actorId, requireIfMatch, sendVersioned } from "../admin-http.js";
import type {
	CreateProductBody,
	HistoryQuery,
	ProductIdParams,
	UpdateProductBody,
} from "../schemas/admin-product.schema.js";

export class AdminProductController {
	constructor(
		private readonly listUC: ListProductConfigsUseCase,
		private readonly getUC: GetProductConfigUseCase,
		private readonly createUC: CreateProductConfigUseCase,
		private readonly updateUC: UpdateProductConfigUseCase,
		private readonly historyUC: ProductConfigHistoryUseCase,
	) {}

	async list(_request: FastifyRequest, reply: FastifyReply) {
		return reply.send(await this.listUC.execute());
	}

	async get(
		request: FastifyRequest<{ Params: ProductIdParams }>,
		reply: FastifyReply,
	) {
		return sendVersioned(
			reply,
			await this.getUC.execute(request.params.productId),
		);
	}

	async create(
		request: FastifyRequest<{ Body: CreateProductBody }>,
		reply: FastifyReply,
	) {
		return sendVersioned(
			reply,
			await this.createUC.execute(request.body, actorId(request)),
			201,
		);
	}

	async update(
		request: FastifyRequest<{
			Params: ProductIdParams;
			Body: UpdateProductBody;
		}>,
		reply: FastifyReply,
	) {
		const product = await this.updateUC.execute(
			request.params.productId,
			requireIfMatch(request),
			request.body,
			actorId(request),
		);
		return sendVersioned(reply, product);
	}

	async history(
		request: FastifyRequest<{
			Params: ProductIdParams;
			Querystring: HistoryQuery;
		}>,
		reply: FastifyReply,
	) {
		return reply.send(
			await this.historyUC.execute(
				request.params.productId,
				request.query.limit ?? 20,
			),
		);
	}
}
