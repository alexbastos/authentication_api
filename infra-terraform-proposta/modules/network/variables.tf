variable "name" {
  type = string
}

variable "region" {
  type = string
}

variable "cidr" {
  type    = string
  default = "10.20.0.0/16"
}

variable "azs" {
  description = "Zonas de disponibilidade (mínimo 2 para RDS Multi-AZ e ALB)."
  type        = list(string)
  validation {
    condition     = length(var.azs) >= 2 && length(var.azs) <= 3
    error_message = "Use 2 ou 3 AZs."
  }
}

variable "nat_per_az" {
  description = "true = um NAT por AZ (produção). false = um NAT só (homologação, mais barato)."
  type        = bool
  default     = false
}

variable "enable_nat_gateway" {
  description = "false = sem NAT/EIP (perfil econômico): as tasks vão para as sub-redes públicas com IP público; rotas app sem saída; RDS/Redis seguem privados."
  type        = bool
  default     = true
}

variable "enable_flow_logs" {
  type    = bool
  default = true
}

variable "enable_interface_endpoints" {
  type    = bool
  default = true
}

variable "interface_endpoints" {
  type = list(string)
  # SES (API) sai pelo NAT: o endpoint "email-smtp" atende apenas SMTP.
  default = ["ecr.api", "ecr.dkr", "logs", "secretsmanager", "sqs", "events"]
}

variable "flow_log_retention_days" {
  type    = number
  default = 30
}
