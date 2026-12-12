output "api_base_url" {
  description = "URL pública da API: https://<api_domain> ou https://<id>.cloudfront.net sem domínio próprio."
  value       = local.api_base_url
}

output "alb_dns_name" {
  value = module.edge.alb_dns_name
}

output "ecr_repositories" {
  value = module.ecr.repository_urls
}

output "auth_db_endpoint" {
  value = module.auth_db.endpoint
}

output "auth_db_master_secret_arn" {
  value = module.auth_db.master_secret_arn
}

output "auth_migration_task_definition" {
  value = module.auth_api.migration_task_definition_arn
}

output "app_subnet_ids" {
  value = module.network.app_subnet_ids
}

output "task_subnet_ids" {
  description = "Sub-redes para run-task (migrações): privadas com NAT, públicas no perfil sem NAT."
  value       = local.task_subnet_ids
}

output "task_assign_public_ip" {
  description = "true sem NAT: run-task precisa de assignPublicIp=ENABLED para baixar a imagem do ECR."
  value       = local.task_public_ip
}

output "billing_migration_task_definition" {
  value = var.enable_billing ? module.billing_api[0].migration_task_definition_arn : null
}

output "billing_api_security_group_id" {
  value = var.enable_billing ? aws_security_group.billing_api[0].id : null
}

output "auth_api_security_group_id" {
  value = aws_security_group.auth_api.id
}

output "ses_dkim_tokens" {
  value = module.ses.dkim_tokens
}

output "billing_db_endpoint" {
  value = var.enable_billing ? module.billing_db[0].endpoint : null
}

output "commerce_event_bus_arn" {
  description = "As APIs dos produtos criam regras neste barramento para invalidar cache de acesso comercial."
  value       = var.enable_billing ? module.billing_messaging[0].event_bus_arn : null
}

output "alarms_topic_arn" {
  value = module.alarms.sns_topic_arn
}

output "auth_runtime_contract" {
  description = "Contrato de runtime da auth-api (segredos injetados, TLS exigido, tag da imagem de migração)."
  value = {
    secret_names           = keys(local.auth_secrets)
    migration_secret_names = keys(local.auth_migration_secrets)
    require_datastore_tls  = local.auth_environment["REQUIRE_DATASTORE_TLS"]
    migration_image_tag    = local.auth_migrator_tag
  }
}
