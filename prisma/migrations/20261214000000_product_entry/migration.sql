-- CreateEnum
CREATE TYPE "OrganizationProductStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

-- AlterTable
ALTER TABLE "refresh_tokens" ADD COLUMN     "product_id" VARCHAR(80);

-- AlterTable
ALTER TABLE "org_invitations" ADD COLUMN     "application_id" VARCHAR(80),
ADD COLUMN     "revoked_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "organization_products" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "product_id" VARCHAR(80) NOT NULL,
    "status" "OrganizationProductStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "organization_products_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "organization_products_product_id_idx" ON "organization_products"("product_id");

-- CreateIndex
CREATE UNIQUE INDEX "organization_products_organization_id_product_id_key" ON "organization_products"("organization_id", "product_id");

-- AddForeignKey
ALTER TABLE "organization_products" ADD CONSTRAINT "organization_products_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Revoke duplicate pending invitations (same organization + lower(email)), keeping the most recent
UPDATE "org_invitations" i
SET "revoked_at" = now()
WHERE i."accepted_at" IS NULL
  AND i."revoked_at" IS NULL
  AND EXISTS (
    SELECT 1 FROM "org_invitations" j
    WHERE j."organization_id" = i."organization_id"
      AND lower(j."email") = lower(i."email")
      AND j."accepted_at" IS NULL
      AND j."revoked_at" IS NULL
      AND (j."created_at" > i."created_at" OR (j."created_at" = i."created_at" AND j."id" > i."id"))
  );

-- Partial unique index: at most one pending invitation per organization + email
CREATE UNIQUE INDEX "org_invitations_one_pending_per_email" ON "org_invitations"("organization_id", lower("email")) WHERE "accepted_at" IS NULL AND "revoked_at" IS NULL;
