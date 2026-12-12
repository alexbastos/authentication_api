output "endpoint" {
  description = "Host para a aplicação: o proxy, quando habilitado, ou a instância."
  value       = var.enable_proxy ? aws_db_proxy.this[0].endpoint : aws_db_instance.this.address
}

output "instance_id" {
  value = aws_db_instance.this.identifier
}

output "master_secret_arn" {
  description = "Segredo gerenciado pelo RDS ({username,password})."
  value       = aws_db_instance.this.master_user_secret[0].secret_arn
}

output "kms_key_arn" {
  value = aws_kms_key.this.arn
}

output "security_group_id" {
  value = aws_security_group.this.id
}

output "allowed_security_group_ids" {
  description = "SGs que podem abrir conexão com o banco (instância direta)."
  value       = toset([for r in aws_vpc_security_group_ingress_rule.clients : r.referenced_security_group_id])
}

output "allowed_clients" {
  description = "Nomes dos serviços autorizados (conhecidos no plan; usado nos testes)."
  value       = toset(keys(var.allowed_security_group_ids))
}

output "publicly_accessible" {
  value = aws_db_instance.this.publicly_accessible
}

output "skip_final_snapshot" {
  value = aws_db_instance.this.skip_final_snapshot
}

output "deletion_protection" {
  value = aws_db_instance.this.deletion_protection
}

output "performance_insights_enabled" {
  value = aws_db_instance.this.performance_insights_enabled
}

output "ingress_cidrs" {
  description = "CIDRs com acesso direto ao banco (sempre vazio: só SGs de serviço)."
  value       = toset([])
}
