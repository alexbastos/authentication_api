output "service_name" {
  value = aws_ecs_service.this.name
}

output "task_role_arn" {
  value = aws_iam_role.task.arn
}

output "target_group_arn_suffix" {
  value = local.has_alb ? aws_lb_target_group.this[0].arn_suffix : null
}

output "migration_task_definition_arn" {
  value = var.migration_command != null ? aws_ecs_task_definition.migrate[0].arn : null
}

output "log_group_name" {
  value = aws_cloudwatch_log_group.this.name
}

output "task_definition_arn" {
  value = aws_ecs_task_definition.this.arn
}

output "execution_role_arn" {
  value = aws_iam_role.execution.arn
}

# Porta do contêiner: portMappings, healthcheck do contêiner, ingresso do SG e porta do target group.
output "container_port" {
  value = var.container_port
}

output "assign_public_ip" {
  value = aws_ecs_service.this.network_configuration[0].assign_public_ip
}

output "subnet_ids" {
  value = var.subnet_ids
}

output "capacity_provider_strategy" {
  value = [for s in var.capacity_provider_strategy : { capacity_provider = s.capacity_provider, weight = s.weight, base = s.base }]
}

output "sidecar_names" {
  value = [for s in var.sidecar_containers : s.name]
}

output "listener_host_headers" {
  value = var.host_headers
}

output "listener_header_condition" {
  description = "Nome do cabeçalho exigido pela regra do ALB (o valor é segredo e não sai aqui)."
  value       = var.required_http_header == null ? null : var.required_http_header.name
}
