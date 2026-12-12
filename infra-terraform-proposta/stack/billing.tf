# Serviço de cobrança (E4). Banco, segredos e permissões SEPARADOS da identidade.
# Tudo aqui só existe com enable_billing = true.

locals {
  billing = var.enable_billing ? 1 : 0
}

resource "aws_security_group" "billing_api" {
  count       = local.billing
  name        = "${local.name}-billing-api"
  description = "Tasks billing-api"
  vpc_id      = module.network.vpc_id
}

resource "aws_security_group" "billing_worker" {
  count       = local.billing
  name        = "${local.name}-billing-worker"
  description = "Tasks billing-worker"
  vpc_id      = module.network.vpc_id
}

module "billing_db" {
  source                = "../modules/rds-postgres"
  count                 = local.billing
  name                  = "${local.name}-billing"
  vpc_id                = module.network.vpc_id
  subnet_ids            = module.network.data_subnet_ids
  database_name         = "billing"
  instance_class        = var.billing_db.instance_class
  multi_az              = var.billing_db.multi_az
  enable_proxy          = var.billing_db.enable_proxy
  backup_retention_days = var.billing_db.backup_days
  deletion_protection   = var.deletion_protection

  performance_insights_enabled = var.rds_performance_insights
  # Registros financeiros: retenção de backup maior em produção via billing_db.backup_days.
  allowed_security_group_ids = {
    billing-api    = aws_security_group.billing_api[0].id
    billing-worker = aws_security_group.billing_worker[0].id
  }
}

module "billing_messaging" {
  source = "../modules/billing-messaging"
  count  = local.billing
  name   = local.name
}

locals {
  # Mesmo valor que a auth-api usa em JWT_ISSUER (vem de auth_extra_environment; padrão da auth: "authentication-api").
  auth_issuer = lookup(var.auth_extra_environment, "JWT_ISSUER", "authentication-api")

  # Porta em que a billing_api escuta (PORT da app; EXPOSE 3100 no Dockerfile).
  billing_api_port = 3100

  billing_common_env = var.enable_billing ? {
    NODE_ENV      = "production"
    PORT          = tostring(local.billing_api_port)
    AWS_REGION    = var.region
    AUTH_JWKS_URL = "https://${var.api_domain}/authentication_api/api/v1/auth/.well-known/jwks.json"
    AUTH_ISSUER   = local.auth_issuer
    # Atrás do ALB: confiar só no salto do ALB em X-Forwarded-For (IP real nos limites de taxa).
    TRUST_PROXY = "1"
    # Uso na E5 (client_credentials); a billing_api da E4 não lê AUTH_TOKEN_URL nem AUTH_CLIENT_SECRET.
    AUTH_TOKEN_URL     = "https://${var.api_domain}/oauth/token"
    BILLING_AUDIENCE   = "billing-api"
    BILLING_PRODUCTS   = jsonencode({ for id, p in var.billing_products : id => { audience = p.audience, successUrl = p.success_url, cancelUrl = p.cancel_url, expiredUrl = p.expired_url } })
    ALLOWED_PRODUCTS   = join(",", distinct(flatten([for a in values(var.applications) : a.products])))
    ASAAS_BASE_URL     = var.asaas_base_url
    QUEUE_DRIVER       = "sqs"
    WEBHOOK_QUEUE_URL  = module.billing_messaging[0].webhook_queue_url
    EVENTS_DRIVER      = "eventbridge"
    COMMERCE_EVENT_BUS = module.billing_messaging[0].event_bus_name
    EVENT_SOURCE       = "billing-api"
    CHECKOUT_ENABLED   = tostring(var.billing_checkout_enabled)
  } : {}

  billing_secrets = var.enable_billing ? {
    DATABASE_URL        = aws_secretsmanager_secret.billing["database-url"].arn
    ASAAS_API_KEY       = aws_secretsmanager_secret.billing["asaas-api-key"].arn
    ASAAS_WEBHOOK_TOKEN = aws_secretsmanager_secret.billing["asaas-webhook-token"].arn
    # Uso na E5 (client_credentials); a billing_api da E4 não lê este segredo.
    AUTH_CLIENT_SECRET = aws_secretsmanager_secret.billing["auth-client-secret"].arn
  } : {}

  # Worker + conciliação (mesma task definition). A conciliação também ENFILEIRA
  # (reenfileira webhooks parados e grava webhooks sintéticos -> fila): precisa de sqs:SendMessage.
  # (for sobre o módulo com count: lista vazia sem cobrança, sem condicional de tipos mistos.)
  billing_worker_policy_statements = flatten([for m in module.billing_messaging : [
    {
      Effect   = "Allow"
      Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:ChangeMessageVisibility", "sqs:GetQueueAttributes", "sqs:SendMessage"]
      Resource = m.webhook_queue_arn
    },
    {
      Effect   = "Allow"
      Action   = ["events:PutEvents"]
      Resource = m.event_bus_arn
    }
  ]])

  # Conciliação a cada 15 minutos: libera checkouts abandonados e recupera pagamentos sem webhook.
  billing_reconcile_schedule = "rate(15 minutes)"
}

module "billing_api" {
  source                 = "../modules/ecs-service"
  count                  = local.billing
  name                   = "billing-api"
  cluster_name           = aws_ecs_cluster.this.name
  cluster_arn            = aws_ecs_cluster.this.arn
  vpc_id                 = module.network.vpc_id
  subnet_ids             = local.task_subnet_ids
  assign_public_ip       = local.task_public_ip
  security_group_id      = aws_security_group.billing_api[0].id
  image                  = "${module.ecr.repository_urls["${var.project}/billing-api"]}:${var.billing_image_tag}"
  command                = ["node", "dist/server.js"]
  migration_image        = "${module.ecr.repository_urls["${var.project}/billing-api"]}:${var.billing_image_tag}-migrator"
  migration_command      = ["npx", "--no", "prisma", "migrate", "deploy"]
  container_port         = local.billing_api_port
  health_check_path      = "/health/billing_api"
  attach_to_alb          = true
  listener_arn           = module.edge.https_listener_arn
  listener_priority      = 200
  path_patterns          = ["/billing_api/*", "/health/billing_api"]
  host_headers           = [var.api_domain]
  alb_security_group_id  = module.edge.security_group_id
  min_count              = var.billing_api_min_count
  max_count              = var.billing_api_max_count
  enable_execute_command = var.enable_execute_command
  log_retention_days     = var.log_retention_days

  capacity_provider_strategy = local.capacity_strategy

  environment       = local.billing_common_env
  secrets           = local.billing_secrets
  migration_secrets = var.enable_billing ? { DATABASE_URL = local.billing_secrets["DATABASE_URL"] } : {}

  # A API só PUBLICA na fila (webhook persistido -> fila). Não consome nem publica eventos.
  attach_task_policy = true
  task_policy_json = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["sqs:SendMessage"]
      Resource = module.billing_messaging[0].webhook_queue_arn
    }]
  })
}

module "billing_worker" {
  source                  = "../modules/ecs-service"
  count                   = local.billing
  name                    = "billing-worker"
  cluster_name            = aws_ecs_cluster.this.name
  cluster_arn             = aws_ecs_cluster.this.arn
  vpc_id                  = module.network.vpc_id
  subnet_ids              = local.task_subnet_ids
  assign_public_ip        = local.task_public_ip
  security_group_id       = aws_security_group.billing_worker[0].id
  image                   = "${module.ecr.repository_urls["${var.project}/billing-api"]}:${var.billing_image_tag}"
  command                 = ["node", "dist/worker.js"]
  cpu                     = 256
  memory                  = 512
  min_count               = 1
  max_count               = var.billing_worker_max_count
  scale_on_queue_name     = module.billing_messaging[0].webhook_queue_name
  queue_messages_per_task = 100
  enable_execute_command  = var.enable_execute_command
  log_retention_days      = var.log_retention_days
  environment             = local.billing_common_env

  capacity_provider_strategy = local.capacity_strategy
  secrets                    = local.billing_secrets

  attach_task_policy = true

  task_policy_json = jsonencode({
    Version   = "2012-10-17"
    Statement = local.billing_worker_policy_statements
  })
}

# Conciliação periódica com o Asaas (a cada 15 minutos). Reusa a task definition (e a role) do worker.
# Execuções sobrepostas são seguras: a conciliação é idempotente e trava cada linha que altera.
resource "aws_iam_role" "scheduler" {
  count = local.billing
  name  = "${local.name}-billing-scheduler"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "scheduler.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy" "scheduler" {
  count = local.billing
  role  = aws_iam_role.scheduler[0].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["ecs:RunTask"], Resource = module.billing_worker[0].task_definition_arn },
      { Effect = "Allow", Action = ["iam:PassRole"], Resource = [module.billing_worker[0].execution_role_arn, module.billing_worker[0].task_role_arn] }
    ]
  })
}

resource "aws_scheduler_schedule" "reconcile" {
  count               = local.billing
  name                = "${local.name}-billing-reconcile"
  schedule_expression = local.billing_reconcile_schedule
  flexible_time_window {
    mode = "OFF"
  }
  target {
    arn      = aws_ecs_cluster.this.arn
    role_arn = aws_iam_role.scheduler[0].arn
    ecs_parameters {
      task_definition_arn = module.billing_worker[0].task_definition_arn
      launch_type         = "FARGATE"
      network_configuration {
        subnets          = local.task_subnet_ids
        security_groups  = [aws_security_group.billing_worker[0].id]
        assign_public_ip = local.task_public_ip
      }
    }
    input = jsonencode({
      containerOverrides = [{ name = "billing-worker", command = ["node", "dist/reconcile.js"] }]
    })
  }
}
