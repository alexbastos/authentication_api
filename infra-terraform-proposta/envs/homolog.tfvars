# Homologação: barato, uma AZ de NAT, sem Multi-AZ, sem proxy.
environment = "homolog"
region      = "us-east-2"

# Trava de conta: o Terraform recusa rodar com credenciais de outra conta.
allowed_account_ids = ["395212577266"]
azs                 = ["us-east-2a", "us-east-2b"]
vpc_cidr            = "10.20.0.0/16"
nat_per_az          = false

api_domain      = "api.homolog.exemplo.com.br"
certificate_arn = "arn:aws:acm:us-east-2:000000000000:certificate/SUBSTITUIR"
route53_zone_id = null

default_app_url      = "https://homolog.vetorthoplan.exemplo.com.br"
default_from_address = "no-reply@vetorthoplan.exemplo.com.br"

ses_domains = {
  "vetorthoplan.exemplo.com.br" = null
  "segundoapp.exemplo.com.br"   = null
}

applications = {
  vetorthoplan = {
    app_url      = "https://homolog.vetorthoplan.exemplo.com.br"
    product_name = "VetOrthoPlan"
    from_address = "no-reply@vetorthoplan.exemplo.com.br"
    products     = ["vetorthoplan"]
    cors_origins = ["https://homolog.vetorthoplan.exemplo.com.br"]
  }
  segundo-app = {
    app_url      = "https://homolog.segundoapp.exemplo.com.br"
    product_name = "Segundo App"
    from_address = "no-reply@segundoapp.exemplo.com.br"
    products     = ["segundo-app"]
    cors_origins = ["https://homolog.segundoapp.exemplo.com.br"]
  }
}

auth_image_tag = "SUBSTITUIR-git-sha"
auth_min_count = 1
auth_max_count = 2

# Versões dos documentos aceitos no onboarding (TERMS_VERSION / PRIVACY_VERSION).
terms_version   = "2026-12"
privacy_version = "2026-12"

# Produtos (AUTH_PRODUCTS, JSON). Todo produto citado em applications[*].products precisa existir aqui
# (a API não sobe caso contrário). A audiência de "vetorthoplan" deve ser igual a VETORTHOPLAN_AUDIENCE
# (padrão "vetorthoplan-api"); cada produto tem audiência própria e distinta.
auth_products             = "{\"vetorthoplan\":{\"audience\":\"vetorthoplan-api\",\"name\":\"VetOrthoPlan\",\"termsVersion\":\"2026-12\"},\"segundo-app\":{\"audience\":\"segundo-app-api\",\"name\":\"Segundo App\",\"termsVersion\":\"2026-12\"}}"
default_product_id        = "vetorthoplan"
product_entry_enforcement = "observe"

auth_extra_environment = {
  JWT_ISSUER = "https://api.homolog.exemplo.com.br"
}

auth_db = {
  instance_class = "db.t4g.micro"
  multi_az       = false
  enable_proxy   = false
  backup_days    = 3
}

redis = {
  node_type = "cache.t4g.micro"
  replicas  = 0
}

enable_billing    = false
billing_image_tag = "SUBSTITUIR-git-sha"
asaas_base_url    = "https://api-sandbox.asaas.com/v3" # sandbox do Asaas
billing_products = {
  vetorthoplan = {
    audience    = "vetorthoplan-api" # igual à audiência do produto em auth_products
    success_url = "https://app.homolog.exemplo.com.br/assinatura/sucesso"
    cancel_url  = "https://app.homolog.exemplo.com.br/assinatura/cancelada"
    expired_url = "https://app.homolog.exemplo.com.br/assinatura/expirada"
  }
}
deletion_protection    = false
enable_execute_command = true
log_retention_days     = 14
alarm_email            = null
