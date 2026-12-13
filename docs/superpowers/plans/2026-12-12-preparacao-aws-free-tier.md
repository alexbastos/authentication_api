# Preparação da AWS (fase gratuita) — Plano de Implementação

> **Para agentes:** SUB-SKILL: superpowers:subagent-driven-development (tarefas de código Terraform) ou superpowers:executing-plans. Tarefas marcadas **[MANUAL]** são feitas pelo usuário no console AWS — nenhum agente executa. Toda execução de `terraform apply`/`destroy` na conta real exige confirmação explícita do usuário no momento.

**Objetivo:** deixar a conta AWS protegida, com controle de custos, state remoto do Terraform e um ambiente de homologação **efêmero e econômico**, consumindo apenas o nível gratuito/créditos da AWS — sem colocar nada em produção.

**Arquitetura:** três fases. Fase 0 = custo zero real (segurança da conta, identidade, orçamento, ferramentas locais, `terraform test` com mock). Fase 1 = recursos sempre-gratuitos ou de centavos (bucket do state, ECR, SES em sandbox, certificado ACM). Fase 2 = homologação "lite" sob demanda, paga pelos créditos: sobe para testar (ex.: spike do Asaas) e é destruída no mesmo dia.

**Tecnologias:** AWS (Organizations opcional, IAM Identity Center, Budgets, CloudTrail, S3, ECR, ECS Fargate, RDS PostgreSQL, ALB, SES, ACM, SQS, EventBridge), Terraform ≥ 1.10 (lock nativo no S3), AWS CLI v2, Docker.

**Spec:** `infra-terraform-proposta/README.md` + `envs/homolog.tfvars` (arquitetura alvo); este plano só adiciona um perfil econômico e o procedimento de preparação.

## Restrições globais

- **Modelo de gratuidade (verificar antes da Tarefa 3):** contas criadas a partir de 15/07/2025 não têm mais o "free tier de 12 meses" clássico; recebem créditos (US$ 100 na criação + até US$ 100 por atividades guiadas) e escolhem **Free plan** (até 6 meses, sem cobrança, conta suspensa ao fim se não migrar) ou **Paid plan** (créditos abatem a fatura). Serviços "always free" continuam (ex.: SQS 1 mi req/mês, SNS, Lambda, CloudTrail 1 trail de eventos de gestão, IAM, IAM Identity Center, ACM público). **Fargate, RDS, ALB, NAT Gateway, WAF, ElastiCache e IPv4 público não são sempre-gratuitos** — na prática são pagos com os créditos. Confirmar em *Billing → Free Tier / Credits* qual plano e quanto crédito a conta tem.
- **Teto de gasto:** orçamento mensal de **US$ 1,00** (alerta) e **US$ 10,00** (alerta crítico) antes de qualquer recurso pago; créditos não podem ser a única proteção.
- **Região:** `us-east-2` (Ohio), decidida pelo usuário em 2026-12-12 para homologação e produção; tfvars, backends e testes já atualizados. Consequências: dados pessoais fora do Brasil = transferência internacional (LGPD art. 33) — registrar base legal/cláusulas antes de produção; latência ~120–150 ms a partir do Brasil.
- **Organização (verificado em 2026-12-12):** a conta é membro da AWS Organization `o-g36gjlrlz0` (conta de gestão `009090000314`). Uma SCP nega toda ação regional fora de `us-east-2` e nega `sso:CreateInstance` (IAM Identity Center só pode ser ativado pela conta de gestão). Faturamento e créditos/free tier pertencem à conta de gestão (faturamento consolidado).
- **Acesso adotado:** usuário IAM `automatizy` com `AdministratorAccess` e chave de acesso (opção B), perfil CLI `plataforma`; migrar para Identity Center quando a conta de gestão o disponibilizar.
- **Conta:** `395212577266`. O perfil `default` desta máquina aponta para OUTRA conta (`201943655097`, CaptaGov) — todo comando usa `--profile` explícito e o provider Terraform recebe `allowed_account_ids = ["395212577266"]`.
- **Nunca** criar access keys para o usuário root. **Nunca** colar senha, chave ou token no chat; credenciais ficam no `~/.aws` via SSO.
- Homologação econômica: sem NAT Gateway, sem WAF, sem RDS Proxy, sem Performance Insights, Fargate Spot, 1 tarefa por serviço, `deletion_protection = false`, logs com 3 dias de retenção.
- Recurso pago que ficar no ar sem uso por mais de 24 h é falha do processo (Tarefa 9 cobre).
- Nada de produção nesta fase: `envs/prod.*` não é aplicado.

## Foco de revisão

1. **Sem NAT, tarefas em sub-rede pública precisam de IP público** — sem isso o pull do ECR e as chamadas ao Asaas falham silenciosamente (tarefa fica em PENDING). Teste: `terraform test` afirma `assign_public_ip = true` e ausência de `aws_nat_gateway` no perfil econômico.
2. **Banco exposto** — com tarefas em sub-rede pública, o RDS deve continuar em sub-rede privada e o SG só aceita origem do SG das tarefas. Teste: assert no SG do RDS e `publicly_accessible = false`.
3. **Destroy incompleto** — snapshot final, bucket com objetos ou ECR com imagens impedem o `destroy` e deixam custo para trás. Teste: perfil econômico com `skip_final_snapshot = true`, ECR com `force_delete = true` só em homolog.
4. **Fargate Spot interrompido** durante o spike — aceitável em homolog; o serviço precisa ter estratégia com base FARGATE 0 e Spot 1, e o runbook diz como forçar FARGATE se o Spot falhar.
5. **Webhook do Asaas exige HTTPS público válido** — sem domínio + ACM, o spike não roda. Tarefa 7 é pré-requisito da Tarefa 9.

---

### Tarefa 1 [MANUAL]: Proteger a conta root

- [ ] Entrar como root, ativar **MFA** (app autenticador ou chave física; de preferência duas).
- [ ] Confirmar que **não existem access keys** do root (*Security credentials*).
- [ ] Preencher contatos alternativos (Billing, Operations, Security) com e-mail da empresa.
- [ ] *Account → IAM user and role access to Billing information*: **ativar** (permite ver custos sem root).
- [ ] Guardar a senha do root e os códigos de recuperação no cofre de senhas; não usar o root no dia a dia.

**Verificação:** IAM → *Security recommendations* sem alertas para o root.

### Tarefa 2 [MANUAL]: Identidade (IAM Identity Center) e acesso por CLI

- [ ] Ativar **IAM Identity Center** em `us-east-2` (gratuito). Se pedir, ativar AWS Organizations (gratuito).
- [ ] Criar o usuário pessoal do administrador (com MFA obrigatório).
- [ ] Criar **dois permission sets**:
  - `PlataformaAdmin` — política `AdministratorAccess`, sessão de **1 h**. Usado só para Fase 1/2 (Terraform cria roles IAM, então precisa de IAM).
  - `PlataformaLeitura` — `ReadOnlyAccess` + `AWSBillingReadOnlyAccess`, sessão de 4 h. Usado para inspeção e custo.
- [ ] Atribuir os dois ao usuário, na conta.
- [ ] Anotar: **Account ID** (12 dígitos), **SSO start URL** (`https://<algo>.awsapps.com/start`), **região do Identity Center**.

**Verificação:** login pelo portal de acesso mostra a conta com os dois perfis.

### Tarefa 3 [MANUAL]: Custos — orçamento, alertas e trilha de auditoria

- [ ] *Billing → Free Tier*: anotar plano (Free/Paid), créditos e data de expiração; ativar **alertas de uso do Free Tier**.
- [ ] *Budgets*: criar **zero-spend budget** (modelo pronto) + budget mensal de **US$ 10** com alertas em 10%, 50%, 100% (real) e 100% (previsto), e-mail do administrador.
- [ ] *Cost Anomaly Detection*: monitor por serviço, alerta diário.
- [ ] *Cost Explorer*: ativar (primeira ativação leva até 24 h).
- [ ] *CloudTrail*: criar **uma** trilha multi-região só com eventos de gestão, gravando num bucket S3 novo (gratuito: 1ª trilha; o S3 custa centavos).
- [ ] *Billing preferences*: ativar faturas por e-mail.

**Verificação:** Budgets lista os dois orçamentos; CloudTrail mostra a trilha "Logging: On".

### Tarefa 4: Ferramentas locais e acesso do agente

**Arquivos:** nenhum no repositório.

- [ ] Instalar **AWS CLI v2** pelo instalador oficial (`AWSCLIV2.pkg`) e **Terraform ≥ 1.10** pelo binário oficial da HashiCorp (não há Homebrew nesta máquina) em `~/bin`.
- [ ] Usuário configura o perfil SSO (login abre o navegador; o agente não vê credenciais):

```bash
aws configure sso --profile plataforma-admin     # permission set PlataformaAdmin, região us-east-2
aws configure sso --profile plataforma-leitura   # permission set PlataformaLeitura
aws sso login --profile plataforma-leitura
```

- [ ] Verificação: `aws sts get-caller-identity --profile plataforma-leitura` → mostra a conta e o papel `AWSReservedSSO_PlataformaLeitura_*`.
- [ ] Verificação: `aws ec2 describe-regions --profile plataforma-leitura --query 'Regions[?RegionName==\`us-east-2\`]'` retorna a região.

### Tarefa 5: Validar o Terraform sem custo (mock)

**Arquivos:** correções eventuais em `infra-terraform-proposta/**`.

- [ ] `terraform fmt -check -recursive infra-terraform-proposta` → sem saída. Se houver, rodar `terraform fmt -recursive` e revisar o diff.
- [ ] Em `infra-terraform-proposta/stack`: `terraform init -backend=false && terraform validate` → `Success! The configuration is valid.`
- [ ] `terraform test` (usa `mock_provider "aws"`, não acessa a AWS) → todos os `run` passam.
- [ ] `bootstrap/`: `terraform init -backend=false && terraform validate` → válido.
- [ ] Corrigir o que falhar (primeira execução real de E0–E4) com teste correspondente; commit `fix(infra): terraform validate/test first run`.

### Tarefa 6: Perfil econômico da homologação no Terraform

**Arquivos:**
- Modificar: `infra-terraform-proposta/modules/network/{main,variables,outputs}.tf`, `modules/ecs-service/{main,variables}.tf`, `modules/alb-waf/{main,variables}.tf`, `modules/rds-postgres/{main,variables}.tf`, `modules/ecr/main.tf`, `stack/{main,variables,billing}.tf`
- Criar: `infra-terraform-proposta/envs/homolog-lite.tfvars`
- Teste: `infra-terraform-proposta/stack/tests/lite.tftest.hcl`

**Interfaces (novas variáveis no `stack`, todas com default que mantém o comportamento atual):**
- `enable_nat_gateway` (bool, default `true`) — `false` ⇒ zero `aws_nat_gateway`/`aws_eip`; tarefas ECS em sub-redes públicas com `assign_public_ip = true`; RDS/Redis continuam nas privadas.
- `enable_waf` (bool, default `true`) — `false` ⇒ sem `aws_wafv2_*` e sem log group do WAF.
- `redis_mode` (`"managed"` | `"sidecar"`, default `"managed"`) — `"sidecar"` ⇒ sem ElastiCache; contêiner `redis:7-alpine` na mesma task da auth, `REDIS_HOST=127.0.0.1`, sem TLS, senha gerada em Secrets Manager. (A auth exige Redis: `src/infrastructure/config/env.ts:141`.)
- `fargate_spot` (bool, default `false`) — `true` ⇒ estratégia de capacidade `FARGATE_SPOT` peso 1.
- `enable_flow_logs` (bool, default `true`).
- `rds_performance_insights` (bool, default `true`).
- `ecr_force_delete` (bool, default `false`).

**`envs/homolog-lite.tfvars`** = cópia de `homolog.tfvars` com: `enable_nat_gateway=false`, `enable_waf=false`, `redis_mode="sidecar"`, `fargate_spot=true`, `enable_flow_logs=false`, `rds_performance_insights=false`, `ecr_force_delete=true`, `auth_min_count=1`, `auth_max_count=1`, `auth_db.backup_days=1`, `log_retention_days=3`, `enable_interface_endpoints=false`, `deletion_protection=false`, `enable_billing=true`, `billing_checkout_enabled=false`.

- [ ] **Teste primeiro** (`lite.tftest.hcl`, `command = plan`, mock provider, `var_files = ["../envs/homolog-lite.tfvars"]`):
  - `length(module.network.nat_gateway_ids) == 0`
  - toda `aws_ecs_service` com `network_configuration[0].assign_public_ip == true` e sub-redes públicas
  - `module.auth_db` com `publicly_accessible == false` e SG aceitando só o SG das tarefas na 5432
  - nenhum `aws_wafv2_web_acl`, nenhum `aws_elasticache_replication_group`
  - `skip_final_snapshot == true`; ECR `force_delete == true`
  - `stack.tftest.hcl` e `envs.tftest.hcl` existentes continuam passando (defaults inalterados)
- [ ] Rodar `terraform test` → falha (variáveis não existem).
- [ ] Implementar as variáveis e condicionais (`count`/`for_each`), sem duplicar módulos.
- [ ] `terraform fmt`, `validate`, `test` → tudo passa.
- [ ] Atualizar `infra-terraform-proposta/README.md` com a tabela "homolog vs homolog-lite" e estimativa de custo.
- [ ] Commit `feat(infra): homolog-lite cost profile`.

### Tarefa 7 [MANUAL + agente]: Domínio, DNS, certificado e e-mail

- [ ] **[MANUAL]** Decidir o domínio de homologação. Mais barato: domínio já existente (ou registrado no Registro.br) com **DNS no próprio Registro.br** — evita a zona Route 53 (US$ 0,50/mês, não gratuita). `route53_zone_id = null` já é suportado.
- [ ] Agente (perfil admin, com confirmação): solicitar certificado ACM público (gratuito) para `api.homolog.<dominio>` com validação DNS; usuário cria o CNAME de validação no DNS.
- [ ] SES: verificar a identidade do domínio (DKIM, gratuito) — continua em **sandbox** (só envia para e-mails verificados; suficiente para homolog). O pedido de saída do sandbox fica para antes de produção.
- [ ] Atualizar `envs/homolog-lite.tfvars`: `api_domain`, `certificate_arn`, `ses_domains`, URLs reais.

**Verificação:** `aws acm describe-certificate … --query Certificate.Status` → `ISSUED`; SES mostra a identidade `Verified`.

### Tarefa 8: Bootstrap — state remoto e ECR (centavos)

- [ ] Com confirmação do usuário: `terraform -chdir=infra-terraform-proposta/bootstrap init && terraform apply` (perfil `plataforma-admin`) → cria `plataforma-tfstate-<account_id>`.
- [ ] Preencher `envs/homolog.backend.hcl` (e um `homolog-lite.backend.hcl` com `key = "homolog-lite/stack.tfstate"`) com o nome real do bucket.
- [ ] `terraform -chdir=infra-terraform-proposta/stack init -backend-config=../envs/homolog-lite.backend.hcl` → backend S3 inicializado.
- [ ] Aplicar só o ECR (`-target=module.ecr…`, com confirmação); build das imagens auth e billing para `linux/arm64` (ou a arquitetura definida em `cpu_architecture`) e push com tag = SHA do commit.
- [ ] **Custo esperado:** S3 e ECR < US$ 0,10/mês. Conferir no dia seguinte em Cost Explorer.

### Tarefa 9: Homologação lite sob demanda (créditos)

**Arquivos:** criar `infra-terraform-proposta/scripts/homolog-lite.sh` (subcomandos `up`, `smoke`, `down`, `status`) e seção no runbook.

- [ ] `up`: `terraform plan -var-file=../envs/homolog-lite.tfvars -out=lite.plan`, mostrar o resumo de recursos e **pedir confirmação**, depois `apply lite.plan`; em seguida rodar as migrações (task de migração) e o seed do catálogo da cobrança.
- [ ] `smoke`: `curl -fsS https://api.homolog.<dominio>/health/...` para auth e billing; `GET /.well-known/jwks.json`; `POST` de webhook com token inválido → 401.
- [ ] `down`: `terraform destroy -var-file=…` (com confirmação), depois `aws resourcegroupstaggingapi get-resources --tag-filters Key=environment,Values=homolog-lite` → lista vazia (exceto ECR/state, que ficam).
- [ ] `status`: lista recursos com a tag do ambiente e o custo do mês até agora (`aws ce get-cost-and-usage`).
- [ ] Executar um ciclo completo `up → smoke → down` e anotar tempo e custo do dia.
- [ ] Com o ambiente no ar, executar o **spike do Asaas** (sandbox) conforme `billing_api/docs/asaas-pendencias-spike.md` — itens #23, #24, #25 primeiro.

**Estimativa (calculada para sa-east-1; em us-east-2 os preços são ~30–40% menores — confirmar na AWS Pricing Calculator):**

| Item | homolog (atual) | homolog-lite |
|---|---|---|
| NAT Gateway + EIP | ~US$ 45/mês | 0 |
| WAF | ~US$ 10/mês | 0 |
| ElastiCache t4g.micro | ~US$ 18/mês | 0 (sidecar) |
| ALB | ~US$ 25/mês | ~US$ 25/mês |
| RDS db.t4g.micro 20 GB | ~US$ 25/mês | ~US$ 25/mês |
| Fargate (auth, billing, worker) | ~US$ 35/mês | ~US$ 12/mês (Spot) |
| IPv4 público, KMS, Secrets, logs | ~US$ 10/mês | ~US$ 12/mês |
| **Total ligado 24×7** | **~US$ 170/mês** | **~US$ 100/mês (~US$ 3,30/dia)** |

Uso sob demanda (ex.: 8 dias de testes no mês) ≈ **US$ 25–30/mês** em sa-east-1, **~US$ 15–20/mês** em us-east-2, pago pelos créditos.

## Decisões do usuário (antes das tarefas marcadas)

1. ~~Região~~ — **decidido: `us-east-2`**.
2. **Plano da conta** (Tarefa 3): Free plan (sem risco de cobrança, mas conta suspensa após 6 meses ou ao fim dos créditos) ou Paid plan com créditos. Recomendo **Paid plan + budgets da Tarefa 3**, para não interromper a homologação no meio das etapas.
3. **Domínio de homologação** (Tarefa 7).
4. **Quem executa `apply`/`destroy`**: o agente com o perfil SSO admin e confirmação a cada execução, ou somente o usuário.

## Fora de escopo

Produção, Multi-AZ, RDS Proxy, saída do sandbox do SES, CI/CD com OIDC do GitHub (próximo plano), backups com retenção longa.
