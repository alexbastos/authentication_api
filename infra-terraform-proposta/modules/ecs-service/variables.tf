variable "name" {
  type = string
}

variable "cluster_name" {
  type = string
}

variable "cluster_arn" {
  type = string
}

variable "vpc_id" {
  type = string
}

variable "security_group_id" {
  type = string
}

variable "subnet_ids" {
  type = list(string)
}

variable "image" {
  description = "URI completa com tag imutável (ex.: <ecr>/auth-api:1.4.2)."
  type        = string
}

variable "cpu" {
  type    = number
  default = 512
}

variable "memory" {
  type    = number
  default = 1024
}

variable "cpu_architecture" {
  description = "ARM64 (Graviton) é mais barato; a imagem precisa ser multi-arch."
  type        = string
  default     = "ARM64"
}

variable "command" {
  type    = list(string)
  default = null
}

variable "migration_command" {
  description = "Se informado, cria task definition one-off de migração."
  type        = list(string)
  default     = null
}

variable "migration_image" {
  description = "Imagem da task de migração (ex.: <ecr>/auth-api:1.4.2-migrator). Se null, usa var.image."
  type        = string
  default     = null
}

variable "environment" {
  type    = map(string)
  default = {}
}

variable "secrets" {
  description = "NOME_VAR => ARN do segredo (opcionalmente com :chave_json::)."
  type        = map(string)
  default     = {}
}

variable "migration_secrets" {
  description = "Segredos injetados na task de migração (menor privilégio). null = usa var.secrets."
  type        = map(string)
  default     = null
}

variable "secret_kms_key_arns" {
  description = "KMS keys de segredos que não usam a chave padrão (ex.: segredo gerenciado do RDS)."
  type        = list(string)
  default     = []
}

variable "task_policy_json" {
  type    = string
  default = null
}

variable "container_port" {
  type    = number
  default = 3000
}

variable "health_check_path" {
  type    = string
  default = "/health"
}

variable "attach_to_alb" {
  description = "true = API atrás do ALB (exige listener_arn). Booleano explícito: o ARN só é conhecido no apply."
  type        = bool
  default     = false
}

variable "attach_task_policy" {
  description = "true = aplica task_policy_json à task role."
  type        = bool
  default     = false
}

variable "listener_arn" {
  type    = string
  default = null
}

variable "listener_priority" {
  type    = number
  default = 100
}

variable "path_patterns" {
  type    = list(string)
  default = ["/*"]
}

variable "host_headers" {
  type    = list(string)
  default = []
}

variable "required_http_header" {
  description = "Cabeçalho exigido pela regra do ALB (ex.: segredo de origem do CloudFront). null = sem exigência."
  type = object({
    name  = string
    value = string
  })
  default = null
}

variable "alb_security_group_id" {
  type    = string
  default = null
}

variable "min_count" {
  type    = number
  default = 2
}

variable "max_count" {
  type    = number
  default = 6
}

variable "cpu_target_percent" {
  type    = number
  default = 60
}

variable "scale_on_queue_name" {
  type    = string
  default = null
}

variable "queue_messages_per_task" {
  type    = number
  default = 100
}

variable "enable_execute_command" {
  type    = bool
  default = false
}

variable "log_retention_days" {
  type    = number
  default = 30
}

variable "assign_public_ip" {
  description = "true quando as tasks rodam em sub-redes públicas (sem NAT): sem IP público o pull do ECR e as chamadas externas falham."
  type        = bool
  default     = false
}

variable "capacity_provider_strategy" {
  description = "Estratégia de capacidade. Vazio = launch_type FARGATE. Ex.: Fargate Spot com base FARGATE 0."
  type = list(object({
    capacity_provider = string
    weight            = number
    base              = optional(number, 0)
  }))
  default = []
}

variable "sidecar_containers" {
  description = "Contêineres extras na mesma task (ex.: Redis local). health_check_command != null faz o principal esperar HEALTHY."
  type = list(object({
    name                 = string
    image                = string
    essential            = optional(bool, true)
    command              = optional(list(string))
    environment          = optional(map(string), {})
    secrets              = optional(map(string), {})
    health_check_command = optional(list(string))
  }))
  default = []
}
