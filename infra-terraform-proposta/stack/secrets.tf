# Segredos criados VAZIOS: o valor é gravado fora do Terraform (CLI/console),
# para não ficar no state. Ver README > "Preencher segredos".

resource "aws_secretsmanager_secret" "auth" {
  for_each                = toset(["database-url", "jwt-private-key", "jwt-public-key", "data-encryption-key", "google-client-secret"])
  name                    = "${local.name}/auth-api/${each.key}"
  recovery_window_in_days = var.deletion_protection ? 30 : 0
}

resource "aws_secretsmanager_secret" "billing" {
  for_each                = var.enable_billing ? toset(["database-url", "asaas-api-key", "asaas-webhook-token", "auth-client-secret"]) : toset([])
  name                    = "${local.name}/billing-api/${each.key}"
  recovery_window_in_days = var.deletion_protection ? 30 : 0
}
