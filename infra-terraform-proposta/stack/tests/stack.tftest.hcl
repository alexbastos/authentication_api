# Testes offline (sem credenciais AWS): terraform test
# Provider AWS simulado; verificam as decisões de arquitetura no plano.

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

variables {
  environment          = "homolog"
  allowed_account_ids  = ["123456789012"]
  azs                  = ["us-east-2a", "us-east-2b"]
  vpc_cidr             = "10.20.0.0/16"
  nat_per_az           = false
  api_domain           = "api.test.example"
  certificate_arn      = "arn:aws:acm:us-east-2:123456789012:certificate/test"
  default_app_url      = "https://legacy.example"
  default_from_address = "no-reply@vet.example"
  terms_version        = "2026-12"
  privacy_version      = "2026-11"
  ses_domains          = { "vet.example" = null, "two.example" = null }
  applications = {
    vetorthoplan = {
      app_url      = "https://vet.example"
      product_name = "VetOrthoPlan"
      from_address = "no-reply@vet.example"
      products     = ["vetorthoplan"]
      cors_origins = ["https://vet.example"]
    }
    segundo-app = {
      app_url      = "https://two.example"
      product_name = "Segundo"
      from_address = "no-reply@two.example"
      logo_url     = "https://two.example/logo.png"
      products     = ["segundo-app"]
      cors_origins = ["https://two.example"]
    }
  }
  auth_image_tag      = "test"
  auth_db             = { instance_class = "db.t4g.micro", multi_az = false, enable_proxy = false, backup_days = 1 }
  redis               = { node_type = "cache.t4g.micro", replicas = 0 }
  deletion_protection = false
}

run "custom_domain_uses_alb_tls_without_cloudfront" {
  command = plan

  assert {
    condition     = length(aws_cloudfront_distribution.api) == 0 && module.edge.tls_listener_enabled == true && module.edge.http_ingress_from_cloudfront_only == false
    error_message = "Com api_domain: sem CloudFront, ALB com HTTPS aberto à internet."
  }

  assert {
    condition     = tolist(module.auth_api.listener_host_headers) == tolist(["api.test.example"]) && module.auth_api.listener_header_condition == null
    error_message = "Com domínio, as regras filtram pelo host e não exigem cabeçalho de origem."
  }

  assert {
    condition     = local.auth_environment["JWT_ISSUER"] == "https://api.test.example"
    error_message = "Sem JWT_ISSUER explícito, o emissor é a URL pública da API."
  }
}

run "billing_disabled_creates_no_billing_resources" {
  command = plan

  assert {
    condition     = length(module.billing_db) == 0 && length(module.billing_messaging) == 0 && length(module.billing_api) == 0
    error_message = "Com enable_billing=false nada de cobrança deve ser criado."
  }

  assert {
    condition     = output.task_assign_public_ip == false && output.billing_migration_task_definition == null
    error_message = "Com NAT, run-task usa sub-redes privadas sem IP público; sem cobrança não há task de migração dela."
  }

  assert {
    condition     = length(aws_secretsmanager_secret.billing) == 0
    error_message = "Segredos de cobrança não devem existir com cobrança desligada."
  }
}

run "auth_database_only_accepts_auth_api" {
  command = plan

  assert {
    condition     = module.auth_db.allowed_clients == toset(["auth-api"])
    error_message = "O banco de auth deve aceitar conexões apenas da auth-api."
  }
}

run "auth_applications_json_matches_registry_contract" {
  command = plan

  assert {
    condition     = jsondecode(local.auth_applications_json)["vetorthoplan"].appUrl == "https://vet.example"
    error_message = "AUTH_APPLICATIONS sem appUrl da aplicação."
  }

  assert {
    condition     = jsondecode(local.auth_applications_json)["segundo-app"].logoUrl == "https://two.example/logo.png"
    error_message = "logoUrl deve ser propagado quando informado."
  }

  assert {
    condition     = !contains(keys(jsondecode(local.auth_applications_json)["vetorthoplan"]), "logoUrl")
    error_message = "logoUrl ausente não deve virar null no JSON."
  }

  assert {
    condition     = toset(local.cors_origins) == toset(["https://vet.example", "https://two.example"])
    error_message = "CORS deve reunir as origens de todas as aplicações."
  }
}

run "auth_api_runtime_contract" {
  command = plan

  assert {
    condition     = contains(output.auth_runtime_contract.secret_names, "DATA_ENCRYPTION_KEY")
    error_message = "A auth-api precisa de DATA_ENCRYPTION_KEY (a app não sobe em produção sem ela)."
  }

  assert {
    condition     = alltrue([for k in ["JWT_PRIVATE_KEY", "JWT_PUBLIC_KEY"] : contains(output.auth_runtime_contract.secret_names, k)])
    error_message = "As chaves JWT devem ser injetadas como segredos."
  }

  assert {
    condition     = output.auth_runtime_contract.migration_secret_names == ["DATABASE_URL"]
    error_message = "A task de migração deve receber apenas DATABASE_URL (menor privilégio)."
  }

  assert {
    condition     = output.auth_runtime_contract.require_datastore_tls == "true"
    error_message = "REQUIRE_DATASTORE_TLS deve ser \"true\" na auth-api."
  }

  assert {
    condition     = output.auth_runtime_contract.migration_image_tag == "test-migrator" && endswith(output.auth_runtime_contract.migration_image_tag, "-migrator")
    error_message = "A migração deve usar a imagem <tag>-migrator."
  }

  assert {
    condition     = contains(keys(aws_secretsmanager_secret.auth), "data-encryption-key")
    error_message = "Segredo data-encryption-key deve existir."
  }

  assert {
    condition     = local.auth_environment["TERMS_VERSION"] == "2026-12" && local.auth_environment["PRIVACY_VERSION"] == "2026-11"
    error_message = "TERMS_VERSION e PRIVACY_VERSION devem chegar à auth-api (a app não sobe em produção sem elas)."
  }
}

run "billing_enabled_gets_its_own_database_and_queue" {
  command = plan

  variables {
    enable_billing    = true
    billing_image_tag = "test"
  }

  assert {
    condition     = length(module.billing_db) == 1
    error_message = "Cobrança precisa de instância RDS própria."
  }

  assert {
    condition     = module.billing_db[0].allowed_clients == toset(["billing-api", "billing-worker"])
    error_message = "O banco de cobrança deve aceitar apenas billing-api e billing-worker."
  }

  assert {
    condition     = !contains(module.billing_db[0].allowed_clients, "auth-api")
    error_message = "A auth-api não pode alcançar o banco de cobrança."
  }

  assert {
    condition     = length(aws_secretsmanager_secret.billing) == 4
    error_message = "Cobrança precisa dos 4 segredos próprios."
  }

  assert {
    condition     = length(module.billing_messaging) == 1
    error_message = "Fila de webhooks e barramento devem existir."
  }

  assert {
    condition     = local.billing_common_env["CHECKOUT_ENABLED"] == "true" && local.billing_common_env["QUEUE_DRIVER"] == "sqs" && local.billing_common_env["EVENTS_DRIVER"] == "eventbridge"
    error_message = "A billing_api precisa receber CHECKOUT_ENABLED, QUEUE_DRIVER=sqs e EVENTS_DRIVER=eventbridge."
  }

  assert {
    condition     = local.billing_common_env["AUTH_ISSUER"] == local.auth_issuer
    error_message = "AUTH_ISSUER da cobrança deve ser o mesmo JWT_ISSUER da auth-api."
  }

  assert {
    condition     = module.billing_api[0].container_port == 3100 && local.billing_common_env["PORT"] == "3100"
    error_message = "A billing_api escuta na 3100: target group, healthcheck do contêiner e PORT devem usar 3100."
  }

  assert {
    condition     = local.billing_common_env["TRUST_PROXY"] == "1"
    error_message = "Atrás do ALB a billing_api deve confiar em exatamente 1 salto (TRUST_PROXY=1)."
  }

  assert {
    condition     = anytrue([for st in local.billing_worker_policy_statements : contains(st.Action, "sqs:SendMessage")])
    error_message = "A conciliação roda com a role do worker e enfileira: a política do worker precisa de sqs:SendMessage na fila."
  }

  assert {
    condition     = aws_scheduler_schedule.reconcile[0].schedule_expression == "rate(15 minutes)"
    error_message = "A conciliação deve rodar a cada 15 minutos (checkouts abandonados e webhooks perdidos)."
  }
}

run "prod_requires_valid_environment_name" {
  command = plan

  variables {
    environment = "staging"
  }

  expect_failures = [var.environment]
}

run "product_registry_defaults_reach_auth_api" {
  command = plan

  assert {
    condition     = local.auth_environment["DEFAULT_PRODUCT_ID"] == "vetorthoplan" && local.auth_environment["PRODUCT_ENTRY_ENFORCEMENT"] == "observe"
    error_message = "DEFAULT_PRODUCT_ID e PRODUCT_ENTRY_ENFORCEMENT devem chegar à auth-api com os defaults."
  }

  assert {
    condition     = !contains(keys(local.auth_environment), "AUTH_PRODUCTS")
    error_message = "AUTH_PRODUCTS não deve ser definido quando auth_products é vazio."
  }
}

run "product_registry_custom_values" {
  command = plan

  variables {
    auth_products             = "{\"vetorthoplan\":{\"audience\":\"vetorthoplan-api\",\"name\":\"Vet\"}}"
    product_entry_enforcement = "enforce"
  }

  assert {
    condition     = local.auth_environment["AUTH_PRODUCTS"] == var.auth_products && local.auth_environment["PRODUCT_ENTRY_ENFORCEMENT"] == "enforce"
    error_message = "AUTH_PRODUCTS e PRODUCT_ENTRY_ENFORCEMENT devem ser repassados."
  }
}

run "product_entry_enforcement_rejects_invalid" {
  command = plan

  variables {
    product_entry_enforcement = "x"
  }

  expect_failures = [var.product_entry_enforcement]
}

run "allowed_account_ids_rejects_invalid" {
  command = plan

  variables {
    allowed_account_ids = ["12345"]
  }

  expect_failures = [var.allowed_account_ids]
}

run "certificate_without_domain_is_rejected" {
  command = plan
  variables {
    api_domain = null
    enable_waf = false
  }
  expect_failures = [var.certificate_arn]
}

run "waf_behind_cloudfront_is_rejected" {
  command = plan
  variables {
    api_domain      = null
    certificate_arn = null
    enable_waf      = true
  }
  expect_failures = [var.enable_waf]
}

run "webhook_allowlist_behind_cloudfront_is_rejected" {
  command = plan
  variables {
    api_domain                    = null
    certificate_arn               = null
    enable_waf                    = false
    payment_webhook_allowed_cidrs = ["203.0.113.0/24"]
  }
  expect_failures = [var.payment_webhook_allowed_cidrs]
}
