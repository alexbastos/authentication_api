# Produção: NAT por AZ, Multi-AZ, RDS Proxy, Redis com réplica, proteção contra exclusão.
environment = "prod"
region      = "us-east-2"

# Trava de conta: o Terraform recusa rodar com credenciais de outra conta.
allowed_account_ids = ["395212577266"]
azs                 = ["us-east-2a", "us-east-2b", "us-east-2c"]
vpc_cidr            = "10.30.0.0/16"
nat_per_az          = true

api_domain      = "api.exemplo.com.br"
certificate_arn = "arn:aws:acm:us-east-2:000000000000:certificate/SUBSTITUIR"
route53_zone_id = null

default_app_url      = "https://app.vetorthoplan.exemplo.com.br"
default_from_address = "no-reply@vetorthoplan.exemplo.com.br"

ses_domains = {
  "vetorthoplan.exemplo.com.br" = null
}

applications = {
  vetorthoplan = {
    app_url      = "https://app.vetorthoplan.exemplo.com.br"
    product_name = "VetOrthoPlan"
    from_address = "no-reply@vetorthoplan.exemplo.com.br"
    products     = ["vetorthoplan"]
    cors_origins = ["https://app.vetorthoplan.exemplo.com.br"]
  }
}

auth_image_tag = "SUBSTITUIR-git-sha"
auth_cpu       = 1024
auth_memory    = 2048
auth_min_count = 2
auth_max_count = 8

# Versões dos documentos aceitos no onboarding (TERMS_VERSION / PRIVACY_VERSION).
terms_version   = "2026-12"
privacy_version = "2026-12"

# Produtos (AUTH_PRODUCTS, JSON). Vazio = produto único "vetorthoplan". Se definido, a audiência de
# "vetorthoplan" deve ser igual a VETORTHOPLAN_AUDIENCE (padrão "vetorthoplan-api") e todo produto citado
# em applications[*].products precisa existir aqui.
# auth_products = "{\"vetorthoplan\":{\"audience\":\"vetorthoplan-api\",\"name\":\"VetOrthoPlan\",\"termsVersion\":\"2026-12\"}}"
default_product_id        = "vetorthoplan"
product_entry_enforcement = "observe"

auth_extra_environment = {
  JWT_ISSUER = "https://api.exemplo.com.br"
}

auth_db = {
  instance_class = "db.t4g.medium"
  multi_az       = true
  enable_proxy   = true
  backup_days    = 14
}

redis = {
  node_type = "cache.t4g.small"
  replicas  = 1
}

enable_billing    = false
billing_image_tag = "SUBSTITUIR-git-sha"
asaas_base_url    = "https://api.asaas.com/v3" # produção do Asaas
billing_products = {
  vetorthoplan = {
    audience    = "vetorthoplan-api" # igual à audiência do produto em auth_products
    success_url = "https://app.exemplo.com.br/assinatura/sucesso"
    cancel_url  = "https://app.exemplo.com.br/assinatura/cancelada"
    expired_url = "https://app.exemplo.com.br/assinatura/expirada"
  }
}
billing_db = {
  instance_class = "db.t4g.medium"
  multi_az       = true
  enable_proxy   = false
  backup_days    = 35
}
payment_webhook_allowed_cidrs = [] # preencher com os IPs oficiais do Asaas

deletion_protection    = true
enable_execute_command = false
log_retention_days     = 90
alarm_email            = "SUBSTITUIR@exemplo.com.br"
