output "vpc_id" {
  value = aws_vpc.this.id
}

output "vpc_cidr" {
  value = aws_vpc.this.cidr_block
}

output "public_subnet_ids" {
  value = aws_subnet.public[*].id
}

output "public_subnet_cidrs" {
  value = aws_subnet.public[*].cidr_block
}

output "app_subnet_ids" {
  value = aws_subnet.app[*].id
}

output "data_subnet_ids" {
  value = aws_subnet.data[*].id
}

output "nat_gateway_ids" {
  value = aws_nat_gateway.this[*].id
}

output "nat_eip_ids" {
  value = aws_eip.nat[*].id
}

output "app_nat_route_count" {
  description = "Quantidade de rotas default das sub-redes app que apontam para NAT (0 sem NAT)."
  value       = length(aws_route.app_nat)
}

output "task_subnet_tier" {
  description = "Camada de sub-redes das tasks ECS: app (com NAT) ou public (sem NAT, com IP público)."
  value       = local.task_subnet_tier
}

output "task_subnet_ids" {
  description = "Sub-redes onde as tasks ECS rodam."
  value       = var.enable_nat_gateway ? aws_subnet.app[*].id : aws_subnet.public[*].id
}

output "task_assign_public_ip" {
  description = "true quando as tasks estão em sub-redes públicas (sem NAT)."
  value       = !var.enable_nat_gateway
}

output "flow_logs_enabled" {
  value = length(aws_flow_log.this) > 0
}

output "interface_endpoint_ids" {
  value = [for e in aws_vpc_endpoint.interface : e.id]
}
