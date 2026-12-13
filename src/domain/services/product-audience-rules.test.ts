import { describe, expect, it } from "vitest";
import { checkProductAudiences } from "./product-audience-rules.js";

const ctx = { jwtAudience: "jwt", defaultProductId: "vet", defaultAudience: "vet-api" };

describe("checkProductAudiences", () => {
	it("accepts a valid set", () => {
		expect(
			checkProductAudiences(
				[{ id: "vet", audience: "vet-api" }, { id: "b", audience: "b-api" }],
				ctx,
			),
		).toEqual([]);
	});
	it("flags reserved, shared and default-mismatch audiences", () => {
		expect(checkProductAudiences([{ id: "a", audience: "jwt" }], ctx)).toHaveLength(1);
		expect(checkProductAudiences([{ id: "a", audience: "mfa-challenge" }], ctx)).toHaveLength(1);
		expect(
			checkProductAudiences(
				[{ id: "vet", audience: "vet-api" }, { id: "b", audience: "vet-api" }],
				ctx,
			),
		).toHaveLength(1);
		expect(checkProductAudiences([{ id: "vet", audience: "x" }], ctx)).toHaveLength(1);
	});
});
