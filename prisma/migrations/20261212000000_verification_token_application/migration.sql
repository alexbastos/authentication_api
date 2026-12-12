-- AlterTable
ALTER TABLE "verification_tokens" ADD COLUMN     "application_id" VARCHAR(80);

-- CreateIndex
CREATE INDEX "verification_tokens_user_id_type_application_id_idx" ON "verification_tokens"("user_id", "type", "application_id");
