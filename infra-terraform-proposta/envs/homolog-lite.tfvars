# Homologação ECONÔMICA (homolog-lite): sem NAT, sem WAF, Redis como sidecar, Fargate Spot, 1 tarefa por serviço.
# Para spikes sob demanda (apply -> testar -> destroy). NÃO usar para dados reais. Ver README (homolog vs homolog-lite).
environment = "homolog"
region      = "us-east-2"

# Trava de conta: o Terraform recusa rodar com credenciais de outra conta.
allowed_account_ids = ["395212577266"]
azs                 = ["us-east-2a", "us-east-2b"]
vpc_cidr            = "10.20.0.0/16"
nat_per_az          = false

# Sem domínio próprio: a API fica em https://<id>.cloudfront.net (output api_base_url); ALB só HTTP atrás do CloudFront.
# JWT_ISSUER, AUTH_JWKS_URL e AUTH_TOKEN_URL derivam dessa URL. Para usar domínio: api_domain + certificate_arn.
api_domain      = null
certificate_arn = null
route53_zone_id = null

# Frontends rodando localmente. https é exigido pela auth e pela cobrança com NODE_ENV=production,
# então o dev server precisa de HTTPS (Vite: @vitejs/plugin-basic-ssl ou mkcert).
default_app_url      = "https://localhost:5173"
default_from_address = "no-reply@homolog.invalid"

# Sem domínio, nenhuma identidade SES: fluxos que enviam e-mail (verificação, reset) falham na homologação.
# Para habilitar, verificar um e-mail ou domínio no SES e ajustar from_address.
ses_domains = {}

applications = {
  vetorthoplan = {
    app_url      = "https://localhost:5173"
    product_name = "VetOrthoPlan"
    from_address = "no-reply@homolog.invalid"
    products     = ["vetorthoplan"]
    cors_origins = ["https://localhost:5173"]
  }
  segundo-app = {
    app_url      = "https://localhost:5174"
    product_name = "Segundo App"
    from_address = "no-reply@homolog.invalid"
    products     = ["segundo-app"]
    cors_origins = ["https://localhost:5174"]
  }
}

auth_image_tag = "SUBSTITUIR-git-sha"
auth_min_count = 1
auth_max_count = 1

# Versões dos documentos aceitos no onboarding (TERMS_VERSION / PRIVACY_VERSION).
terms_version   = "2026-12"
privacy_version = "2026-12"

# Produtos (AUTH_PRODUCTS, JSON). Todo produto citado em applications[*].products precisa existir aqui
# (a API não sobe caso contrário). A audiência de "vetorthoplan" deve ser igual a VETORTHOPLAN_AUDIENCE
# (padrão "vetorthoplan-api"); cada produto tem audiência própria e distinta.
auth_products             = "{\"vetorthoplan\":{\"audience\":\"vetorthoplan-api\",\"name\":\"VetOrthoPlan\",\"termsVersion\":\"2026-12\"},\"segundo-app\":{\"audience\":\"segundo-app-api\",\"name\":\"Segundo App\",\"termsVersion\":\"2026-12\"}}"
default_product_id        = "vetorthoplan"
product_entry_enforcement = "observe"

auth_extra_environment = {}

auth_db = {
  instance_class = "db.t4g.micro"
  multi_az       = false
  enable_proxy   = false
  backup_days    = 1
}

redis = {
  node_type = "cache.t4g.micro"
  replicas  = 0
}

enable_billing           = true
billing_image_tag        = "SUBSTITUIR-git-sha"
billing_checkout_enabled = false                              # novas vendas pausadas (503 SALES_PAUSED) até o spike liberar
asaas_base_url           = "https://api-sandbox.asaas.com/v3" # sandbox do Asaas
billing_products = {
  vetorthoplan = {
    audience    = "vetorthoplan-api" # igual à audiência do produto em auth_products
    success_url = "https://localhost:5173/assinatura/sucesso"
    cancel_url  = "https://localhost:5173/assinatura/cancelada"
    expired_url = "https://localhost:5173/assinatura/expirada"
  }
}
deletion_protection    = false
enable_execute_command = true
log_retention_days     = 3
alarm_email            = null

# ─── Perfil econômico ────────────────────────────────────────────────────
enable_nat_gateway         = false # tarefas em sub-redes públicas com IP público (RDS e dados seguem privados)
enable_interface_endpoints = false
enable_waf                 = false
redis_mode                 = "sidecar" # redis:7-alpine na task da auth, sem ElastiCache
fargate_spot               = true
enable_flow_logs           = false
rds_performance_insights   = false
ecr_force_delete           = true

# 1 tarefa por serviço de cobrança (padrão: API 2-4, worker 1-4).
billing_api_min_count    = 1
billing_api_max_count    = 1
billing_worker_max_count = 1
