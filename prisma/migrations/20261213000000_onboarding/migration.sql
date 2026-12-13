-- CreateEnum
CREATE TYPE "OrganizationType" AS ENUM ('INDIVIDUAL', 'ORGANIZATION');

-- CreateEnum
CREATE TYPE "OrganizationPlan" AS ENUM ('STARTER', 'PRO', 'ENTERPRISE');

-- CreateEnum
CREATE TYPE "ConsentKind" AS ENUM ('TERMS', 'PRIVACY', 'MARKETING');

-- AlterTable
ALTER TABLE "organization_members" ADD COLUMN     "job_title" VARCHAR(40);

-- AlterTable
ALTER TABLE "organizations" ADD COLUMN     "owner_user_id" TEXT,
ADD COLUMN     "plan" "OrganizationPlan" NOT NULL DEFAULT 'STARTER',
ADD COLUMN     "team_size" VARCHAR(20),
ADD COLUMN     "type" "OrganizationType" NOT NULL DEFAULT 'ORGANIZATION';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "occupation" VARCHAR(40),
ADD COLUMN     "onboarding_completed_at" TIMESTAMP(3),
ADD COLUMN     "referral_source" VARCHAR(200);

-- CreateTable
CREATE TABLE "user_consents" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "kind" "ConsentKind" NOT NULL,
    "version" VARCHAR(20) NOT NULL,
    "granted" BOOLEAN NOT NULL,
    "scope" VARCHAR(80),
    "ip_address" VARCHAR(45),
    "user_agent" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_consents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_consents_user_id_kind_created_at_idx" ON "user_consents"("user_id", "kind", "created_at");

-- AddForeignKey
ALTER TABLE "user_consents" ADD CONSTRAINT "user_consents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Partial unique index: at most one INDIVIDUAL organization per owner
CREATE UNIQUE INDEX "organizations_one_individual_per_owner" ON "organizations"("owner_user_id") WHERE "type" = 'INDIVIDUAL';
