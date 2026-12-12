variable "name" {
  type = string
}

variable "vpc_id" {
  type = string
}

variable "vpc_cidr" {
  type = string
}

variable "public_subnet_ids" {
  type = list(string)
}

variable "certificate_arn" {
  description = "Certificado ACM do domínio da API (mesma região do ALB). null = ALB só HTTP, atrás do CloudFront."
  type        = string
  default     = null
}

variable "deletion_protection" {
  type    = bool
  default = true
}

variable "auth_rate_limit_per_5min" {
  type    = number
  default = 300
}

variable "global_rate_limit_per_5min" {
  type    = number
  default = 3000
}

variable "webhook_path_prefix" {
  type    = string
  default = "/billing_api/api/v1/webhooks/"
}

variable "webhook_allowed_cidrs" {
  description = "CIDRs oficiais do provedor de pagamento. Vazio = sem allowlist (só o token do webhook)."
  type        = list(string)
  default     = []
}

variable "log_retention_days" {
  type    = number
  default = 30
}

variable "enable_waf" {
  description = "false = sem Web ACL, associação e log group do WAF (perfil econômico)."
  type        = bool
  default     = true
}
