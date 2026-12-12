variable "project" {
  type    = string
  default = "plataforma"
}

variable "environment" {
  type = string
  validation {
    condition     = contains(["homolog", "prod"], var.environment)
    error_message = "environment deve ser homolog ou prod."
  }
}

variable "region" {
  type    = string
  default = "us-east-2"
}

variable "allowed_account_ids" {
  description = "Contas AWS em que esta stack pode rodar. O provider recusa qualquer outra (protege contra perfil/credencial errada)."
  type        = list(string)
  nullable    = false
  validation {
    condition     = length(var.allowed_account_ids) > 0 && alltrue([for id in var.allowed_account_ids : can(regex("^[0-9]{12}$", id))])
    error_message = "allowed_account_ids deve ter ao menos um ID de conta com 12 dígitos."
  }
}

variable "azs" {
  type = list(string)
}

variable "vpc_cidr" {
  type = string
}

variable "nat_per_az" {
  type = bool
}

variable "enable_interface_endpoints" {
  type    = bool
  default = true
}

# ─── Perfil de custo (homolog-lite) ──────────────────────────────────────
# Todos os padrões mantêm o comportamento de homolog/prod. Ver envs/homolog-lite.tfvars.
variable "enable_nat_gateway" {
  description = "false = sem NAT Gateway/EIP: tasks ECS em sub-redes públicas com IP público (RDS/Redis seguem privados)."
  type        = bool
  default     = true
}

variable "enable_waf" {
  description = "false = sem WAFv2 (Web ACL, associação e logs)."
  type        = bool
  default     = true

  validation {
    # Atrás do CloudFront o WAF regional do ALB só vê IPs do CloudFront: o rate limit bloquearia a própria borda.
    condition     = !(var.enable_waf && var.api_domain == null)
    error_message = "enable_waf exige api_domain (sem domínio a API fica atrás do CloudFront e o WAF do ALB não vê o IP real)."
  }
}

variable "redis_mode" {
  description = "managed = ElastiCache; sidecar = contêiner redis:7-alpine na task da auth-api (sem TLS, senha no Secrets Manager)."
  type        = string
  default     = "managed"
  validation {
    condition     = contains(["managed", "sidecar"], var.redis_mode)
    error_message = "redis_mode deve ser managed ou sidecar."
  }
}

variable "fargate_spot" {
  description = "true = serviços ECS com FARGATE_SPOT (peso 1; FARGATE base 0 peso 0). Tarefas podem ser interrompidas."
  type        = bool
  default     = false
}

variable "enable_flow_logs" {
  type    = bool
  default = true
}

variable "rds_performance_insights" {
  type    = bool
  default = true
}

variable "ecr_force_delete" {
  description = "true = destroy apaga repositórios ECR com imagens (somente homolog)."
  type        = bool
  default     = false
}

# ─── DNS / TLS ───────────────────────────────────────────────────────────
variable "api_domain" {
  description = "Domínio público da API (ex.: api.homolog.exemplo.com.br). null = sem domínio próprio: a API fica em https://<id>.cloudfront.net."
  type        = string
  default     = null
}

variable "certificate_arn" {
  description = "Certificado ACM do api_domain. Obrigatório com api_domain; deve ser null sem ele."
  type        = string
  default     = null

  validation {
    condition     = (var.api_domain == null) == (var.certificate_arn == null)
    error_message = "api_domain e certificate_arn andam juntos: ambos preenchidos (ALB com TLS) ou ambos null (CloudFront)."
  }
}

variable "route53_zone_id" {
  description = "Zona do api_domain. null = criar o registro DNS manualmente."
  type        = string
  default     = null

  validation {
    condition     = var.route53_zone_id == null || var.api_domain != null
    error_message = "route53_zone_id exige api_domain."
  }
}

# ─── Aplicações clientes (fonte única para SES, CORS e AUTH_APPLICATIONS) ─
variable "applications" {
  description = "Softwares clientes. sender_domain precisa estar em ses_domains."
  type = map(object({
    app_url      = string
    product_name = string
    from_address = string
    logo_url     = optional(string)
    products     = list(string)
    cors_origins = list(string)
  }))
}

variable "ses_domains" {
  description = "domínio remetente => route53_zone_id (ou null)."
  type        = map(string)
}

variable "default_app_url" {
  description = "APP_URL legado (clientes sem applicationId)."
  type        = string
}

variable "default_from_address" {
  type = string
}

# ─── Auth API ────────────────────────────────────────────────────────────
variable "auth_image_tag" {
  type = string
}

variable "auth_cpu" {
  type    = number
  default = 512
}

variable "auth_memory" {
  type    = number
  default = 1024
}

variable "auth_min_count" {
  type    = number
  default = 2
}

variable "auth_max_count" {
  type    = number
  default = 6
}

variable "terms_version" {
  description = "Versão dos Termos de Uso aceitos no onboarding (TERMS_VERSION; obrigatória em produção, gravada em user_consents.version)."
  type        = string
  validation {
    condition     = can(regex("^[A-Za-z0-9._-]{1,20}$", var.terms_version))
    error_message = "terms_version deve ter 1-20 caracteres [A-Za-z0-9._-]."
  }
}

variable "privacy_version" {
  description = "Versão da Política de Privacidade aceita no onboarding (PRIVACY_VERSION; obrigatória em produção, gravada em user_consents.version)."
  type        = string
  validation {
    condition     = can(regex("^[A-Za-z0-9._-]{1,20}$", var.privacy_version))
    error_message = "privacy_version deve ter 1-20 caracteres [A-Za-z0-9._-]."
  }
}

variable "auth_products" {
  description = "Registro de produtos (AUTH_PRODUCTS) como string JSON: {\"<id>\":{\"audience\":\"...\",\"name\":\"...\",\"termsVersion\":\"...\"}}. Vazio = produto único default_product_id."
  type        = string
  default     = ""
  validation {
    condition     = var.auth_products == "" || can(jsondecode(var.auth_products))
    error_message = "auth_products deve ser vazio ou JSON válido."
  }
}

variable "default_product_id" {
  description = "Produto padrão (DEFAULT_PRODUCT_ID); precisa existir em auth_products quando definido."
  type        = string
  default     = "vetorthoplan"
  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9._-]{0,79}$", var.default_product_id))
    error_message = "default_product_id deve casar com ^[a-z0-9][a-z0-9._-]{0,79}$."
  }
}

variable "product_entry_enforcement" {
  description = "PRODUCT_ENTRY_ENFORCEMENT: observe (somente registra chamadas legadas sem productId) ou enforce."
  type        = string
  default     = "observe"
  validation {
    condition     = contains(["observe", "enforce"], var.product_entry_enforcement)
    error_message = "product_entry_enforcement deve ser observe ou enforce."
  }
}

variable "auth_extra_environment" {
  description = "Variáveis não sensíveis adicionais (JWT_ISSUER, ...)."
  type        = map(string)
  default     = {}
}

variable "auth_db" {
  type = object({
    instance_class = string
    multi_az       = bool
    enable_proxy   = bool
    backup_days    = number
  })
}

variable "redis" {
  type = object({
    node_type = string
    replicas  = number
  })
}

# ─── Cobrança (E4) ───────────────────────────────────────────────────────
variable "enable_billing" {
  description = "Liga banco, fila, barramento e serviços de cobrança. Manter false até a E4."
  type        = bool
  default     = false
}

variable "billing_image_tag" {
  type    = string
  default = "0.0.0"
}

variable "billing_db" {
  type = object({
    instance_class = string
    multi_az       = bool
    enable_proxy   = bool
    backup_days    = number
  })
  default = {
    instance_class = "db.t4g.micro"
    multi_az       = false
    enable_proxy   = false
    backup_days    = 7
  }
}

variable "billing_products" {
  description = "BILLING_PRODUCTS: por produto, audiência do token do usuário e URLs de retorno do checkout (https)."
  type = map(object({
    audience    = string
    success_url = string
    cancel_url  = string
    expired_url = string
  }))
  default = {}
  validation {
    condition = alltrue([for p in values(var.billing_products) :
      startswith(p.success_url, "https://") && startswith(p.cancel_url, "https://") && startswith(p.expired_url, "https://")
    ])
    error_message = "success_url, cancel_url e expired_url de billing_products devem começar com https://."
  }
}

variable "asaas_base_url" {
  description = "ASAAS_BASE_URL: produção ou sandbox do Asaas (allowlist da billing_api)."
  type        = string
  default     = "https://api-sandbox.asaas.com/v3"
  validation {
    condition = contains([
      "https://api.asaas.com/v3",
      "https://api-sandbox.asaas.com/v3",
      "https://sandbox.asaas.com/api/v3",
    ], var.asaas_base_url)
    error_message = "asaas_base_url deve ser uma das URLs permitidas do Asaas (produção ou sandbox)."
  }
}

variable "billing_checkout_enabled" {
  description = "CHECKOUT_ENABLED: false pausa novas vendas (503 SALES_PAUSED); webhook, worker e conciliação continuam."
  type        = bool
  default     = true
}

variable "billing_api_min_count" {
  type    = number
  default = 2
}

variable "billing_api_max_count" {
  type    = number
  default = 4
}

variable "billing_worker_max_count" {
  type    = number
  default = 4
}

variable "payment_webhook_allowed_cidrs" {
  type    = list(string)
  default = []

  validation {
    condition     = length(var.payment_webhook_allowed_cidrs) == 0 || var.api_domain != null
    error_message = "A allowlist do webhook exige api_domain (atrás do CloudFront o ALB não vê o IP do Asaas)."
  }
}

# ─── Proteção e operação ─────────────────────────────────────────────────
variable "deletion_protection" {
  type = bool
}

variable "auth_rate_limit_per_5min" {
  type    = number
  default = 300
}

variable "global_rate_limit_per_5min" {
  type    = number
  default = 3000
}

variable "alarm_email" {
  type    = string
  default = null
}

variable "log_retention_days" {
  type    = number
  default = 30
}

variable "enable_execute_command" {
  description = "ECS Exec para depuração. Desligado em produção."
  type        = bool
  default     = false
}
