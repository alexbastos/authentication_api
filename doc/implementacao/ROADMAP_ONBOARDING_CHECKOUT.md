# Roadmap de implementação — onboarding multicliente e checkout

Acompanhamento por etapas do [plano geral](../PLANO_GERAL_ONBOARDING_E_CHECKOUT.md). Cada etapa termina em um **portão de validação**: só se avança quando todos os itens do portão estiverem marcados e a evidência registrada (link do PR, saída de teste, print ou log de homologação).

Legenda: `[ ]` pendente · `[~]` em andamento · `[x]` concluído · `[!]` bloqueado (anotar motivo)

| Etapa | Repositório | Plano detalhado | Status |
| --- | --- | --- | --- |
| E0. Fundação AWS e decisões | `infra-terraform-proposta/` (futuro projeto próprio) | [README da proposta](../../infra-terraform-proposta/README.md) | `[ ]` |
| E1. E-mail por aplicação | `authentication_api` | [Plano E1–E2](../../docs/superpowers/plans/2026-12-11-etapas-1-2-email-multicliente-e-onboarding.md) | `[ ]` |
| E2. Onboarding global | `authentication_api` | [Plano E1–E2](../../docs/superpowers/plans/2026-12-11-etapas-1-2-email-multicliente-e-onboarding.md) | `[ ]` |
| E3. Entrada no produto | `authentication_api` | [Plano E3](../../docs/superpowers/plans/2026-12-12-etapa-3-entrada-no-produto.md) | `[~]` |
| E4. Serviço de cobrança | `billing_api` (novo) | [Plano E4](../../docs/superpowers/plans/2026-12-12-etapa-4-servico-de-cobranca.md) | `[~]` |
| E5. Acesso comercial na API do produto | API clínica | [Plano E5](../../docs/superpowers/plans/2026-12-12-etapa-5-acesso-comercial.md) | `[~]` |
| E6. Painel e segundo software | `authentication_api` + painel | [Plano E6.1](../../docs/superpowers/plans/2026-12-13-etapa-6-1-configuracao-administrativa.md) | `[~]` |
| E7. Piloto e expansão | todos | [Runbook do piloto](RUNBOOK_PILOTO.md) · [Plano E7](../../docs/superpowers/plans/2026-12-13-etapa-7-piloto.md) | `[~]` |

Dependências: E1 → E2 → E3. E0 vem antes de qualquer deploy em homologação. E4 pode começar depois que o contrato de E3 estiver fechado; E3 não precisa estar em produção. E5 depende de E4. E6 pode correr em paralelo com E4/E5.

---

## Como validar em todas as etapas

| Camada | Comando / ação | Quando |
| --- | --- | --- |
| Tipos e lint | `npm run typecheck && npm run lint` | Todo commit |
| Unitários | `npm run test:unit` | Todo commit |
| Integração com Postgres real | `docker compose up -d postgres` e depois `DATABASE_URL=$DATABASE_URL_TEST npm run test:integration` | Toda tarefa que toca migração, transação, índice ou concorrência |
| Contrato HTTP | testes `*.contract.test.ts` com `app.inject` | Toda rota nova ou alterada |
| Migração | `npx prisma migrate deploy` em banco com cópia anonimizada de homologação e depois as queries de verificação da etapa | Antes de cada deploy |
| Homologação | roteiro manual da etapa (curl/Postman) com evidência anexada | Portão da etapa |
| Infra | `terraform fmt -check && terraform validate && terraform plan` | Toda mudança em `infra-terraform-proposta/` |

Registre a evidência de cada portão na seção **Registro** ao final da etapa.

---

## E0. Fundação AWS e decisões

**Objetivo:** homologação provisionada por Terraform, decisões arquiteturais registradas e spike do Asaas concluído.

Entregas
- [x] [ADR-001](../adr/ADR-001-topologia-dados-e-mensageria.md) Topologia (Aceito): RDS separado para auth e para cobrança; SQS + DLQ para webhooks; EventBridge para eventos de assinatura
- [x] [ADR-002](../adr/ADR-002-requisitos-nao-funcionais.md) Requisitos não funcionais (Proposto, números aguardam aprovação): login p95 < 300 ms, `/users/me` p95 < 150 ms, checkout start p95 < 1,5 s (inclui Asaas), RPO 5 min / RTO 1 h (preencher com os valores aprovados)
- [x] [ADR-003](../adr/ADR-003-identidade-compartilhada-entre-marcas.md) Identidade compartilhada entre marcas (Proposto; texto LGPD em rascunho, a validar pelo jurídico)
- [ ] `infra-terraform-proposta/envs/homolog` aplicado: VPC, RDS auth, Redis, ECS auth, ALB + WAF, segredos, SES
- [ ] Spike Asaas sandbox: cartão hospedado, Pix, cupom no 1º período, renovação, webhook, timeout (relatório curto)

Portão E0
- [ ] `terraform plan` sem diffs depois do `apply`
- [ ] `curl https://<dominio-homolog>/health/authentication_api` → 200
- [ ] Adaptações da app para ECS aplicadas (ver "Adaptações necessárias na aplicação" no README do Terraform): chaves JWT via variável, migração em task separada, `REDIS_TLS=true`
- [ ] Teste de conectividade: task ECS de auth **não** alcança o RDS da cobrança (security group)
- [ ] Rate limit do WAF dispara com 600 req/5 min de um IP (teste com `hey` ou `ab`)
- [ ] Relatório do spike Asaas anexado; decisão "cartão hospedado × formulário próprio" registrada

Registro: _(PRs, saídas, datas)_

---

## E1. E-mail por aplicação

**Objetivo:** cadastro, reenvio e recuperação de senha enviam e-mail com marca, remetente e link do software de origem; tokens novos guardam a aplicação.

Entregas (tarefas 1–4 do plano detalhado)
- [ ] Registro de aplicações (`AUTH_APPLICATIONS`) com compatibilidade para `AUTH_APP_URLS`/`APP_URL`
- [ ] Porta de e-mail recebe `EmailBrand`; SES e console usam URL, remetente e nome do produto (corrige o link que hoje usa a `APP_URL` global)
- [ ] `verification_tokens.application_id`, validação de correspondência na confirmação, reenvio sem invalidar o token de outra aplicação
- [ ] OpenAPI atualizado

Portão E1
- [ ] Testes unitários e de contrato verdes (anexar saída)
- [ ] Homologação: cadastro com `applicationId=vetorthoplan` e com `applicationId=segundo-app` → dois e-mails com remetente, nome e domínio de link distintos (prints)
- [ ] `applicationId=desconhecido` → 400 `AUTH_APP_URL_UNCONFIGURED` (código existente preservado)
- [ ] Cliente legado sem `applicationId` → link com `APP_URL` e remetente padrão
- [ ] Token emitido para A, confirmado com `applicationId=B` → 400; sem `applicationId` (frontend legado) → 200
- [ ] Token legado (sem `application_id`) emitido antes do deploy continua confirmando

Notas de deploy: rodar a task do migrator (`prisma migrate deploy`) ANTES de subir a nova versão da API, pois o código passa a gravar `verification_tokens.application_id`.

Rollback: substituir `AUTH_APPLICATIONS` por `AUTH_APP_URLS` com as mesmas chaves (via `auth_extra_environment` no Terraform). Remover `AUTH_APPLICATIONS` sem substituir faz os ids configurados virarem desconhecidos (400 `AUTH_APP_URL_UNCONFIGURED`). A coluna nova é anulável e pode ficar.

Registro: _(PRs, saídas, datas)_

---

## E2. Onboarding global

**Objetivo:** `POST /onboarding`, situação em `GET /users/me`, `type`/`plan` em `GET /organizations`, restrições da conta individual e aceite de convite que conclui o onboarding.

Entregas (tarefas 5–11 do plano detalhado)
- [ ] Migração aditiva (type, plan, owner_user_id, team_size, job_title, onboarding_completed_at, occupation, referral_source, user_consents, índice único parcial)
- [ ] Caso de uso transacional com lock do usuário e slug com nova tentativa
- [ ] Rota `POST /onboarding` com união discriminada
- [ ] `GET /users/me` com `onboarding` e `pendingInvitations`; `GET /organizations` com `type` e `plan`
- [ ] Restrições `INDIVIDUAL_ACCOUNT_RESTRICTED` em convite, aceite, troca de papel e remoção
- [ ] Aceite de convite conclui o onboarding na mesma transação
- [ ] Backfill de `onboarding_completed_at` e queries de verificação

Portão E2
- [ ] Integração com Postgres: 10 chamadas paralelas de `POST /onboarding` → 1 organização, 9 × 409
- [ ] Integração: segunda `INDIVIDUAL` para o mesmo dono é recusada pelo banco (índice parcial)
- [ ] Integração: falha forçada na gravação de aceites → nada gravado (rollback)
- [ ] Contrato: 400 sem gravação, 401 sem sessão, 403 sem e-mail verificado, 409 repetido
- [ ] Homologação: autônomo, clínica, usuário Google e aceite de convite de ponta a ponta no frontend do VetOrthoPlan
- [ ] Migração em cópia de homologação: `SELECT count(*) FROM users u WHERE onboarding_completed_at IS NULL AND EXISTS (SELECT 1 FROM organization_members m JOIN organizations o ON o.id=m.organization_id WHERE m.user_id=u.id AND o.is_active)` → 0
- [ ] Troca de token (`issue-organization-token`) funciona para organização `INDIVIDUAL` e a API clínica lista casos

Rollback: feature flag do frontend desliga a tela; as rotas novas não afetam as existentes; a migração é só aditiva.

Ordem de deploy: migrar (`npm run db:migrate:prod`) → deploy da API (com `TERMS_VERSION`/`PRIVACY_VERSION`) → backfill (`scripts/backfill-onboarding.sql`, idempotente, em transação) → queries de verificação (mesmo arquivo, seção `VERIFICATION`, somente `SELECT`; a primeira deve retornar 0). Documentação: seção "Onboarding" do README e OpenAPI (`/docs`), coberta por `onboarding-openapi.contract.test.ts`.

Registro: _(PRs, saídas, datas)_ — Tarefa 11: script de backfill e teste de integração (`backfill-onboarding.int.test.ts`) prontos; portão ainda não marcado.

---

## E3. Entrada no produto

**Objetivo:** a organização entra explicitamente num produto antes de receber tokens para ele; token de organização com audiência e `product_id` do produto; convite rastreado pelo software de origem e único por (organização, e-mail).

Entregas (plano detalhado)
- [x] Registro de produtos: `AUTH_PRODUCTS`, `DEFAULT_PRODUCT_ID`, `PRODUCT_ENTRY_ENFORCEMENT` (`observe` | `enforce`, default `observe`); a API não sobe com audiências em conflito
- [x] Variáveis Terraform `auth_products`, `default_product_id`, `product_entry_enforcement` (o binário `terraform` não estava disponível localmente: rodar `terraform fmt`, `validate` e `test` onde ele existir)
- [x] Migração aditiva: tabela `organization_products`, `refresh_tokens.product_id`, `org_invitations.application_id` e `revoked_at`, índice único parcial de convite pendente (a migração revoga convites pendentes duplicados pré-existentes, mantendo o mais recente)
- [x] `POST`/`GET /organizations/:orgId/products` (`OWNER`/`ADMIN` registram; qualquer membro lista; aceite dos termos do produto com escopo `product:<id>`)
- [x] `POST /auth/organizations/:orgId/token` com `{ productId }` opcional: token com audiência do produto e claim `product_id`; refresh revalida a entrada; chamada legada em `observe` registra `product_entry_would_block`
- [x] Convites com `applicationId` opcional (desconhecido → `400 AUTH_APP_URL_UNCONFIGURED`), um pendente por (organização, e-mail) → `409 INVITATION_ALREADY_PENDING`, pendente expirado é revogado ao convidar de novo
- [x] Backfill `scripts/backfill-product-entries.sql` com seção `VERIFICATION`
- [x] README (seção "Entrada no produto") e OpenAPI

Portão E3
- [ ] Organização com entrada só no produto A → token para o produto B recusado
- [ ] Usuário já concluído entra em um segundo software sem reabrir o onboarding global
- [ ] Convite rastreado pelo software de origem
- [ ] Backfill em cópia de homologação com verificação = 0: organizações ativas sem entrada no produto e convites pendentes duplicados (duas primeiras queries da seção `VERIFICATION`)
- [ ] Ensaio em homologação: `PRODUCT_ENTRY_ENFORCEMENT=observe` (logs `product_entry_would_block` acompanhados e sem ocorrências inesperadas) → `enforce`
- [ ] Antes de `enforce`: `product_entry_would_block` em zero por período sustentado e frontend chamando `POST /organizations/:orgId/products` (ou enviando `productId`) para organizações criadas após o backfill (onboarding e `POST /organizations` não criam entrada)
- [ ] `terraform fmt`, `validate` e `test` da pilha rodados onde o binário exista

Rollback: `PRODUCT_ENTRY_ENFORCEMENT=observe` volta a aceitar a chamada legada sem entrada; a migração é só aditiva (colunas nulas, tabela nova, índice parcial), sem necessidade de reverter dados.

Ordem de deploy: migrar (`npm run db:migrate:prod`) → deploy da API com `AUTH_PRODUCTS` e `PRODUCT_ENTRY_ENFORCEMENT=observe` → backfill (`psql "$DATABASE_URL" -v product_id=vetorthoplan -f scripts/backfill-product-entries.sql`, idempotente, em transação) → queries de verificação (mesmo arquivo, seção `VERIFICATION`, somente `SELECT`; as duas primeiras devem retornar 0) → acompanhar logs `product_entry_would_block` (zero sustentado) e garantir que o frontend registre a entrada de organizações novas → `PRODUCT_ENTRY_ENFORCEMENT=enforce`. Com `AUTH_PRODUCTS` definido, a audiência do produto padrão deve ser igual a `VETORTHOPLAN_AUDIENCE`. Documentação: seção "Entrada no produto" do README e OpenAPI (`/docs`).

Registro: _(PRs, saídas, datas)_ — Código concluído; portão pendente de homologação. Evidência automatizada: `backfill-product-entries.int.test.ts` (backfill, idempotência, verificação = 0), `product-entry-openapi.contract.test.ts` (contrato OpenAPI), `organization-product.contract.test.ts`, `organization-token.contract.test.ts` (inclui 403 `PRODUCT_NOT_ENABLED` para produto sem entrada), `organization-product.int.test.ts`, `product-token.int.test.ts`, `org-invitation-pending.int.test.ts`.

---

## E4. Serviço de cobrança (novo repositório)

**Objetivo:** catálogo e ofertas por `product_id`, cupons com reserva transacional, checkout idempotente (checkout hospedado do Asaas, sem dado de cartão no serviço), webhook Asaas → SQS → worker com deduplicação, assinatura e acesso comercial por `(organization_id, product_id)`, eventos `subscription.*` no EventBridge e conciliação agendada. Plano detalhado: [Plano E4](../../docs/superpowers/plans/2026-12-12-etapa-4-servico-de-cobranca.md). Código no repositório `billing_api`.

Entregas (código concluído; portão pendente de sandbox/homologação)
- [x] `billing_api`: catálogo/seed, cupons, checkout idempotente, webhook, worker, assinatura/acesso, rota interna `billing:read:<produto>`, conciliação, eventos e OpenAPI
- [x] `authentication_api`: tokens de organização passam a carregar o claim `org_role` (`OWNER|ADMIN|MEMBER|VIEWER`); a cobrança exige `OWNER`/`ADMIN` para checkout
- [x] Terraform da cobrança: `AUTH_ISSUER` (derivado do `JWT_ISSUER` da auth), `BILLING_AUDIENCE`, `BILLING_PRODUCTS`, `ASAAS_BASE_URL`, `QUEUE_DRIVER`, `EVENTS_DRIVER`, `EVENT_SOURCE`, `CHECKOUT_ENABLED`, `PORT=3100` (target group e healthcheck do contêiner na 3100), `TRUST_PROXY=1` (um salto: o ALB); variáveis `billing_products`, `asaas_base_url`, `billing_checkout_enabled`; a role do worker (usada também pela conciliação) pode enfileirar (`sqs:SendMessage`); conciliação a cada 15 minutos (o binário `terraform` não estava disponível localmente: rodar `terraform fmt`, `validate` e `test` onde ele existir)
- [x] ADR-001: contrato de eventos em `billing_api/docs/events.md`

Portão E4 — automatizado (repositório `billing_api`)
- [x] Cenários do portão em Postgres real: cartão mensal, anual com cupom, cartão recusado, Pix pago e Pix expirado; webhook repetido não estende o período duas vezes; evento antigo não reverte renovação; preço e cupom de um produto não se aplicam a outro (`src/__tests__/gate-scenarios.int.test.ts`)
- [x] Worker: deduplicação, eventos fora de ordem e publicação de eventos (`src/__tests__/worker.int.test.ts`)
- [x] Conciliação, inclusive timeout do Asaas com resultado desconhecido consultado antes de repetir (`src/__tests__/reconcile.int.test.ts`)
- [x] Contratos HTTP: `checkout.contract.test.ts`, `webhook.contract.test.ts`, `internal-access.contract.test.ts`, `billing-openapi.contract.test.ts`
- [x] Ferramenta de carga local `scripts/load-webhooks.mjs` (valida o caminho do webhook; não substitui o teste com SQS real)

Portão E4 — depende de sandbox/homologação
- [ ] Spike Asaas no sandbox: confirmar as suposições listadas em `billing_api/docs/asaas-pendencias-spike.md` (payloads, status, cabeçalho de token, checkout hospedado)
- [ ] Cartão mensal, anual com cupom `ANUAL10`, cartão recusado, Pix pago e Pix expirado no sandbox do Asaas
- [ ] Timeout do Asaas com resultado desconhecido → conciliação antes de repetir, observado em homologação
- [ ] Carga: 200 webhooks/s por 5 min com SQS real, sem perda (fila e DLQ vazia)
- [ ] `terraform fmt`, `validate` e `test` da pilha rodados onde o binário exista; `enable_billing = true` aplicado em homologação

Ordem de deploy: `enable_billing = true` com `billing_products`, `asaas_base_url` e `auth_extra_environment.JWT_ISSUER` definidos → migração (task `billing-api-migrator`) → `billing-api` → `billing-worker` → agendamento `reconcile` (a cada 15 minutos) → seed do catálogo (produto `vetorthoplan`, planos `vetorthoplan-mensal` e `vetorthoplan-anual`, cupom `ANUAL10` em homologação) → preencher os segredos (`ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` com 32 caracteres ou mais) → configurar no Asaas a URL do webhook (`/billing_api/api/v1/webhooks/asaas`) e o token (`asaas-access-token`) → conferir `/health/billing_api` e `/billing_api/health/ready`.

Rollback: `billing_checkout_enabled = false` (`CHECKOUT_ENABLED=false`) pausa novas vendas (503 `SALES_PAUSED`); webhook, worker e conciliação continuam processando o que já está em andamento. Este é o único rollback operacional da cobrança.

`enable_billing = false` **não é rollback**: destrói o banco de cobrança, a fila, o barramento e os segredos. O banco guarda registros financeiros (pagamentos, assinaturas, cupons consumidos, `webhook_events`) que precisam ser retidos para auditoria e disputas. Só como descomissionamento planejado e aprovado: fila e DLQ vazias, nenhuma assinatura ativa a conciliar, snapshot manual do RDS de cobrança tirado e conferido antes (com `deletion_protection = true` o RDS recusa a exclusão e gera o snapshot final `<nome>-billing-final`; desligar a proteção para destruir também desliga esse snapshot final, por isso o snapshot manual é obrigatório).

Notas para a E5: o consumo da rota interna exige `client_credentials` na `authentication_api` (ainda não existe). `AUTH_TOKEN_URL` e `AUTH_CLIENT_SECRET` já são injetados, mas a `billing_api` da E4 não os usa.

Registro: _(PRs, saídas, datas)_ — Código concluído; portão pendente de spike e homologação.

---

## E5. Acesso comercial na API do produto

- [x] Cliente da cobrança com `client_credentials` e escopo `billing:read:<produto>`
- [x] Cache local/Redis com TTL de 5 min e invalidação por evento — snapshots em Postgres (TTL 300 s) em `orthovetia_backend` `89fc0cc`, `d04a7ad`; consumidor SQS `python -m vetorthoplan.commercial_events_worker` em `85c2ab3`
- [x] Modo observação: registra a decisão, não bloqueia; métrica "bloquearia" — `78785f2`, `72914c0`, `38fbe0c` (métrica `vetorthoplan.commercial_access.decisions`, atributo `would_block`)
- [x] Indisponibilidade da cobrança → mantém o último período pago confirmado — `78785f2`, `363ff0e`, `42707f4`, `9d1ca30`
- Evidência de código: `authentication_api` (`91d4aa3`, `11e46f2`, `30fdec4`, `e62b654`) e `orthovetia_backend` (branch `feature/e5-acesso-comercial`, `78785f2` a `85c2ab3`); documentação em `docs/ACESSO_COMERCIAL.md` do backend clínico.
- Pendência de infraestrutura (E5 segue `[~]`): regra EventBridge (`source = billing-api`, `subscription.*`) → fila SQS com DLQ, permissões do serviço e as variáveis de ambiente (`COMMERCIAL_*`, `BILLING_*`, `AUTH_TOKEN_URL`, `COMMERCIAL_EVENTS_QUEUE_URL`) no `vetorthoplan_terraform`; cadastro do cliente `orthovetia_backend` na auth e portão em homologação (`observe` antes de `enforce`).

---

## E6. Painel e segundo software

- [x] Configuração de aplicações em banco, com precedência sobre o ambiente e fallback
  - Evidência (`authentication_api`, branch `features/checkout_onbording_E6`): `c8fcab1`, `99d54c6`, `5b308eb`, `209cc1b`, `3bdf5e8`, `4d60157`, `9cbe3e1`, `8a5cf08`, `d587b0d`, `12f873b`; documentação na seção "Configuração administrativa" do `README.md`.
- [~] `ADMIN` global com MFA, CSRF, sessão via BFF, auditoria e controle de concorrência
  - Feito no backend (E6.1): MFA (claim `amr`), auditoria e controle de concorrência (`ETag`/`If-Match`).
  - Pendente na E6.2 (painel em `authentication_frontend`): CSRF e sessão via BFF.
- [ ] Segundo software completa cadastro, onboarding, entrada no produto e checkout **sem mudança de código**

---

## E7. Piloto

- [x] Flags independentes: onboarding, vendas, bloqueio comercial
  - Evidência (branch `features/checkout_onbording_E7` nos três repositórios): `authentication_api` `17c692a` (`ONBOARDING_ENABLED`); `billing_api` `d5e52aa`, `22b8e23` (`SALES_SCOPE`, `SALES_PILOT_ORGANIZATION_IDS`); `orthovetia_backend` `b160425`, `0e847dc` (`COMMERCIAL_ENFORCE_SCOPE`, `COMMERCIAL_PILOT_ORGANIZATION_IDS`). Matriz de controles na seção 2 do [runbook](RUNBOOK_PILOTO.md).
- [ ] Compra real controlada conciliada
  - Roteiro: seções 4 e 4.1 do [runbook](RUNBOOK_PILOTO.md); depende do deploy (E0 pausada).
- [ ] Ensaio de pausa de vendas e de retorno do bloqueio ao modo observação
  - Roteiro: seções 5 e 6 do [runbook](RUNBOOK_PILOTO.md).
- [ ] Primeira renovação real acompanhada
  - Roteiro: seção 7 do [runbook](RUNBOOK_PILOTO.md).
