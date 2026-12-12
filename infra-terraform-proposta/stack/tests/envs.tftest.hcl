# Valida um arquivo de ambiente real contra a stack (offline, provider simulado):
#   terraform test -filter=tests/envs.tftest.hcl -var-file=../envs/homolog.tfvars
#   terraform test -filter=tests/envs.tftest.hcl -var-file=../envs/prod.tfvars
# Sem -var-file este arquivo falha por variáveis obrigatórias ausentes.

mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
  mock_data "aws_region" {
    defaults = { region = "us-east-2" }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
  mock_resource "aws_secretsmanager_secret" {
    defaults = { arn = "arn:aws:secretsmanager:us-east-2:123456789012:secret:mock-AbCdEf" }
  }
  mock_resource "aws_db_instance" {
    defaults = {
      master_user_secret = [{ secret_arn = "arn:aws:secretsmanager:us-east-2:123456789012:secret:rds-mock", kms_key_id = "k", secret_status = "active" }]
    }
  }
  mock_resource "aws_sesv2_email_identity" {
    defaults = {
      arn                     = "arn:aws:ses:us-east-2:123456789012:identity/mock"
      dkim_signing_attributes = [{ tokens = ["a", "b", "c"], current_signing_key_length = "RSA_2048_BIT", domain_signing_private_key = null, domain_signing_selector = null, last_key_generation_timestamp = "", next_signing_key_length = "RSA_2048_BIT", signing_attributes_origin = "AWS_SES", status = "SUCCESS" }]
    }
  }
}

run "env_file_plans" {
  command = plan

  assert {
    condition     = aws_s3_bucket.avatars.force_destroy == !var.deletion_protection
    error_message = "force_destroy do bucket de avatares deve ser o inverso de deletion_protection (prod nunca apaga objetos no destroy)."
  }

  assert {
    condition     = length(jsondecode(local.auth_applications_json)) == length(var.applications)
    error_message = "Toda aplicação do tfvars deve chegar a AUTH_APPLICATIONS."
  }

  assert {
    # ses_domains vazio = ambiente sem e-mail (homolog-lite sem domínio): nenhum remetente é verificado.
    condition     = length(var.ses_domains) == 0 || alltrue([for a in values(var.applications) : contains(keys(var.ses_domains), split("@", a.from_address)[1])])
    error_message = "Todo from_address precisa de um domínio em ses_domains."
  }

  assert {
    condition     = var.environment != "prod" || (var.deletion_protection && var.auth_db.multi_az && !var.enable_execute_command)
    error_message = "Produção exige deletion_protection, Multi-AZ e ECS Exec desligado."
  }
}
