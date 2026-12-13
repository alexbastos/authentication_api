-- AlterTable
ALTER TABLE "client_apps" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "application_configs" (
    "application_id" VARCHAR(80) NOT NULL,
    "client_app_id" TEXT,
    "app_url" VARCHAR(2048) NOT NULL,
    "product_name" VARCHAR(100) NOT NULL,
    "from_address" VARCHAR(254) NOT NULL,
    "logo_url" VARCHAR(2048),
    "products" TEXT[],
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" VARCHAR(100) NOT NULL,

    CONSTRAINT "application_configs_pkey" PRIMARY KEY ("application_id")
);

-- CreateTable
CREATE TABLE "product_configs" (
    "product_id" VARCHAR(80) NOT NULL,
    "audience" VARCHAR(255) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "terms_version" VARCHAR(20),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by" VARCHAR(100) NOT NULL,

    CONSTRAINT "product_configs_pkey" PRIMARY KEY ("product_id")
);

-- CreateTable
CREATE TABLE "admin_audit_events" (
    "id" TEXT NOT NULL,
    "actor_id" VARCHAR(100) NOT NULL,
    "action" VARCHAR(50) NOT NULL,
    "target_type" VARCHAR(30) NOT NULL,
    "target_id" VARCHAR(100) NOT NULL,
    "changes" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_events_pkey" PRIMARY KEY ("id")
);


-- CreateIndex
CREATE UNIQUE INDEX "application_configs_client_app_id_key" ON "application_configs"("client_app_id");

-- CreateIndex
CREATE INDEX "admin_audit_events_target_type_target_id_created_at_idx" ON "admin_audit_events"("target_type", "target_id", "created_at");


-- AddForeignKey
ALTER TABLE "application_configs" ADD CONSTRAINT "application_configs_client_app_id_fkey" FOREIGN KEY ("client_app_id") REFERENCES "client_apps"("id") ON DELETE SET NULL ON UPDATE CASCADE;
