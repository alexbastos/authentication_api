locals {
  name = "${var.project}-${var.environment}"

  # Formato esperado por AUTH_APPLICATIONS (Tarefa 1 do plano E1).
  auth_applications_json = jsonencode({
    for id, a in var.applications : id => merge(
      {
        appUrl      = a.app_url
        productName = a.product_name
        fromAddress = a.from_address
        products    = a.products
      },
      a.logo_url != null ? { logoUrl = a.logo_url } : {}
    )
  })

  auth_image_repo    = module.ecr.repository_urls["${var.project}/auth-api"]
  auth_migrator_tag  = "${var.auth_image_tag}-migrator"
  auth_migrator_name = "${local.auth_image_repo}:${local.auth_migrator_tag}"

  redis_managed = var.redis_mode == "managed"

  # Sem NAT as tasks ficam nas sub-redes públicas (precisam de IP público para ECR/Asaas).
  task_subnet_ids   = module.network.task_subnet_ids
  task_public_ip    = module.network.task_assign_public_ip
  capacity_strategy = var.fargate_spot ? [{ capacity_provider = "FARGATE", weight = 0, base = 0 }, { capacity_provider = "FARGATE_SPOT", weight = 1, base = 0 }] : []

  # Redis sidecar: sem TLS (loopback) e senha vinda do Secrets Manager. REQUIRE_DATASTORE_TLS continua true:
  # env.ts isenta de TLS só o Redis em loopback (127.0.0.1/::1/localhost) e segue exigindo sslmode=require no Postgres.
  redis_sidecar = [{
    name                 = "redis"
    image                = "redis:7-alpine"
    command              = ["sh", "-c", "exec redis-server --requirepass \"$REDIS_PASSWORD\" --save '' --appendonly no --bind 127.0.0.1"]
    secrets              = { REDIS_PASSWORD = try(aws_secretsmanager_secret.redis_sidecar[0].arn, "") }
    health_check_command = ["CMD-SHELL", "REDISCLI_AUTH=\"$REDIS_PASSWORD\" redis-cli ping | grep -q PONG"]
  }]

  auth_environment = merge({
    NODE_ENV              = "production"
    PORT                  = "3000"
    TRUST_PROXY           = "true"
    TRUSTED_PROXY_CIDRS   = join(",", module.network.public_subnet_cidrs)
    REDIS_HOST            = local.redis_managed ? module.redis[0].primary_endpoint : "127.0.0.1"
    REDIS_PORT            = "6379"
    REDIS_TLS             = local.redis_managed ? "true" : "false"
    REQUIRE_DATASTORE_TLS = "true"
    JWT_ISSUER            = local.auth_issuer
    EMAIL_PROVIDER        = "ses"
    AWS_REGION            = var.region
    SES_CONFIGURATION_SET = module.ses.configuration_set_name
    EMAIL_FROM_ADDRESS    = var.default_from_address
    APP_URL               = var.default_app_url
    AUTH_APPLICATIONS     = local.auth_applications_json
    CORS_ORIGIN           = join(",", local.cors_origins)
    S3_AVATAR_BUCKET      = aws_s3_bucket.avatars.bucket
    TERMS_VERSION         = var.terms_version
    PRIVACY_VERSION       = var.privacy_version
    }, {
    DEFAULT_PRODUCT_ID        = var.default_product_id
    PRODUCT_ENTRY_ENFORCEMENT = var.product_entry_enforcement
  }, var.auth_products == "" ? {} : { AUTH_PRODUCTS = var.auth_products }, var.auth_extra_environment)

  # Menor privilégio: a task de migração só recebe a DATABASE_URL.
  auth_migration_secrets = { DATABASE_URL = aws_secretsmanager_secret.auth["database-url"].arn }
  auth_secrets = {
    DATABASE_URL         = aws_secretsmanager_secret.auth["database-url"].arn
    REDIS_PASSWORD       = local.redis_managed ? module.redis[0].auth_secret_arn : aws_secretsmanager_secret.redis_sidecar[0].arn
    JWT_PRIVATE_KEY      = aws_secretsmanager_secret.auth["jwt-private-key"].arn
    JWT_PUBLIC_KEY       = aws_secretsmanager_secret.auth["jwt-public-key"].arn
    DATA_ENCRYPTION_KEY  = aws_secretsmanager_secret.auth["data-encryption-key"].arn
    GOOGLE_CLIENT_SECRET = aws_secretsmanager_secret.auth["google-client-secret"].arn
  }

  cors_origins = distinct(flatten([for a in values(var.applications) : a.cors_origins]))

  # Sem domínio próprio, a URL pública é a do CloudFront (cdn.tf).
  use_cloudfront = var.api_domain == null
  api_host       = local.use_cloudfront ? aws_cloudfront_distribution.api[0].domain_name : var.api_domain
  api_base_url   = "https://${local.api_host}"
  # Mesmo valor nos dois lados: JWT_ISSUER da auth e AUTH_ISSUER da cobrança. Padrão: a URL pública da API.
  auth_issuer = lookup(var.auth_extra_environment, "JWT_ISSUER", local.api_base_url)

  alb_host_headers  = local.use_cloudfront ? [] : [var.api_domain]
  alb_origin_header = local.use_cloudfront ? { name = "X-Origin-Verify", value = random_password.origin_verify[0].result } : null
}

data "aws_caller_identity" "current" {}

# ─── Rede ────────────────────────────────────────────────────────────────
module "network" {
  source                     = "../modules/network"
  name                       = local.name
  region                     = var.region
  cidr                       = var.vpc_cidr
  azs                        = var.azs
  nat_per_az                 = var.nat_per_az
  enable_interface_endpoints = var.enable_interface_endpoints
  enable_nat_gateway         = var.enable_nat_gateway
  enable_flow_logs           = var.enable_flow_logs
}

# ─── Imagens ─────────────────────────────────────────────────────────────
module "ecr" {
  source       = "../modules/ecr"
  repositories = ["${var.project}/auth-api", "${var.project}/billing-api"]
  # Cada versão publica 2 imagens (runtime + -migrator): dobra a retenção para manter a janela de rollback.
  keep_images  = 60
  force_delete = var.ecr_force_delete
}

# ─── Borda ───────────────────────────────────────────────────────────────
module "edge" {
  source                     = "../modules/alb-waf"
  name                       = local.name
  vpc_id                     = module.network.vpc_id
  vpc_cidr                   = module.network.vpc_cidr
  public_subnet_ids          = module.network.public_subnet_ids
  certificate_arn            = var.certificate_arn
  deletion_protection        = var.deletion_protection
  auth_rate_limit_per_5min   = var.auth_rate_limit_per_5min
  global_rate_limit_per_5min = var.global_rate_limit_per_5min
  webhook_allowed_cidrs      = var.payment_webhook_allowed_cidrs
  log_retention_days         = var.log_retention_days
  enable_waf                 = var.enable_waf
}

resource "aws_route53_record" "api" {
  count   = var.route53_zone_id != null ? 1 : 0
  zone_id = var.route53_zone_id
  name    = var.api_domain
  type    = "A"
  alias {
    name                   = module.edge.alb_dns_name
    zone_id                = module.edge.alb_zone_id
    evaluate_target_health = true
  }
}

# ─── Cluster ─────────────────────────────────────────────────────────────
resource "aws_ecs_cluster" "this" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enhanced"
  }
}

resource "aws_ecs_cluster_capacity_providers" "this" {
  cluster_name       = aws_ecs_cluster.this.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]
  default_capacity_provider_strategy {
    capacity_provider = var.fargate_spot ? "FARGATE_SPOT" : "FARGATE"
    weight            = 1
  }
}

# Security groups dos serviços ficam aqui para quebrar o ciclo serviço <-> dados.
resource "aws_security_group" "auth_api" {
  name        = "${local.name}-auth-api"
  description = "Tasks auth-api"
  vpc_id      = module.network.vpc_id
}

# ─── Dados da identidade ─────────────────────────────────────────────────
module "auth_db" {
  source                       = "../modules/rds-postgres"
  name                         = "${local.name}-auth"
  vpc_id                       = module.network.vpc_id
  subnet_ids                   = module.network.data_subnet_ids
  database_name                = "authentication"
  instance_class               = var.auth_db.instance_class
  multi_az                     = var.auth_db.multi_az
  enable_proxy                 = var.auth_db.enable_proxy
  backup_retention_days        = var.auth_db.backup_days
  deletion_protection          = var.deletion_protection
  performance_insights_enabled = var.rds_performance_insights
  allowed_security_group_ids   = { auth-api = aws_security_group.auth_api.id }
}

module "redis" {
  source                     = "../modules/redis"
  count                      = local.redis_managed ? 1 : 0
  name                       = local.name
  vpc_id                     = module.network.vpc_id
  subnet_ids                 = module.network.data_subnet_ids
  node_type                  = var.redis.node_type
  replicas                   = var.redis.replicas
  allowed_security_group_ids = { auth-api = aws_security_group.auth_api.id }
}

# Redis sidecar (redis_mode = "sidecar"): senha gerada aqui e guardada no Secrets Manager (a task a lê na execution role).
resource "random_password" "redis_sidecar" {
  count   = local.redis_managed ? 0 : 1
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "redis_sidecar" {
  count                   = local.redis_managed ? 0 : 1
  name                    = "${local.name}/redis-sidecar-auth"
  recovery_window_in_days = var.deletion_protection ? 30 : 0
}

resource "aws_secretsmanager_secret_version" "redis_sidecar" {
  count         = local.redis_managed ? 0 : 1
  secret_id     = aws_secretsmanager_secret.redis_sidecar[0].id
  secret_string = random_password.redis_sidecar[0].result
}

module "ses" {
  source  = "../modules/ses"
  name    = local.name
  domains = var.ses_domains
}

resource "aws_s3_bucket" "avatars" {
  bucket = "${local.name}-avatars-${data.aws_caller_identity.current.account_id}"
  # Sem proteção (homolog/homolog-lite), o destroy apaga os objetos; em prod o bucket só sai vazio.
  force_destroy = !var.deletion_protection
}

resource "aws_s3_bucket_public_access_block" "avatars" {
  bucket                  = aws_s3_bucket.avatars.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "avatars" {
  bucket = aws_s3_bucket.avatars.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_ownership_controls" "avatars" {
  bucket = aws_s3_bucket.avatars.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_cors_configuration" "avatars" {
  bucket = aws_s3_bucket.avatars.id
  cors_rule {
    allowed_methods = ["GET", "PUT"]
    allowed_origins = local.cors_origins
    allowed_headers = ["*"]
    max_age_seconds = 3000
  }
}

# ─── Auth API ────────────────────────────────────────────────────────────
module "auth_api" {
  source                 = "../modules/ecs-service"
  name                   = "auth-api"
  cluster_name           = aws_ecs_cluster.this.name
  cluster_arn            = aws_ecs_cluster.this.arn
  vpc_id                 = module.network.vpc_id
  subnet_ids             = local.task_subnet_ids
  assign_public_ip       = local.task_public_ip
  security_group_id      = aws_security_group.auth_api.id
  image                  = "${local.auth_image_repo}:${var.auth_image_tag}"
  migration_image        = local.auth_migrator_name
  cpu                    = var.auth_cpu
  memory                 = var.auth_memory
  min_count              = var.auth_min_count
  max_count              = var.auth_max_count
  command                = ["node", "dist/server.js"]
  migration_command      = ["npx", "--no", "prisma", "migrate", "deploy"]
  container_port         = 3000
  health_check_path      = "/health/authentication_api"
  attach_to_alb          = true
  listener_arn           = module.edge.listener_arn
  listener_priority      = 100
  path_patterns          = ["/authentication_api/*", "/health/authentication_api", "/oauth/*"]
  host_headers           = local.alb_host_headers
  required_http_header   = local.alb_origin_header
  alb_security_group_id  = module.edge.security_group_id
  enable_execute_command = var.enable_execute_command
  log_retention_days     = var.log_retention_days

  capacity_provider_strategy = local.capacity_strategy
  sidecar_containers         = local.redis_managed ? [] : local.redis_sidecar

  environment       = local.auth_environment
  secrets           = local.auth_secrets
  migration_secrets = local.auth_migration_secrets

  attach_task_policy = true

  task_policy_json = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "SendAccountEmails"
        Effect   = "Allow"
        Action   = ["ses:SendEmail", "ses:SendRawEmail"]
        Resource = concat(module.ses.identity_arns, [module.ses.configuration_set_arn])
      },
      {
        Sid      = "Avatars"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = "${aws_s3_bucket.avatars.arn}/*"
      }
    ]
  })
}
