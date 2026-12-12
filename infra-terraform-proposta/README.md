# Proposta Terraform — plataforma de identidade, onboarding e cobrança (AWS)

> **Status:** proposta para revisão. Diretório isolado, sem dependência do código da API, pronto para ser movido para um repositório próprio (`git mv infra-terraform-proposta ../plataforma-infra`).

Implementa a topologia recomendada na avaliação do [plano geral](../doc/PLANO_GERAL_ONBOARDING_E_CHECKOUT.md) e é a base da etapa **E0** do [roadmap](../doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md).

## Topologia

```
                         Internet
                            │
                  ┌─────────▼──────────┐
                  │  WAF (rate limit,  │  allowlist de IP do provedor no
                  │  regras AWS)       │  caminho do webhook de pagamento
                  └─────────┬──────────┘
                  ┌─────────▼──────────┐
                  │ ALB HTTPS (TLS1.3) │  /authentication_api/*, /oauth/*  → auth-api
                  └───┬────────────┬───┘  /billing_api/*                   → billing-api
     subnets app      │            │
   ┌──────────────────▼──┐   ┌─────▼──────────────┐      ┌──────────────────┐
   │ ECS auth-api        │   │ ECS billing-api    │─SQS─▶│ ECS billing-worker│──▶ EventBridge
   │ (Fargate, autoscale)│   │                    │ +DLQ │ (escala por fila) │    "commerce"
   └──┬─────────┬────────┘   └─────────┬──────────┘      └────────┬─────────┘    │
      │         │                      │                          │              ▼
   subnets data │                      └────────────┬─────────────┘     APIs dos produtos
   ┌──▼─────┐ ┌─▼──────┐                       ┌────▼─────────┐         (invalidam cache)
   │RDS auth│ │ Redis  │                       │ RDS billing  │
   └────────┘ └────────┘                       └──────────────┘
     SG: só auth-api                              SG: só billing-api/worker
```

Decisões codificadas aqui:

| Decisão | Onde |
| --- | --- |
| Banco **separado** por serviço (identidade × cobrança), KMS e segredo próprios | `modules/rds-postgres`, instanciado em `stack/main.tf` e `stack/billing.tf` |
| Auth não alcança o banco de cobrança (e vice-versa) | security groups por serviço; testado em `stack/tests/stack.tftest.hcl` |
| Webhook → fila com DLQ → worker; eventos `subscription.*` em barramento próprio | `modules/billing-messaging` |
| Rate limit na borda que não depende do Redis | `modules/alb-waf` (regras `rate-auth-routes` e `rate-global`) |
| Segredos fora do state (RDS gera a própria senha; os demais são preenchidos fora do Terraform) | `stack/secrets.tf` |
| Conexões limitadas quando o ECS escala | `enable_proxy` (RDS Proxy) em produção |
| Uma fonte de verdade para softwares clientes (`applications`) → `AUTH_APPLICATIONS`, CORS e SES | `stack/main.tf` |
| Migração em task separada (não no start do container) | `migration_command` no `modules/ecs-service` |
| Cobrança desligada até a E4 | `enable_billing = false`; ao ligar, configurar `billing_products`, `asaas_base_url` (sandbox em homolog, `api.asaas.com` em prod) e `billing_checkout_enabled` (`false` pausa novas vendas); `AUTH_ISSUER` é derivado do `JWT_ISSUER` da auth |

## Estrutura

```
bootstrap/          bucket S3 do state (rodar uma vez por conta)
modules/
  network/          VPC 3 camadas, NAT, VPC endpoints, flow logs de rejeição
  rds-postgres/     PostgreSQL + KMS + SG + parâmetros (force_ssl) + RDS Proxy opcional
  redis/            ElastiCache com TLS e auth token
  alb-waf/          ALB, listeners, WAF e logs do WAF
  ecs-service/      serviço Fargate genérico (API ou worker) + task de migração + autoscaling
  ecr/              repositórios com tag imutável e scan (retenção de 60 imagens = 30 versões, pois cada versão publica runtime + `-migrator`)
  ses/              identidades por domínio remetente, DKIM, MAIL FROM, configuration set
  billing-messaging/ SQS + DLQ + EventBridge + arquivo de eventos
  alarms/           SNS + alarmes (5xx, p95, unhealthy, RDS, DLQ, idade da fila)
stack/              composição (um state por ambiente)
  tests/            testes offline com provider simulado
envs/               <env>.tfvars e <env>.backend.hcl
```

## Validar sem conta AWS

```bash
cd stack
terraform init -backend=false
terraform fmt -check -recursive ..
terraform validate
terraform test -filter=tests/stack.tftest.hcl                                    # decisões de arquitetura
terraform test -filter=tests/envs.tftest.hcl -var-file=../envs/homolog.tfvars    # arquivo do ambiente
terraform test -filter=tests/envs.tftest.hcl -var-file=../envs/prod.tfvars
terraform test -filter=tests/envs.tftest.hcl -var-file=../envs/homolog-lite.tfvars
terraform test -filter=tests/lite.tftest.hcl -var-file=../envs/homolog-lite.tfvars   # perfil econômico (7 runs)
```

O que os testes verificam:
- com cobrança desligada, nenhum recurso de cobrança é criado;
- o banco de auth aceita só `auth-api`;
- o banco de cobrança aceita só `billing-api` e `billing-worker`, nunca `auth-api`;
- `AUTH_APPLICATIONS` segue o contrato do registro de aplicações (Tarefa 1 do plano E1);
- todo remetente tem domínio SES;
- a auth-api recebe `DATA_ENCRYPTION_KEY`, `REQUIRE_DATASTORE_TLS=true` e usa a imagem `-migrator` na migração;
- produção exige `deletion_protection`, Multi-AZ e ECS Exec desligado;
- perfil `homolog-lite` (`tests/lite.tftest.hcl`): sem NAT/EIP/WAF/ElastiCache/flow logs/Performance Insights, tarefas com `assign_public_ip = true` em sub-redes públicas, RDS privado (`publicly_accessible = false`, SG só das tarefas), `skip_final_snapshot` e ECR `force_delete`, estratégia Fargate Spot, contrato do Redis sidecar. O `lite.tftest.hcl` lê os valores de `envs/homolog-lite.tfvars` (fonte única) e por isso exige o `-var-file`; com `homolog.tfvars` ele deve falhar.

## Provisionar um ambiente

1. **Bootstrap (uma vez):** `cd bootstrap && terraform init && terraform apply`. Copie `state_bucket` para `envs/<env>.backend.hcl`.
2. **Pré-requisitos manuais:** certificado ACM do `api_domain` na região, domínios remetentes e, se o DNS não estiver no Route 53, os registros DKIM (`ses_dkim_tokens`) e o CNAME do `api_domain` → `alb_dns_name`. Pedir a saída do sandbox do SES em produção.
3. **Plano:**
   ```bash
   cd stack
   terraform init -backend-config=../envs/homolog.backend.hcl
   terraform plan -var-file=../envs/homolog.tfvars -out=homolog.tfplan
   terraform apply homolog.tfplan
   ```
   No primeiro apply, as tasks ECS **não sobem** até a imagem e os segredos existirem. Isso é esperado.
4. **Imagem:** `scripts/build-images.sh` (padrão `linux/arm64`) gera duas imagens: a de runtime `<repo>:<tag>` e a de migração `<repo>:<tag>-migrator`. Envie ambas para `ecr_repositories["plataforma/auth-api"]` com a tag de `auth_image_tag` (a task de migração usa o sufixo `-migrator`). A task de migração recebe apenas o segredo `DATABASE_URL` (menor privilégio). Ou ajuste `cpu_architecture = "X86_64"`.
5. **Preencher segredos** (fora do state):
   ```bash
   # Credenciais geradas pelo RDS
   aws secretsmanager get-secret-value --secret-id "$(terraform output -raw auth_db_master_secret_arn)" --query SecretString --output text
   # Montar a URL (proxy ou instância; sslmode obrigatório pelo force_ssl)
   aws secretsmanager put-secret-value --secret-id plataforma-homolog/auth-api/database-url \
     --secret-string "postgresql://<user>:<senha-url-encoded>@$(terraform output -raw auth_db_endpoint):5432/authentication?sslmode=require&connection_limit=5"
   aws secretsmanager put-secret-value --secret-id plataforma-homolog/auth-api/jwt-private-key --secret-string file://keys/private.pem
   aws secretsmanager put-secret-value --secret-id plataforma-homolog/auth-api/jwt-public-key  --secret-string file://keys/public.pem
   aws secretsmanager put-secret-value --secret-id plataforma-homolog/auth-api/data-encryption-key --secret-string "$(openssl rand -hex 32)"
   aws secretsmanager put-secret-value --secret-id plataforma-homolog/auth-api/google-client-secret --secret-string '...'
   ```
   A stack define `REQUIRE_DATASTORE_TLS=true`: a app só sobe se `REDIS_TLS=true` e a `DATABASE_URL` tiver `sslmode=require` (todas as ocorrências de `sslmode`; o Prisma 6 só suporta `disable`, `prefer` e `require`, e `verify-ca`/`verify-full` caem silenciosamente em `prefer`). `require` criptografa, mas não valida o servidor: validar o certificado exige `sslcert=<bundle RDS>&sslaccept=strict` e o bundle de CA do RDS dentro da imagem, o que é um follow-up e não faz parte da E0. `data-encryption-key` (64 hex) é obrigatória em produção; guarde-a com cuidado, pois perdê-la torna ilegíveis os dados já criptografados.

   Recomendação: criar um usuário de aplicação no Postgres (sem privilégio de superusuário) e usar esse usuário na `DATABASE_URL`, deixando o master só para administração.
6. **Migração** (antes de cada deploy com mudança de schema):
   ```bash
   aws ecs run-task --cluster plataforma-homolog --launch-type FARGATE \
     --task-definition "$(terraform output -raw auth_migration_task_definition)" \
     --network-configuration "awsvpcConfiguration={subnets=[$(terraform output -json task_subnet_ids | jq -r 'join(",")')],securityGroups=[$(terraform output -raw auth_api_security_group_id)],assignPublicIp=$([ "$(terraform output -raw task_assign_public_ip)" = true ] && echo ENABLED || echo DISABLED)}"
   ```
   `task_subnet_ids` são as sub-redes das tasks (privadas com NAT, públicas no homolog-lite, onde o IP público é obrigatório para baixar a imagem). A cobrança tem `billing_migration_task_definition` e `billing_api_security_group_id`.
7. **Deploy:** nova tag → `auth_image_tag` → `terraform apply`. O circuit breaker do ECS reverte automaticamente se as tasks não ficarem saudáveis.

## Adaptações necessárias na aplicação

Sem estas mudanças, a `auth-api` não roda nesta infraestrutura. Elas entram como tarefas da E0/E1.

| Item | Situação atual no código | Mudança |
| --- | --- | --- |
| Chaves JWT | lidas de arquivo (`JWT_PRIVATE_KEY_PATH`) | **Resolvido na E0:** `JWT_PRIVATE_KEY`/`JWT_PUBLIC_KEY` (PEM) injetados por segredo; o caminho segue como fallback local |
| Migração | `CMD` do Dockerfile roda `prisma migrate deploy` no start | **Resolvido na E0:** imagem separada `<tag>-migrator` (`scripts/build-images.sh`) usada pela task one-off (passo 6); o runtime roda `node dist/server.js` |
| Registro de aplicações | `AUTH_APP_URLS` só com URL | `AUTH_APPLICATIONS` (Tarefa 1 do plano E1); a stack já injeta o JSON |
| Redis TLS | `REDIS_TLS` existe, padrão `false` | a stack injeta `true`; conferir se o ioredis recebe `tls: {}` |
| Métricas de e-mail por app | sem tag | opcional: enviar `SES_CONFIGURATION_SET` e a tag `application=<id>` no `SendEmail` para separar bounces por software |
| Imagem ARM64 | build atual sem plataforma definida | **Resolvido na E0:** `scripts/build-images.sh` builda `linux/arm64` por padrão (ou use `cpu_architecture = "X86_64"`) |

## Portão E0 — como verificar na homologação

Depois do `terraform apply`, rode (o script executa `terraform init -reconfigure` com o backend do ambiente):

```bash
scripts/e0-gate.sh --env homolog --api-domain <api_domain>
# opções: --cluster <nome> --billing-db-endpoint <host> --auth-db-endpoint <host> --skip-waf   (veja --help)
```
O script confere: (1) `terraform plan -detailed-exitcode` sem diferenças, (2) `/health/authentication_api` = 200, (3) a task `auth-api` **não** alcança o banco da cobrança na porta 5432 (sonda `node` via ECS Exec, com controle positivo no banco da auth; sem endpoint da cobrança o teste é pulado), (4) rate limit do WAF (600 requisições inválidas ao login; baseline não pode ser 403 e a rajada deve conter ao menos um `403`). Cada checagem imprime `PASS`/`FAIL`/`SKIP` e o código de saída é ≠ 0 se houver `FAIL`. Requer `terraform`, `aws`, `curl` (`hey` opcional) e o `session-manager-plugin`.

O portão é pensado para **homolog**: com `--env prod` o ECS Exec fica desabilitado e a checagem de isolamento é registrada como `SKIP` (validar em homolog). As regras de taxa do WAF agem com atraso: se a checagem do WAF der `FAIL`, aguarde cerca de 1 a 2 minutos e rode de novo.

Também conferir no CloudWatch: alarmes criados, flow logs com o `REJECT` do teste de isolamento e métricas do WAF.

## Ordem de grandeza de custo (us-east-2, homologação)

NAT Gateway, ALB, interface endpoints (6 × 2 AZs) e RDS/Redis `t4g.micro` são os itens fixos principais. Para reduzir o custo de homologação: `enable_interface_endpoints = false` (o tráfego passa pelo NAT) e `auth_min_count = 1`. Confira os valores na AWS Pricing Calculator antes de aprovar o orçamento: preços mudam e não estão fixados aqui.

## homolog vs homolog-lite

`envs/homolog-lite.tfvars` é uma cópia de `homolog.tfvars` para spikes sob demanda (`apply` → testar → `destroy`; recurso pago parado por mais de 24 h é falha de processo). Todas as variáveis novas têm padrão que preserva o comportamento atual.

| Item | homolog | homolog-lite |
| --- | --- | --- |
| NAT Gateway + EIP (`enable_nat_gateway`) | 1 NAT | nenhum; tarefas ECS em sub-redes públicas com `assign_public_ip = true` (RDS/Redis seguem nas sub-redes de dados) |
| Interface endpoints | ligados | desligados |
| WAF (`enable_waf`) | ligado | desligado |
| Redis (`redis_mode`) | ElastiCache (TLS) | sidecar `redis:7-alpine` na task da auth; `REDIS_HOST=127.0.0.1`, `REDIS_TLS=false` (`REQUIRE_DATASTORE_TLS` segue `true`), senha em Secrets Manager |
| Capacidade (`fargate_spot`) | FARGATE | FARGATE_SPOT peso 1 (FARGATE base 0, peso 0) |
| Tarefas por serviço | auth 1–2, billing-api 2–4, worker 1–4 | 1 de cada |
| Flow logs / Performance Insights | ligados | desligados |
| ECR (`ecr_force_delete`) | `false` | `true` (destroy apaga imagens) |
| RDS backup / `deletion_protection` / snapshot final | 3 dias / `false` / sem snapshot | 1 dia / `false` / sem snapshot |
| Retenção de logs | 14 dias | 3 dias |
| Cobrança | desligada | ligada, com `billing_checkout_enabled = false` |
| Domínio da API | `api_domain` + ACM no ALB | sem domínio: CloudFront `https://<id>.cloudfront.net` (output `api_base_url`) |
| Frontends | domínios de homolog | `https://localhost:5173` e `:5174` (dev server com HTTPS) |
| E-mail (SES) | domínios verificados | nenhuma identidade (`ses_domains = {}`): envio de e-mail falha |

Cuidados do perfil lite:
- **Sem NAT, IP público é obrigatório**: sem ele o pull do ECR e as chamadas ao Asaas falham e a tarefa fica em `PENDING`. Os SGs das tarefas só aceitam o ALB, então o IP público não expõe as portas da aplicação.
- **Redis sidecar**: o `env.ts` aceita `REDIS_TLS=false` com `REQUIRE_DATASTORE_TLS=true` apenas quando `REDIS_HOST` é loopback (`127.0.0.1`, `::1`, `localhost`), caso do sidecar na mesma task. A flag continua ligada, então a `DATABASE_URL` precisa de `sslmode=require` também no lite. Rate limit/cooldowns somem se a tarefa reiniciar. Só para homolog.
- **Fargate Spot** pode ser interrompido. Para forçar capacidade sob demanda: `fargate_spot = false` e `apply`, ou `aws ecs update-service --force-new-deployment --capacity-provider-strategy capacityProvider=FARGATE,weight=1,base=1`.
- **Ordem do destroy**: com `force_delete` no ECR, `force_destroy` no bucket de avatares (ligado sempre que `deletion_protection = false`) e sem snapshot final, o `terraform destroy` não deixa custo residual, mas apaga os dados.
- **Mesmo `environment`**: o lite usa `environment = "homolog"` (nomes e tag `Environment=homolog` iguais aos da homolog completa). Os dois não podem estar no ar ao mesmo tempo, e filtros de limpeza usam `Environment=homolog`.
- **Sem domínio (CloudFront)**: com `api_domain = null` e `certificate_arn = null`, a stack cria um CloudFront com o certificado padrão `*.cloudfront.net` na frente do ALB. O ALB fica só em HTTP, a porta 80 aceita apenas a prefix list `com.amazonaws.global.cloudfront.origin-facing` e as regras dos serviços exigem o cabeçalho `X-Origin-Verify`, um segredo que só o CloudFront injeta. `JWT_ISSUER`, `AUTH_JWKS_URL` e `AUTH_TOKEN_URL` derivam de `api_base_url`. Cache desligado, e cabeçalhos, cookies e query string são repassados. Limites, aceitáveis só em homologação: (1) o trecho CloudFront → ALB é HTTP; (2) a aplicação vê o IP da borda do CloudFront como cliente, então os rate limits valem por borda; (3) WAF e allowlist do webhook não funcionam e as validações recusam `enable_waf = true` ou `payment_webhook_allowed_cidrs` sem `api_domain`. A URL do CloudFront muda a cada `destroy`/`up`: reconfigure o webhook no Asaas sandbox e o `VITE_API_URL` dos frontends a cada ciclo. Tokens emitidos num ciclo não valem no seguinte, porque o issuer muda.
- **Frontends locais**: a auth e a cobrança exigem `https` em `appUrl` e nas URLs de retorno com `NODE_ENV=production`, por isso os tfvars usam `https://localhost:<porta>`. O dev server precisa de HTTPS (Vite: `@vitejs/plugin-basic-ssl` ou mkcert). O Asaas pode recusar URLs de retorno em `localhost`; o checkout segue desligado.
- **Sem e-mail**: `ses_domains = {}` não cria identidade SES. Verificação de e-mail e reset de senha falham até verificar um remetente (e-mail ou domínio) e ajustar `from_address`.
- **State separado**: `envs/homolog-lite.backend.hcl` usa a chave `homolog-lite/stack.tfstate` no mesmo bucket.

Ciclo de uso (perfil AWS `plataforma` por padrão, o script recusa outra conta):

```bash
scripts/homolog-lite.sh up       # plan + confirmação + apply; recusa tfvars com valores de exemplo
# imagens no ECR e segredos (passo 5); com api_domain, também o CNAME -> alb_dns_name
scripts/homolog-lite.sh migrate  # tasks de migração da auth e da cobrança, espera exit 0
scripts/homolog-lite.sh smoke    # via api_base_url: health auth/billing, JWKS, webhook com token inválido = 401
scripts/homolog-lite.sh down     # destroy + lista o que ainda tem Environment=homolog
scripts/homolog-lite.sh status   # recursos com a tag e custo do mês por serviço
```

- **Estimativa de custo** (ordem de grandeza, confirmar na AWS Pricing Calculator): o perfil elimina NAT (~US$ 33/mês + tráfego), WAF, ElastiCache, 6 interface endpoints x 2 AZs e usa Spot (~70% menos em Fargate). Restam principalmente ALB, 2 RDS `t4g.micro` e as tarefas Fargate, algo como US$ 2–3 por dia ligado (ALB ~US$ 0,54, 2 RDS ~US$ 0,8, IPv4 públicos e Fargate Spot). Derrubar ao fim do spike.

## Pendências e limites conhecidos

- **Pipeline CI/CD** (build, push, migração, `terraform plan` em PR) não incluído. Sugestão: GitHub Actions com OIDC para um papel de deploy por ambiente.
- **Backups entre regiões e DR:** só snapshots na própria região. Definir junto com o RPO/RTO do ADR-002.
- **APIs dos produtos** (ex.: API clínica) ficam fora desta stack. Elas consomem `commerce_event_bus_arn` e chamam a `billing-api` com `client_credentials`.
- **IPs do Asaas:** preencher `payment_webhook_allowed_cidrs` com a lista oficial. Sem ela, o webhook depende só do token de autenticação.
- **Rotação** do auth token do Redis e das chaves JWT: manual por enquanto. A senha master do RDS é rotacionada pelo próprio RDS.
- O Redis é compartilhado por ora, só com acesso da `auth-api`. Se a cobrança precisar de cache, criar outro cluster ou usar ACL por usuário.
