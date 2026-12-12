variable "name" {
  type = string
}

variable "vpc_id" {
  type = string
}

variable "subnet_ids" {
  type = list(string)
}

variable "allowed_security_group_ids" {
  description = "Mapa nome => SG autorizado a conectar (somente as tasks do serviço dono do banco)."
  type        = map(string)
}

variable "engine_version" {
  description = "Mesma major do docker-compose local para evitar divergência."
  type        = string
  default     = "15"
}

variable "instance_class" {
  type    = string
  default = "db.t4g.micro"
}

variable "database_name" {
  type = string
}

variable "master_username" {
  type    = string
  default = "app_admin"
}

variable "allocated_storage_gb" {
  type    = number
  default = 20
}

variable "max_allocated_storage_gb" {
  type    = number
  default = 100
}

variable "multi_az" {
  type    = bool
  default = false
}

variable "backup_retention_days" {
  type    = number
  default = 7
}

variable "deletion_protection" {
  type    = bool
  default = true
}

variable "slow_query_ms" {
  type    = number
  default = 500
}

variable "enable_proxy" {
  type    = bool
  default = false
}

variable "performance_insights_enabled" {
  type    = bool
  default = true
}
