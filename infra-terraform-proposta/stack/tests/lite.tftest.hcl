# Perfil econômico (homolog-lite), offline com provider simulado. Fonte única dos valores: envs/homolog-lite.tfvars.
#   cd stack && terraform test -filter=tests/lite.tftest.hcl -var-file=../envs/homolog-lite.tfvars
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


# Foco de revisão 1: sem NAT, tarefa em sub-rede pública PRECISA de IP público (senão o pull do ECR e o Asaas falham).
run "no_nat_gateway_and_public_tasks" {
  command = plan

  assert {
    condition     = length(module.network.nat_gateway_ids) == 0 && length(module.network.nat_eip_ids) == 0
    error_message = "homolog-lite não pode ter NAT Gateway nem EIP de NAT."
  }

  assert {
    condition     = module.network.app_nat_route_count == 0
    error_message = "As rotas das sub-redes app não podem referenciar NAT."
  }

  assert {
    condition = alltrue([
      module.auth_api.assign_public_ip,
      module.billing_api[0].assign_public_ip,
      module.billing_worker[0].assign_public_ip,
    ])
    error_message = "Sem NAT, auth-api, billing-api e billing-worker precisam de assign_public_ip = true."
  }

  # Os IDs de sub-rede só existem no apply; o plano afirma a camada escolhida (known at plan).
  assert {
    condition     = module.network.task_subnet_tier == "public"
    error_message = "Sem NAT, as tarefas ECS devem usar a camada de sub-redes públicas."
  }

  assert {
    condition     = aws_scheduler_schedule.reconcile[0].target[0].ecs_parameters[0].network_configuration[0].assign_public_ip == true
    error_message = "A conciliação agendada também precisa de IP público sem NAT."
  }

  # Migrações (run-task manual/script) usam estes outputs: em app_subnet_ids, sem NAT, o pull do ECR falharia.
  assert {
    condition     = output.task_assign_public_ip == true && length(module.billing_api) == 1
    error_message = "Outputs para run-task: task_assign_public_ip=true no lite (cobrança ligada, com task de migração própria)."
  }
}

# Foco de revisão 2: RDS continua privado e só aceita as tarefas do próprio serviço.
run "databases_stay_private" {
  command = plan

  assert {
    condition     = module.auth_db.publicly_accessible == false && module.billing_db[0].publicly_accessible == false
    error_message = "RDS não pode ser publicly_accessible."
  }

  assert {
    condition     = module.auth_db.allowed_clients == toset(["auth-api"])
    error_message = "O SG do banco de auth deve aceitar a 5432 só das tarefas da auth-api."
  }

  assert {
    condition     = module.billing_db[0].allowed_clients == toset(["billing-api", "billing-worker"])
    error_message = "O banco de cobrança deve aceitar só billing-api e billing-worker."
  }

  assert {
    condition     = module.auth_db.ingress_cidrs == toset([]) && module.billing_db[0].ingress_cidrs == toset([])
    error_message = "Nenhum CIDR pode ter acesso direto ao RDS."
  }
}

# Itens pagos desligados.
run "paid_extras_are_off" {
  command = plan

  assert {
    condition     = module.edge.waf_enabled == false
    error_message = "enable_waf=false não pode criar aws_wafv2_web_acl."
  }

  assert {
    condition     = length(module.redis) == 0
    error_message = "redis_mode=sidecar não pode criar ElastiCache."
  }

  assert {
    condition     = module.network.flow_logs_enabled == false
    error_message = "enable_flow_logs=false não pode criar flow logs."
  }

  assert {
    condition     = module.auth_db.performance_insights_enabled == false && module.billing_db[0].performance_insights_enabled == false
    error_message = "Performance Insights deve estar desligado."
  }

  assert {
    condition     = length(module.network.interface_endpoint_ids) == 0
    error_message = "Sem interface endpoints no perfil econômico."
  }
}

# Redis sidecar: contrato compatível com o env.ts da auth.
run "redis_sidecar_contract" {
  command = plan

  assert {
    condition     = local.auth_environment["REDIS_HOST"] == "127.0.0.1" && local.auth_environment["REDIS_TLS"] == "false"
    error_message = "Sidecar: REDIS_HOST=127.0.0.1 e REDIS_TLS=false."
  }

  assert {
    condition     = local.auth_environment["REQUIRE_DATASTORE_TLS"] == "true"
    error_message = "REQUIRE_DATASTORE_TLS segue true no sidecar: env.ts isenta só o Redis em loopback e continua exigindo sslmode=require no Postgres."
  }

  assert {
    condition     = contains(output.auth_runtime_contract.secret_names, "REDIS_PASSWORD") && length(aws_secretsmanager_secret.redis_sidecar) == 1
    error_message = "A senha do Redis sidecar deve vir de um segredo do Secrets Manager."
  }

  assert {
    condition     = length(module.auth_api.sidecar_names) == 1 && module.auth_api.sidecar_names[0] == "redis"
    error_message = "A task da auth deve ter o contêiner sidecar redis."
  }

  assert {
    condition     = length(module.billing_api[0].sidecar_names) == 0 && length(module.billing_worker[0].sidecar_names) == 0
    error_message = "Só a auth-api recebe o sidecar."
  }
}

# Foco de revisão 3: destroy completo.
run "destroy_is_complete" {
  command = plan

  assert {
    condition     = module.auth_db.skip_final_snapshot == true && module.billing_db[0].skip_final_snapshot == true
    error_message = "skip_final_snapshot deve ser true (snapshot final impede destroy limpo)."
  }

  assert {
    condition     = module.ecr.force_delete == true
    error_message = "ECR deve ter force_delete=true em homolog-lite."
  }

  assert {
    condition     = aws_s3_bucket.avatars.force_destroy == true
    error_message = "Bucket de avatares precisa de force_destroy=true em homolog-lite (objetos enviados no spike impedem o destroy)."
  }

  assert {
    condition     = module.auth_db.deletion_protection == false && module.edge.deletion_protection == false
    error_message = "deletion_protection deve estar desligado."
  }
}

# Foco de revisão 4: Fargate Spot com base FARGATE 0.
run "fargate_spot_strategy" {
  command = plan

  assert {
    condition = alltrue([for s in [module.auth_api, module.billing_api[0], module.billing_worker[0]] :
      s.capacity_provider_strategy == [
        { capacity_provider = "FARGATE", weight = 0, base = 0 },
        { capacity_provider = "FARGATE_SPOT", weight = 1, base = 0 },
      ]
    ])
    error_message = "Estratégia: FARGATE base 0 weight 0 e FARGATE_SPOT weight 1."
  }

  assert {
    condition     = one([for p in aws_ecs_cluster_capacity_providers.this.default_capacity_provider_strategy : p.capacity_provider]) == "FARGATE_SPOT"
    error_message = "A estratégia padrão do cluster deve ser FARGATE_SPOT."
  }
}

run "one_task_per_service" {
  command = plan

  assert {
    condition     = var.auth_min_count == 1 && var.auth_max_count == 1 && var.billing_api_min_count == 1 && var.billing_api_max_count == 1 && var.billing_worker_max_count == 1
    error_message = "1 tarefa por serviço."
  }
}

# Sem domínio próprio: CloudFront (certificado *.cloudfront.net) na frente de um ALB só HTTP.
run "cloudfront_without_domain" {
  command = plan

  assert {
    condition     = length(aws_cloudfront_distribution.api) == 1 && module.edge.tls_listener_enabled == false
    error_message = "Sem api_domain: CloudFront criado e ALB sem listener HTTPS."
  }

  assert {
    condition     = aws_cloudfront_distribution.api[0].default_cache_behavior[0].viewer_protocol_policy == "redirect-to-https" && aws_cloudfront_distribution.api[0].viewer_certificate[0].cloudfront_default_certificate == true
    error_message = "CloudFront deve forçar HTTPS com o certificado padrão."
  }

  assert {
    condition     = module.edge.http_ingress_from_cloudfront_only == true
    error_message = "Sem domínio, a porta 80 do ALB só aceita a prefix list de origem do CloudFront."
  }

  assert {
    condition     = module.auth_api.listener_header_condition == "X-Origin-Verify" && module.billing_api[0].listener_header_condition == "X-Origin-Verify"
    error_message = "As regras do ALB devem exigir o cabeçalho secreto que só o CloudFront envia."
  }

  assert {
    condition     = length(module.auth_api.listener_host_headers) == 0
    error_message = "Sem domínio, as regras não filtram por host (CloudFront envia o host do ALB)."
  }

  assert {
    condition     = !contains(keys(var.auth_extra_environment), "JWT_ISSUER")
    error_message = "Sem domínio, JWT_ISSUER vem da URL do CloudFront (não fixar no tfvars)."
  }
}
