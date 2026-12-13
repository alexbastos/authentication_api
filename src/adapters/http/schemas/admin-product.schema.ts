// ─── TypeBox Schemas — Admin products ─────────────────────────────────────

import { type Static, Type } from "@sinclair/typebox";

export {
	HistoryQuerySchema,
	type HistoryQuery,
} from "./admin-application.schema.js";

const ID_PATTERN = "^[a-z0-9][a-z0-9._-]{0,79}$";
/** No leading/trailing whitespace and at least one visible character. */
const TRIMMED = "^\\S(?:[\\s\\S]*\\S)?$";
const TERMS_VERSION_PATTERN = "^[A-Za-z0-9._-]{1,20}$";

export const ProductIdParamsSchema = Type.Object(
	{ productId: Type.String({ pattern: ID_PATTERN }) },
	{ additionalProperties: false },
);
export type ProductIdParams = Static<typeof ProductIdParamsSchema>;

const Audience = Type.String({
	minLength: 1,
	maxLength: 255,
	pattern: TRIMMED,
});
const Name = Type.String({ minLength: 1, maxLength: 100, pattern: TRIMMED });
const TermsVersion = Type.String({ pattern: TERMS_VERSION_PATTERN });

export const CreateProductBodySchema = Type.Object(
	{
		productId: Type.String({ pattern: ID_PATTERN }),
		audience: Audience,
		name: Name,
		termsVersion: Type.Optional(TermsVersion),
	},
	{ additionalProperties: false },
);
export type CreateProductBody = Static<typeof CreateProductBodySchema>;

export const UpdateProductBodySchema = Type.Object(
	{
		audience: Type.Optional(Audience),
		name: Type.Optional(Name),
		termsVersion: Type.Optional(Type.Union([TermsVersion, Type.Null()])),
	},
	{ additionalProperties: false, minProperties: 1 },
);
export type UpdateProductBody = Static<typeof UpdateProductBodySchema>;
