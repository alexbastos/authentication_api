# E4 — Serviço de cobrança (`billing_api`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar o serviço `billing_api` (repositório novo em `/Users/alex/Documents/projetos/billing_api`) com catálogo e cupons por produto, checkout idempotente com cartão/Pix hospedados no Asaas, webhook persistido → fila → worker idempotente, assinatura e acesso comercial por `(organization_id, product_id)`, eventos `subscription.*` no EventBridge e conciliação agendada; e, na `authentication_api`, o claim `org_role` no token de organização e as variáveis Terraform da cobrança.

**Architecture:** Clean Architecture igual à da `authentication_api`: `domain` (entidades e regras puras: preço, período, acesso) → `application` (portas e casos de uso) → `adapters/http` (Fastify + TypeBox) e `infrastructure` (Prisma, Asaas, SQS, EventBridge, jose). Fiação só em `src/container.ts`. Três entrypoints na mesma imagem: `dist/server.js` (API), `dist/worker.js` (fila + outbox), `dist/reconcile.js` (conciliação agendada). Organização e produto vêm **somente** de claims verificados do JWT (`org_id`, `product_id`), nunca de parâmetro do cliente.

**Tech Stack:** Node ≥ 22 / TypeScript (NodeNext, strict), Fastify 5, TypeBox, `@fastify/ajv-compiler`, `@fastify/helmet`, `@fastify/rate-limit`, `@fastify/swagger(-ui)`, Prisma 6 + Postgres 15, `jose` 6, `zod` 3, `@aws-sdk/client-sqs` e `@aws-sdk/client-eventbridge` 3, Vitest 3, Biome 1.9.

**Spec:** [PLANO_IMPLANTACAO_CHECKOUT.md](../../../doc/PLANO_IMPLANTACAO_CHECKOUT.md) (contrato e regras), [PLANO_GERAL_ONBOARDING_E_CHECKOUT.md](../../../doc/PLANO_GERAL_ONBOARDING_E_CHECKOUT.md), [ADR-001](../../../doc/adr/ADR-001-topologia-dados-e-mensageria.md), [GUIA_NOVOS_MICROSSERVICOS.md](../../GUIA_NOVOS_MICROSSERVICOS.md) (padrões de serviço), seção E4 do [roadmap](../../../doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md), [`infra-terraform-proposta/stack/billing.tf`](../../../infra-terraform-proposta/stack/billing.tf).

## Global Constraints

- **Repositórios:** tarefas 1 e 11 na `authentication_api` (branch `features/checkout_onbording_E4`); tarefas 2–10 em `/Users/alex/Documents/projetos/billing_api` (branch `features/checkout_onbording_E4`). Nunca `git stash`; nunca push.
- **Spike Asaas não feito:** o adaptador Asaas é escrito a partir da documentação pública e testado contra um servidor HTTP falso. Toda suposição sobre a API do Asaas vai em `docs/asaas-pendencias-spike.md` (billing). O domínio não conhece nada do Asaas: só `ProviderEvent` normalizado.
- **Fluxo de cartão:** checkout hospedado do Asaas para `CREDIT_CARD` e `PIX` (sem formulário próprio; nenhum dado de cartão passa pelo serviço).
- **Prefixos de rota:** API pública `/billing_api/api/v1`; interna `/billing_api/internal/v1`; saúde `GET /health/billing_api` (liveness, usada pelo ALB), `GET /billing_api/health/live`, `GET /billing_api/health/ready` (consulta o banco; 503 se falhar); docs `/billing_api/docs`.
- **Formato de erro único:** `{ "code": string, "message": string, "details": object, "trace_id": string }`; `trace_id` = `request.id`, que vem de `x-request-id` quando presente (≤128 chars, `[A-Za-z0-9._-]`) ou é gerado; a resposta sempre devolve o cabeçalho `x-request-id`.
- **Códigos HTTP/erro:** 400 `VALIDATION_ERROR`, 400 `IDEMPOTENCY_KEY_REQUIRED`, 401 `INVALID_TOKEN`, 403 `ORGANIZATION_CONTEXT_REQUIRED`, 403 `BILLING_PERMISSION_DENIED`, 403 `SCOPE_REQUIRED`, 404 `PLAN_NOT_FOUND`, 404 `CHECKOUT_NOT_FOUND`, 404 `SUBSCRIPTION_NOT_FOUND`, 404 `PRODUCT_NOT_FOUND`, 409 `CHECKOUT_IN_PROGRESS` (`details.checkoutId`), 409 `SUBSCRIPTION_ALREADY_ACTIVE`, 422 `COUPON_INVALID` (`details.reason` ∈ `NOT_FOUND|EXPIRED|NOT_YET_VALID|EXHAUSTED|NOT_APPLICABLE`), 422 `IDEMPOTENCY_KEY_REUSED`, 429 `RATE_LIMITED`, 502 `PAYMENT_PROVIDER_ERROR`, 503 `SALES_PAUSED`, 503 `NOT_READY`, 413 `PAYLOAD_TOO_LARGE`, 500 `INTERNAL_ERROR` (mensagem genérica, sem stack).
- **Dinheiro:** inteiros em centavos, moeda `BRL`. Desconto percentual = `Math.floor(price * percent / 100)`; cobrado = `price - discount`. Valor cobrado no 1º período ≥ `500` centavos, senão `COUPON_INVALID/NOT_APPLICABLE`. Preço contratado (recorrente) guardado na tentativa e na assinatura.
- **Catálogo inicial (seed):** produto `vetorthoplan`: `vetorthoplan-mensal` `MONTHLY` `6990`; `vetorthoplan-anual` `YEARLY` `69990`. Exemplo de homologação: cupom `ANUAL10`, 10 %, só `vetorthoplan-anual` → 1º período `62991`, renovação `69990`.
- **Período:** pagamento confirmado com vencimento `D` (data, 00:00 UTC) cobre `[D, D + ciclo)`; `MONTHLY` = +1 mês de calendário com recorte no fim do mês (31/01 → 28/02 ou 29/02), `YEARLY` = +12 meses. `access_until = max(period_end)` dos pagamentos `CONFIRMED` da assinatura (recalculado a cada evento, independente da ordem). `hasAccess(now) = access_until != null && now < access_until + ACCESS_GRACE_DAYS`.
- **Token de usuário (JWT da `authentication_api`):** RS256 via JWKS; `iss` = `AUTH_ISSUER`; claims obrigatórios `sub`, `org_id`, `product_id`; `aud` deve ser igual a `BILLING_PRODUCTS[product_id].audience`; `org_role` ∈ `OWNER|ADMIN|MEMBER|VIEWER` (ausente = sem permissão de escrita). Escrita de cobrança (checkout) exige `OWNER` ou `ADMIN`.
- **Token de serviço (rota interna):** RS256 via mesmo JWKS; `iss` = `AUTH_ISSUER`; `aud` = `BILLING_AUDIENCE`; sem `org_id`; escopos em `scopes` (array) ou `scope` (string separada por espaço) devem conter `billing:read:<productId>`.
- **Idempotência do checkout:** cabeçalho `Idempotency-Key` obrigatório, 8–128 chars `[A-Za-z0-9_-]`; único por `(organization_id, product_id, idempotency_key)`; hash SHA-256 de `planId|couponCode ?? ''|billingType` guardado para detectar reuso com corpo diferente.
- **Uma tentativa aberta por `(organization_id, product_id)`** (estados `PENDING|AWAITING_PAYMENT|PROCESSING`), garantida por índice único parcial no banco.
- **Webhook Asaas:** `POST /billing_api/api/v1/webhooks/asaas`, cabeçalho `asaas-access-token` comparado em tempo constante com `ASAAS_WEBHOOK_TOKEN`; corpo ≤ 64 KiB; persiste antes de responder `200 {"received":true}`; deduplica por `(provider, provider_event_id)`.
- **Variáveis de ambiente (billing):** `NODE_ENV`, `PORT` (3100), `DATABASE_URL`, `AUTH_JWKS_URL`, `AUTH_ISSUER`, `BILLING_AUDIENCE` (`billing-api`), `BILLING_PRODUCTS` (JSON `{ "<productId>": { "audience", "successUrl", "cancelUrl", "expiredUrl" } }`, URLs `https:` — `http:` só fora de produção), `ALLOWED_PRODUCTS` (opcional, CSV; se definido, toda chave de `BILLING_PRODUCTS` precisa estar nele), `ASAAS_BASE_URL` (allowlist: `https://api.asaas.com/v3`, `https://api-sandbox.asaas.com/v3`, `https://sandbox.asaas.com/api/v3`; fora de produção também `http://127.0.0.1:<porta>` e `http://localhost:<porta>`), `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` (≥ 32 chars), `ASAAS_TIMEOUT_MS` (10000), `QUEUE_DRIVER` (`sqs|memory`; `memory` proibido em produção), `WEBHOOK_QUEUE_URL` (obrigatório com `sqs`), `EVENTS_DRIVER` (`eventbridge|memory`; `memory` proibido em produção), `COMMERCE_EVENT_BUS` (obrigatório com `eventbridge`), `EVENT_SOURCE` (`billing-api`), `AWS_REGION`, `CHECKOUT_TTL_MINUTES` (60), `ACCESS_GRACE_DAYS` (0), `TRUST_PROXY` (`false`), `CHECKOUT_ENABLED` (`true`; adicionada na Tarefa 10). Validação com zod na inicialização; erro aborta o boot com mensagem que não ecoa segredos.
- **Segurança (OWASP):** helmet; CORS desligado (consumido pela BFF no servidor); Ajv estrito (`removeAdditional: false`, `additionalProperties: false` em todos os corpos); rate limit global 300/min por IP, checkout 10/min por `org_id`+IP, cupom 20/min por `org_id`+IP, webhook 20000/min por IP; logs pino JSON com `redact` de `authorization`, `asaas-access-token`, `access_token`, `idempotency-key`; nunca logar corpo de webhook nem token; URLs de retorno do checkout vêm de `BILLING_PRODUCTS` (nunca do cliente); timeout em toda chamada ao Asaas; IDs de path validados como UUID.
- **Testes:** unitários `npx vitest run` (sem banco); integração em `src/__tests__/*.int.test.ts` com `DATABASE_URL_TEST="postgresql://test:test@127.0.0.1:55432/billing_test?schema=public"` e `--no-file-parallelism`; contrato HTTP `*.contract.test.ts` com `app.inject`. Node: `export PATH=$HOME/.nvm/versions/node/v24.19.0/bin:$PATH`.
- **Commits:** mensagem convencional terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Duas requisições simultâneas de checkout com chaves diferentes para a mesma organização e produto → exatamente uma tentativa; a outra recebe 409 `CHECKOUT_IN_PROGRESS` (Tarefa 4 no repositório, Tarefa 6 na rota).
2. Mesma `Idempotency-Key` com corpo diferente → 422 `IDEMPOTENCY_KEY_REUSED`, nenhuma tentativa nova nem chamada ao provedor (Tarefa 6).
3. Webhook com token errado, sem token, corpo maior que 64 KiB ou sem `id` → 401/400 e nada persistido (Tarefa 7).
4. Token do produto A nunca enxerga plano, cupom, checkout ou assinatura do produto B, nem de outra organização: plano de B → 404 `PLAN_NOT_FOUND`, cupom de B → `COUPON_INVALID/NOT_FOUND`, checkout de outra organização → 404 (Tarefas 5 e 6).
5. Pix pago depois de a tentativa expirar (cupom já liberado) → assinatura ativada mesmo assim, sem erro (dinheiro já recebido) (Tarefa 8).

---

### Task 1: Claim `org_role` no token de organização (`authentication_api`)

**Files:**
- Modify: `src/application/ports/token-manager.port.ts`, `src/infrastructure/security/jose-token-manager.ts`, `src/application/use-cases/auth/issue-organization-token.use-case.ts`, `src/application/use-cases/auth/refresh-token.use-case.ts`, README (seção "Entrada no produto" → subseção de claims), schema/descrição OpenAPI do token de organização
- Test: testes existentes desses casos de uso e do token manager (estender)

**Interfaces:**
- Produces: claim `org_role` (`'OWNER'|'ADMIN'|'MEMBER'|'VIEWER'`) em todo access token emitido por `IssueOrganizationTokenUseCase` e no refresh de token com `organizationId`. Payload do port ganha `orgRole?: OrgRole`; `verifyAccessToken` devolve `orgRole?: OrgRole` e rejeita `org_role` que não seja um desses quatro valores.

- [ ] **Step 1: Testes que falham** — (a) emissão de token de organização → `org_role` igual ao papel do vínculo; (b) refresh depois de trocar o papel do membro de `ADMIN` para `MEMBER` → novo access token com `org_role: 'MEMBER'`; (c) `verifyAccessToken` com `org_role: 'ROOT'` ou número → lança; (d) token sem organização (login comum) não tem `org_role`.
- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run src/application/use-cases/auth src/infrastructure/security` → FAIL nos casos novos.
- [ ] **Step 3: Implementar** — emitir `org_role` a partir de `membership.role` (o refresh já relê o vínculo; usar o papel relido, nunca o do token antigo).
- [ ] **Step 4: Verde** — mesmo comando + `npx tsc --noEmit` + `DATABASE_URL_TEST=... npx vitest run src/__tests__ --no-file-parallelism` (banco `auth_test`) → tudo verde.
- [ ] **Step 5: Commit** — `feat(auth): org_role claim on organization tokens`.

### Task 2: Esqueleto do serviço `billing_api`

**Files (todos novos em `billing_api/`):** `package.json` (scripts `dev`, `build`, `start`, `start:worker`, `start:reconcile`, `typecheck`, `lint`, `test`, `test:integration`, `db:generate`, `db:migrate`, `db:migrate:prod`, `db:seed:catalog`; `overrides` de `fast-uri` iguais aos da `authentication_api`), `tsconfig.json`, `vitest.config.ts`, `biome.json`, `.gitignore` (`node_modules`, `dist`, `.env`, `coverage`), `.env.example`, `Dockerfile` (multi-stage, usuário não-root, `CMD ["node","dist/server.js"]`; alvo `migrator` com Prisma CLI), `docker-compose.yml` (postgres:15-alpine local), `src/config/env.ts`, `src/adapters/http/app.ts`, `src/adapters/http/errors.ts`, `src/adapters/http/strict-validator.ts`, `src/adapters/http/routes/health.routes.ts`, `src/server.ts`, `src/container.ts`, `prisma/schema.prisma` (só datasource/generator), `README.md` (esqueleto)
- Test: `src/config/env.test.ts`, `src/adapters/http/app.contract.test.ts`

**Interfaces:**
- Produces: `parseEnv(raw: NodeJS.ProcessEnv): BillingConfig` (todas as variáveis das Global Constraints, `BILLING_PRODUCTS` já como `Record<string, ProductBillingConfig>` com `{ audience, successUrl, cancelUrl, expiredUrl }`); `buildApp(deps: AppDeps): Promise<FastifyInstance>` onde `AppDeps` tem `config` e `readiness: () => Promise<void>` mais os casos de uso que as tarefas seguintes adicionam; classe `HttpError(statusCode, code, message, details?)` e um mapa `DomainError → HTTP` central em `errors.ts` (as tarefas seguintes registram seus erros nele); `createStrictValidator()` como na `authentication_api`.

- [ ] **Step 1: Testes que falham** — `env.test.ts`: aceita configuração mínima válida; rejeita `ASAAS_BASE_URL` fora da allowlist (inclusive `https://evil.example/v3`); rejeita `http://localhost` em produção; rejeita `QUEUE_DRIVER=memory` e `EVENTS_DRIVER=memory` em produção; rejeita `ASAAS_WEBHOOK_TOKEN` com 31 chars; rejeita `BILLING_PRODUCTS` com produto fora de `ALLOWED_PRODUCTS`; rejeita URL de retorno `http:` em produção; a mensagem de erro não contém o valor de `ASAAS_API_KEY`. `app.contract.test.ts`: `GET /health/billing_api` → 200; `GET /billing_api/health/ready` → 200 com `readiness` ok e 503 `{code:'NOT_READY'}` quando lança; rota inexistente → 404 no formato de erro único com `trace_id`; `x-request-id: abc-123` → ecoado no cabeçalho e no `trace_id`; `x-request-id` inválido (com espaço) → ignorado e gerado outro; cabeçalhos do helmet presentes.
- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run` → FAIL (módulos inexistentes).
- [ ] **Step 3: Implementar** — `npm install` das dependências do Tech Stack; Fastify com `genReqId`, `requestIdHeader`, `trustProxy` de `TRUST_PROXY`, logger pino com `redact` das Global Constraints, `bodyLimit` 64 KiB, helmet, rate limit global, swagger em `/billing_api/docs`; error handler único que converte erros de validação Ajv em 400 `VALIDATION_ERROR`, 429 em `RATE_LIMITED`, `HttpError`/erros de domínio mapeados e o resto em 500 `INTERNAL_ERROR`.
- [ ] **Step 4: Verde** — `npx vitest run && npx tsc --noEmit && npx biome check src/` → verde; `docker build --target runtime .` se o Docker estiver disponível (senão registrar no relatório).
- [ ] **Step 5: Commit** — `chore: scaffold billing_api service`.

### Task 3: Domínio puro (preço, período, acesso, eventos normalizados)

**Files:** `src/domain/entities/{plan,coupon,checkout-attempt,subscription,payment}.ts`, `src/domain/services/{pricing,billing-period,subscription-ledger}.ts`, `src/domain/provider-event.ts`, `src/domain/errors.ts`
- Test: `src/domain/services/*.test.ts`

**Interfaces:**
- Produces:
  - `type BillingCycle = 'MONTHLY'|'YEARLY'`; `type BillingType = 'CREDIT_CARD'|'PIX'`.
  - `Plan { id; productId; code; name; cycle; priceCents; active }`.
  - `Coupon { id; productId; code; kind: 'PERCENT'|'AMOUNT'; value; planIds: string[] /* vazio = todos */; validFrom: Date|null; validUntil: Date|null; maxRedemptions: number|null }`.
  - `quote(plan: Plan, coupon: Coupon|null, now: Date, activeRedemptions: number): { firstAmountCents; recurringAmountCents; discountCents }` — lança `CouponInvalidError(reason)` com os motivos das Global Constraints (`NOT_FOUND` é do chamador; produto diferente do plano → `NOT_FOUND`; plano fora de `planIds` → `NOT_APPLICABLE`; cobrado < 500 → `NOT_APPLICABLE`; `activeRedemptions >= maxRedemptions` → `EXHAUSTED`).
  - `addCycle(start: Date, cycle: BillingCycle): Date` (UTC, recorte no fim do mês).
  - `CheckoutStatus = 'PENDING'|'AWAITING_PAYMENT'|'PROCESSING'|'PAID'|'FAILED'|'EXPIRED'`; `OPEN_CHECKOUT_STATUSES`.
  - `SubscriptionStatus = 'ACTIVE'|'PAST_DUE'|'CANCELED'`; `RecurrenceStatus = 'PENDING'|'PROVISIONED'`.
  - `PaymentRecord { providerPaymentId; amountCents; periodStart; periodEnd; status: 'CONFIRMED'|'REFUNDED'|'CHARGEBACK' }`.
  - `ProviderEvent` (união discriminada por `kind`): `PAYMENT_CONFIRMED { providerPaymentId; providerSubscriptionId|null; providerCustomerId|null; providerCheckoutId|null; reference|null; amountCents; dueDate: Date; paidAt: Date }`, `PAYMENT_OVERDUE { providerPaymentId; providerSubscriptionId|null; reference|null; dueDate }`, `PAYMENT_REVERSED { providerPaymentId; reason: 'REFUND'|'CHARGEBACK' }`, `CHECKOUT_CLOSED { providerCheckoutId; reference|null; outcome: 'EXPIRED'|'CANCELED' }`, `SUBSCRIPTION_CANCELED { providerSubscriptionId }`, `IGNORED { providerType: string }`.
  - `applyToLedger(state: LedgerState, event: ProviderEvent (exceto IGNORED/CHECKOUT_CLOSED), cycle: BillingCycle): { state: LedgerState; change: LedgerChange|null }` onde `LedgerState { status; accessUntil: Date|null; payments: PaymentRecord[] }` e `LedgerChange` ∈ `'ACTIVATED'|'RENEWED'|'PAST_DUE'|'CANCELED'|'ACCESS_REDUCED'` (`null` = nada mudou → nenhum evento publicado).
  - `hasAccess(accessUntil: Date|null, now: Date, graceDays: number): boolean`.

- [ ] **Step 1: Testes que falham** (valores exatos):
  - `quote` anual `69990` + 10 % → `{ firstAmountCents: 62991, recurringAmountCents: 69990, discountCents: 6999 }`; mensal `6990` sem cupom → `6990/6990/0`; `AMOUNT` 6500 sobre `6990` → `NOT_APPLICABLE` (490 < 500); cupom com `validUntil` passado → `EXPIRED`; `validFrom` futuro → `NOT_YET_VALID`; `maxRedemptions: 3`, `activeRedemptions: 3` → `EXHAUSTED`; cupom de outro produto → `NOT_FOUND`.
  - `addCycle(2027-01-31, MONTHLY)` → `2027-02-28`; `addCycle(2028-01-31, MONTHLY)` → `2028-02-29`; `addCycle(2027-03-15, YEARLY)` → `2028-03-15`.
  - Ledger: 1ª confirmação (vencimento `2027-01-10`, mensal) em estado vazio → `ACTIVATED`, `accessUntil = 2027-02-10`; a mesma confirmação repetida → `change: null`, `accessUntil` inalterado; renovação (vencimento `2027-02-10`) → `RENEWED`, `2027-03-10`; `PAYMENT_OVERDUE` antigo (vencimento `2027-02-10`, já coberto) depois da renovação → `change: null`, status `ACTIVE`; `PAYMENT_OVERDUE` com vencimento `2027-03-10` (não coberto) → `PAST_DUE`; confirmação desse pagamento depois → `RENEWED`, status `ACTIVE`; renovação chegando ANTES da 1ª confirmação (fora de ordem) → `accessUntil` final igual ao da ordem certa; estorno do último pagamento → `ACCESS_REDUCED`, `accessUntil` volta ao `periodEnd` do anterior; estorno do único pagamento → `accessUntil = periodStart` dele; `SUBSCRIPTION_CANCELED` → `CANCELED`, `accessUntil` preservado; confirmação após `CANCELED` → continua `CANCELED`, `accessUntil` estendido (pagamento recebido vale).
  - `hasAccess(2027-02-10T00:00Z, 2027-02-09T23:59Z, 0)` → true; `(…, 2027-02-10T00:00Z, 0)` → false; com `graceDays: 3` em `2027-02-12` → true.
- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run src/domain` → FAIL.
- [ ] **Step 3: Implementar** — funções puras, sem I/O, sem `Date.now()` (o tempo entra por parâmetro); `accessUntil` sempre recalculado como `max(periodEnd)` dos `CONFIRMED`.
- [ ] **Step 4: Verde** — `npx vitest run src/domain && npx tsc --noEmit`.
- [ ] **Step 5: Commit** — `feat(domain): pricing, billing periods and subscription ledger`.

### Task 4: Persistência (Prisma, migração, unidade de trabalho, seed do catálogo)

**Files:** `prisma/schema.prisma`, `prisma/migrations/20261215000000_billing_init/migration.sql`, `src/application/ports/{repositories,unit-of-work}.ts`, `src/infrastructure/prisma/{client,unit-of-work,plan.repository,coupon.repository,checkout.repository,subscription.repository,webhook-event.repository,outbox.repository}.ts`, `src/test-support/in-memory-unit-of-work.ts`, `scripts/seed-catalog.sql`
- Test: `src/__tests__/persistence.int.test.ts`, `src/__tests__/seed-catalog.int.test.ts`

**Interfaces:**
- Consumes: entidades da Tarefa 3.
- Produces tabelas (snake_case, `id uuid`): `plans` (único `(product_id, code)`), `coupons` (único `(product_id, upper(code))`, `plan_ids text[]`), `checkout_attempts` (`organization_id`, `product_id`, `plan_id`, `coupon_id?`, `user_id`, `billing_type`, `idempotency_key`, `request_hash`, `status`, `first_amount_cents`, `recurring_amount_cents`, `cycle`, `provider_checkout_id?` único, `checkout_url?`, `expires_at`, `last_error?`, timestamps; único `(organization_id, product_id, idempotency_key)`; índice único parcial `checkout_attempts_one_open` em `(organization_id, product_id) WHERE status IN ('PENDING','AWAITING_PAYMENT','PROCESSING')`), `coupon_reservations` (`coupon_id`, `checkout_attempt_id` único, `organization_id`, `status RESERVED|CONSUMED|RELEASED`), `subscriptions` (único `(organization_id, product_id)`, `plan_id`, `cycle`, `contracted_price_cents`, `status`, `recurrence_status`, `access_until?`, `provider_subscription_id?` único, `provider_customer_id?`, `billing_type`, `last_error?`), `payments` (`provider_payment_id` único, `subscription_id`, `amount_cents`, `period_start`, `period_end`, `status`), `webhook_events` (único `(provider, provider_event_id)`, `event_type`, `payload jsonb`, `status RECEIVED|PROCESSED|IGNORED|UNMATCHED|FAILED`, `attempts`, `last_error?`, `received_at`, `processed_at?`), `outbox_events` (`type`, `payload jsonb`, `created_at`, `published_at?`, `attempts`).
- Produces portas: `IUnitOfWork.run<T>(work: (tx: TxRepositories) => Promise<T>): Promise<T>`; `TxRepositories` expõe todos os repositórios ligados à transação, com estes métodos com trava: `coupons.lockById(id)` (`SELECT … FOR UPDATE`), `subscriptions.lockByOrgProduct(org, product)`, `webhookEvents.lockById(id)`, `checkouts.lockById(id)`. Fora de transação: `plans.listActiveByProduct(productId)`, `plans.findByIdForProduct(id, productId)`, `coupons.findByCode(productId, code)` (sem diferenciar maiúsculas), `coupons.countActiveReservations(couponId)` (`RESERVED`+`CONSUMED`), `checkouts.findByIdempotencyKey(org, product, key)`, `checkouts.findOpen(org, product)`, `checkouts.findByIdForOrgProduct(id, org, product)`, `checkouts.findByReferenceOrProviderId(reference|null, providerCheckoutId|null)`, `checkouts.listStale(statuses, olderThan, limit)`, `subscriptions.findByOrgProduct`, `subscriptions.findByProviderSubscriptionId`, `subscriptions.findById`, `subscriptions.listRecurrencePending(limit)`, `subscriptions.listSyncable(limit)`, `webhookEvents.insertIfAbsent(...)` → `{ id, inserted: boolean, status }`, `webhookEvents.listRequeueable(olderThan, maxAttempts, limit)`, `webhookEvents.recordFailure(id, error)`, `outbox.add(type, payload)`, `outbox.claimBatch(limit)` (`FOR UPDATE SKIP LOCKED`, só `published_at IS NULL`), `outbox.markPublished(ids)`, `outbox.markFailed(ids)`. Erro de violação do índice `checkout_attempts_one_open` vira `CheckoutInProgressError` e do único de idempotência vira `IdempotencyConflictError` (discriminar pelo `meta.target` real que o Prisma devolve — conferir no teste).
- `scripts/seed-catalog.sql`: idempotente (`ON CONFLICT DO NOTHING`), insere os dois planos das Global Constraints; o cupom `ANUAL10` fica comentado como exemplo de homologação.

- [ ] **Step 1: Criar o banco de teste** — `/usr/local/bin/docker exec authapi-e3-test-pg createdb -U test billing_test` (ignorar "already exists").
- [ ] **Step 2: Testes que falham** — integração: 10 reservas concorrentes de cupom com `maxRedemptions: 3` (cada uma em `uow.run` com `lockById` + contagem + inserção) → exatamente 3 `RESERVED`; duas inserções concorrentes de tentativa aberta para a mesma `(org, product)` com chaves diferentes → uma grava, a outra lança `CheckoutInProgressError`; mesma chave duas vezes → `IdempotencyConflictError`; tentativa `EXPIRED` não bloqueia nova tentativa; `insertIfAbsent` duas vezes com o mesmo `provider_event_id` → segunda `inserted: false`; `outbox.claimBatch` em duas transações concorrentes não devolve a mesma linha; rollback: erro lançado dentro de `uow.run` depois de gravar → nada gravado; seed rodado duas vezes → 2 planos.
- [ ] **Step 3: Rodar e ver falhar.**
- [ ] **Step 4: Implementar** — migração SQL escrita à mão para o índice parcial e o índice `upper(code)`; `prisma migrate deploy` no banco de teste; `InMemoryUnitOfWork` com o mesmo contrato para os testes unitários das tarefas seguintes.
- [ ] **Step 5: Verde** — `DATABASE_URL_TEST=… npx vitest run src/__tests__ --no-file-parallelism && npx prisma validate && npx tsc --noEmit`.
- [ ] **Step 6: Commit** — `feat(persistence): billing schema, repositories and catalog seed`.

### Task 5: Autenticação, contexto de produto e rotas de catálogo e cupom

**Files:** `src/application/ports/token-verifier.ts`, `src/infrastructure/security/jose-token-verifier.ts`, `src/adapters/http/auth.ts` (hooks `requireUser`, `requireBillingWrite`, `requireServiceScope`), `src/application/use-cases/{list-plans,validate-coupon}.ts`, `src/adapters/http/routes/catalog.routes.ts`, `src/test-support/test-jwks.ts`
- Test: `src/infrastructure/security/jose-token-verifier.test.ts`, `src/adapters/http/catalog.contract.test.ts`, `src/application/use-cases/validate-coupon.test.ts`

**Interfaces:**
- Produces: `UserContext { userId; organizationId; productId; orgRole: OrgRole|null }`, `ServiceContext { clientId: string /* sub */; scopes: string[] }`; `ITokenVerifier.verifyUser(token): Promise<UserContext>` e `.verifyService(token): Promise<ServiceContext>` (lançam `InvalidTokenError` → 401, `OrganizationContextRequiredError` → 403); `JoseTokenVerifier(config, getKey: JWTVerifyGetKey)` — produção usa `createRemoteJWKSet(new URL(AUTH_JWKS_URL), { timeoutDuration: 5000, cooldownDuration: 30000 })`; `createTestJwks()` devolve `{ getKey, sign(claims, opts?) , serve(): Promise<{ url, close }> }`.
- Rotas: `GET /billing_api/api/v1/plans` → `{ items: [{ id, code, name, cycle, priceCents, currency: 'BRL' }] }` do produto do token (qualquer papel); `POST /billing_api/api/v1/coupons/validate` corpo `{ planId: uuid, code: string 1..64 }` → `{ planId, code, firstAmountCents, recurringAmountCents, discountCents }` ou 404 `PLAN_NOT_FOUND` / 422 `COUPON_INVALID` (só simula, não reserva).

- [ ] **Step 1: Testes que falham** — verificador: aceita token válido; rejeita assinatura de outra chave, `alg: HS256`, `iss` errado, expirado, `aud` de outro produto (token com `product_id: vetorthoplan` e `aud` do produto B → 401), `product_id` não configurado → 401, sem `org_id` → 403 `ORGANIZATION_CONTEXT_REQUIRED`, `aud: mfa-challenge` → 401; token de serviço sem o escopo → `SCOPE_REQUIRED` no hook; token de serviço com `org_id` → 401; um teste busca o JWKS por HTTP real com `serve()`. Contrato: sem `Authorization` → 401 no formato único; planos só do produto do token (semear dois produtos); `planId` de outro produto → 404; cupom de outro produto → 422 `NOT_FOUND`; corpo com campo extra → 400; cupom válido `ANUAL10` no anual → `62991`; 21ª validação de cupom no mesmo minuto para a mesma organização → 429 `RATE_LIMITED`.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar** — algoritmos permitidos `['RS256']`; o `aud` esperado é escolhido pelo `product_id` do payload decodificado e conferido de novo pelo `jwtVerify` (`audience` = valor configurado); casos de uso recebem repositórios e o relógio por injeção.
- [ ] **Step 4: Verde** — unitários + `catalog.contract.test.ts` (com Postgres) + `tsc`.
- [ ] **Step 5: Commit** — `feat(auth,catalog): JWT/JWKS verification, plans and coupon validation`.

### Task 6: Checkout idempotente e adaptador Asaas (provisório)

**Files:** `src/application/ports/payment-gateway.ts`, `src/application/use-cases/{start-checkout,get-checkout,get-subscription}.ts`, `src/infrastructure/asaas/{asaas-http-client,asaas-payment-gateway}.ts`, `src/test-support/fake-payment-gateway.ts`, `src/adapters/http/routes/checkout.routes.ts`, `docs/asaas-pendencias-spike.md`
- Test: `src/application/use-cases/start-checkout.test.ts`, `src/infrastructure/asaas/asaas-payment-gateway.test.ts` (servidor HTTP falso), `src/__tests__/checkout.contract.test.ts`

**Interfaces:**
- Produces `IPaymentGateway`:
  - `createCheckout(input: { reference: string; billingType; cycle; firstAmountCents; recurringAmountCents; description: string; expiresAt: Date; successUrl; cancelUrl; expiredUrl }): Promise<{ providerCheckoutId: string; checkoutUrl: string }>`
  - `findCheckoutByReference(reference: string): Promise<{ providerCheckoutId; checkoutUrl; state: 'OPEN'|'PAID'|'EXPIRED'|'CANCELED' } | null>`
  - `provisionRecurrence(input: { reference: string; providerCustomerId: string; billingType; cycle; amountCents; nextDueDate: Date; description }): Promise<{ providerSubscriptionId: string }>` (idempotente por `reference`)
  - `listSubscriptionPayments(providerSubscriptionId: string, since: Date): Promise<ProviderEvent[]>`
  - erros `PaymentGatewayRejectedError` (4xx definitivo) e `PaymentGatewayUnavailableError` (timeout, rede, 5xx: resultado desconhecido).
- `StartCheckoutUseCase.execute({ user: UserContext; planId; couponCode?; billingType; idempotencyKey; now })` →
  1. mesma chave existente: hash igual → devolve a tentativa existente (status atual, sem chamar o provedor; se `PROCESSING`, primeiro `findCheckoutByReference` e adota o resultado); hash diferente → `IdempotencyKeyReusedError`.
  2. assinatura da `(org, product)` com `hasAccess` verdadeiro → `SubscriptionAlreadyActiveError`.
  3. transação: `coupons.lockById` + `countActiveReservations` + `quote` + insere tentativa `PENDING` (`reference` = id da tentativa; `expiresAt = now + CHECKOUT_TTL_MINUTES`) + reserva `RESERVED`. Índice parcial → `CheckoutInProgressError` com o id da tentativa aberta.
  4. fora da transação: `createCheckout`; sucesso → `AWAITING_PAYMENT` + `checkoutUrl`; `Rejected` → `FAILED` + reserva `RELEASED` + `PaymentProviderError` (502); `Unavailable` → `PROCESSING` (resposta 202).
- Rotas (exigem `requireUser`; escrita também `requireBillingWrite`): `POST /billing_api/api/v1/checkouts` cabeçalho `Idempotency-Key`, corpo `{ planId: uuid, couponCode?: string 1..64, billingType: 'CREDIT_CARD'|'PIX' }` → 201 `CheckoutView` (ou 202 quando `PROCESSING`; 200 ao repetir a chave com tentativa já existente); `GET /billing_api/api/v1/checkouts/:checkoutId` → `CheckoutView` só se a tentativa for da `(org, product)` do token, senão 404; `GET /billing_api/api/v1/subscription` → `{ organizationId, productId, status, planCode, cycle, contractedPriceCents, accessUntil, hasAccess, recurrenceStatus }` ou 404 `SUBSCRIPTION_NOT_FOUND`. `CheckoutView = { id, status, billingType, planId, firstAmountCents, recurringAmountCents, checkoutUrl: string|null, expiresAt }`.
- Adaptador Asaas: `POST {ASAAS_BASE_URL}/checkouts` com cabeçalhos `access_token` e `User-Agent: billing-api`; `externalReference = reference`; `minutesToExpire` derivado de `expiresAt`; `callback.{successUrl,cancelUrl,expiredUrl}`; quando `firstAmountCents === recurringAmountCents`, `chargeTypes: ['RECURRENT']` com `subscription.cycle`; quando diferem, `chargeTypes: ['DETACHED']` (a recorrência é provisionada depois por `provisionRecurrence`); valores em reais com 2 casas (`cents / 100`); `AbortSignal.timeout(ASAAS_TIMEOUT_MS)`; nunca logar `access_token`. Cada suposição (campos, endpoint de busca por referência, propagação de `externalReference` ao pagamento, `checkoutSession` no pagamento, cartão em recorrência criada por API) vai em `docs/asaas-pendencias-spike.md` com "como validar no sandbox".

- [ ] **Step 1: Testes que falham** — unitários (gateway falso + `InMemoryUnitOfWork`): sucesso → `AWAITING_PAYMENT` com URL e o gateway recebe `successUrl` de `BILLING_PRODUCTS` (nunca do cliente); `Rejected` → `FAILED` e reserva liberada; `Unavailable` → `PROCESSING`; repetir a mesma chave com o mesmo corpo → mesma tentativa e o gateway chamado uma vez só; mesma chave com outro `billingType` → `IdempotencyKeyReusedError` sem chamar o gateway; repetir com tentativa `PROCESSING` → consulta `findCheckoutByReference` antes de qualquer `createCheckout`; assinatura com acesso → `SubscriptionAlreadyActiveError`. Adaptador: corpo enviado (valores `629.91`/`699.90`, `DETACHED` quando diferem), timeout → `Unavailable`, 400 → `Rejected`, 503 → `Unavailable`, `access_token` presente no cabeçalho e ausente dos logs capturados. Contrato (Postgres + gateway falso): sem `Idempotency-Key` → 400 `IDEMPOTENCY_KEY_REQUIRED`; `org_role: MEMBER` → 403 `BILLING_PERMISSION_DENIED`; sem `org_role` → 403; duas chamadas paralelas com chaves diferentes → uma 201 e uma 409 `CHECKOUT_IN_PROGRESS` com `details.checkoutId`; `GET /checkouts/:id` de outra organização → 404; `:checkoutId` que não é UUID → 400; `GET /subscription` sem assinatura → 404.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Verde** — unitários + `src/__tests__` + `tsc`.
- [ ] **Step 5: Commit** — `feat(checkout): idempotent hosted checkout with provisional Asaas gateway`.

### Task 7: Recebimento do webhook e fila

**Files:** `src/application/ports/queue.ts`, `src/application/use-cases/receive-webhook.ts`, `src/infrastructure/queue/{sqs-queue,memory-queue}.ts`, `src/infrastructure/asaas/normalize-asaas-event.ts`, `src/adapters/http/routes/webhook.routes.ts`
- Test: `src/infrastructure/asaas/normalize-asaas-event.test.ts`, `src/infrastructure/queue/sqs-queue.test.ts` (cliente SQS falso), `src/__tests__/webhook.contract.test.ts`

**Interfaces:**
- Produces `IWebhookQueue { enqueue(webhookEventId: string): Promise<void>; receive(max: number, waitSeconds: number): Promise<QueueMessage[]>; ack(m: QueueMessage): Promise<void> }`, `QueueMessage { webhookEventId; receiptHandle; receiveCount }`; mensagem SQS = JSON `{ "webhookEventId": "<uuid>" }`.
- `normalizeAsaasEvent(payload: unknown): ProviderEvent` — `PAYMENT_CONFIRMED` e `PAYMENT_RECEIVED` → `PAYMENT_CONFIRMED` (`value` reais → centavos por `Math.round(value * 100)`; `dueDate` `YYYY-MM-DD` → UTC; `paidAt` de `confirmedDate ?? paymentDate ?? clientPaymentDate`; `reference` = `externalReference`; `providerCheckoutId` = `checkoutSession`; `providerCustomerId` = `customer`; `providerSubscriptionId` = `subscription`); `PAYMENT_OVERDUE` → `PAYMENT_OVERDUE`; `PAYMENT_REFUNDED` → `PAYMENT_REVERSED/REFUND`; `PAYMENT_CHARGEBACK_REQUESTED` → `PAYMENT_REVERSED/CHARGEBACK`; `CHECKOUT_EXPIRED`/`CHECKOUT_CANCELED` → `CHECKOUT_CLOSED`; `SUBSCRIPTION_DELETED`/`SUBSCRIPTION_INACTIVATED` → `SUBSCRIPTION_CANCELED`; qualquer outro → `IGNORED`; campos obrigatórios ausentes → lança `MalformedProviderEventError`.
- `ReceiveWebhookUseCase.execute({ providerEventId, eventType, payload })` → `insertIfAbsent`; se inserido, ou se já existia com status `RECEIVED|FAILED`, chama `enqueue`; falha do `enqueue` é logada (`webhook_enqueue_failed`, só ids) e **não** muda a resposta (a conciliação reenfileira).
- Rota: `POST /billing_api/api/v1/webhooks/asaas`, sem JWT; `asaas-access-token` comparado com `timingSafeEqual` sobre SHA-256 dos dois valores; schema mínimo `{ id: string 1..128, event: string 1..64, … }` (aceita campos adicionais do provedor — exceção documentada à regra de `additionalProperties: false`); `bodyLimit` 64 KiB → 413 no formato único; rate limit 20000/min por IP.

- [ ] **Step 1: Testes que falham** — normalizador com payloads de exemplo da documentação Asaas (guardar em `src/infrastructure/asaas/__fixtures__/`); `value: 629.91` → `62991`; evento desconhecido → `IGNORED`. Contrato: token correto → 200 e linha em `webhook_events` + 1 mensagem na fila em memória; repetido → 200, uma linha só; token errado/ausente → 401 e 0 linhas; corpo sem `id` → 400 e 0 linhas; corpo de 70 KiB → 413 e 0 linhas; fila que lança → ainda 200 e linha gravada com `RECEIVED`; log capturado não contém o token nem o corpo.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar** — `SqsQueue` com `@aws-sdk/client-sqs` (`ReceiveMessage` com `WaitTimeSeconds`, `AttributeNames: ['ApproximateReceiveCount']`); `MemoryQueue` para dev/testes.
- [ ] **Step 4: Verde.**
- [ ] **Step 5: Commit** — `feat(webhook): authenticated Asaas webhook persisted then queued`.

### Task 8: Worker, outbox no EventBridge e consulta de acesso comercial

**Files:** `src/application/use-cases/{process-provider-event,publish-outbox,get-commercial-access}.ts`, `src/application/ports/event-publisher.ts`, `src/infrastructure/events/{eventbridge-publisher,memory-publisher}.ts`, `src/worker.ts`, `src/adapters/http/routes/internal.routes.ts`, `docs/events.md`
- Test: `src/application/use-cases/process-provider-event.test.ts`, `src/__tests__/worker.int.test.ts`, `src/__tests__/internal-access.contract.test.ts`, `src/infrastructure/events/eventbridge-publisher.test.ts`

**Interfaces:**
- `ProcessProviderEventUseCase.execute(webhookEventId: string, now: Date)`, tudo em `uow.run`:
  1. `webhookEvents.lockById`; status `PROCESSED|IGNORED` → retorna sem efeito.
  2. normaliza; `IGNORED` → marca `IGNORED`.
  3. resolve o alvo: `reference` → tentativa (ou assinatura, quando a referência é o id de uma assinatura provisionada por nós); senão `providerSubscriptionId` → assinatura; senão `providerCheckoutId` → tentativa. Nada encontrado → `UNMATCHED` (sem lançar).
  4. `CHECKOUT_CLOSED` → tentativa aberta vira `EXPIRED` e reserva `RELEASED`; tentativa já `PAID` não muda.
  5. pagamento de tentativa → `subscriptions.lockByOrgProduct` (cria se não existir; reaproveita a linha se existir), `applyToLedger`, grava `payments`, tentativa → `PAID`, reserva → `CONSUMED` (mesmo se estava `RELEASED`: pagamento recebido prevalece), `recurrence_status = PROVISIONED` se `providerSubscriptionId` presente, senão `PENDING`; guarda `provider_customer_id`.
  6. demais eventos → `applyToLedger` sobre a assinatura travada.
  7. `change != null` → `outbox.add('subscription.' + change.toLowerCase(), SubscriptionEventDetail)`.
  8. marca `PROCESSED`. Erro inesperado → a transação desfaz, `recordFailure` em transação separada, e o erro sobe (a mensagem volta para a fila; após 5 recebimentos o SQS manda para a DLQ).
- `SubscriptionEventDetail = { version: 1, eventId: uuid, occurredAt: ISO, organizationId, productId, status, accessUntil: ISO|null, planCode, change }`; `detail-type` = `subscription.activated|renewed|past_due|canceled|access_reduced`; `source` = `EVENT_SOURCE`. `docs/events.md` documenta o contrato, a entrega "pelo menos uma vez", a ausência de ordem e a regra "evento é dica de invalidação; a fonte de verdade é a rota interna".
- `PublishOutboxUseCase.execute()` — `claimBatch(50)`, `PutEvents` em lotes de 10, marca publicados os que o EventBridge aceitou e `markFailed` nos outros.
- `src/worker.ts` — laço: `receive(10, 20)` → processa cada mensagem → `ack` em sucesso; a cada 5 s `PublishOutboxUseCase`; `SIGTERM`/`SIGINT` terminam o lote atual e saem com código 0.
- Rota interna: `GET /billing_api/internal/v1/organizations/:organizationId/products/:productId/access` (`requireServiceScope('billing:read:' + productId)`; produto fora de `BILLING_PRODUCTS` → 404 `PRODUCT_NOT_FOUND`) → `{ organizationId, productId, hasAccess, status: SubscriptionStatus|null, accessUntil: ISO|null, planCode: string|null, evaluatedAt: ISO }`; sem assinatura → 200 com `hasAccess: false` e nulos.

- [ ] **Step 1: Testes que falham** — integração com Postgres + fila em memória + publicador em memória, alimentando payloads Asaas pelo `ReceiveWebhookUseCase`: (a) cartão mensal: checkout → `PAYMENT_CONFIRMED` com `externalReference` → assinatura `ACTIVE`, `accessUntil = vencimento + 1 mês`, tentativa `PAID`, 1 evento `subscription.activated`; (b) o mesmo webhook entregue de novo com outro `id` de evento e mesmo `payment.id` → `accessUntil` inalterado e nenhum evento novo; (c) `PAYMENT_OVERDUE` antigo depois da renovação → status continua `ACTIVE`; (d) Pix pago depois de a tentativa virar `EXPIRED` (cupom liberado) → assinatura ativada e reserva `CONSUMED`; (e) evento sem correlação → `UNMATCHED`, sem exceção; (f) erro forçado no meio do processamento → nada gravado da assinatura, `attempts = 1`, `last_error` preenchido, exceção propagada; (g) dez processamentos concorrentes do mesmo evento → uma única linha em `payments` e um único evento no outbox; (h) organização X assinante do produto A: acesso de X em B → `hasAccess: false`. Contrato interno: token de serviço com `billing:read:vetorthoplan` → 200; escopo de outro produto → 403 `SCOPE_REQUIRED`; token de usuário (com `org_id`) → 401; produto desconhecido → 404. Publicador: cliente EventBridge falso com uma entrada falhando → só as aceitas marcadas.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Verde.**
- [ ] **Step 5: Commit** — `feat(worker): idempotent provider event processing, outbox and commercial access`.

### Task 9: Conciliação agendada

**Files:** `src/application/use-cases/reconcile.ts`, `src/reconcile.ts`
- Test: `src/application/use-cases/reconcile.test.ts`, `src/__tests__/reconcile.int.test.ts`

**Interfaces:**
- `ReconcileUseCase.execute(now: Date): Promise<ReconcileSummary>` com `ReconcileSummary = { adopted, failed, expired, requeued, provisioned, synced, errors }`; cada passo com lote de até 100 e erro de um item não interrompe os outros:
  1. tentativas `PENDING|PROCESSING` com `updated_at < now - 2 min` → `findCheckoutByReference`: `OPEN` → `AWAITING_PAYMENT` + URL; `PAID` → `AWAITING_PAYMENT` (o webhook ou o passo 5 conclui); `EXPIRED|CANCELED` → `EXPIRED` + liberar reserva; `null` → `FAILED` + liberar reserva; `Unavailable` → pula (conta em `errors`).
  2. `AWAITING_PAYMENT` com `expires_at < now - 5 min` → mesma consulta; só não expira se o provedor disser `PAID`.
  3. `webhook_events` `RECEIVED|FAILED` com `received_at < now - 2 min` e `attempts < 5`, e `UNMATCHED` com menos de 24 h → `enqueue`.
  4. assinaturas `recurrence_status = PENDING` com `provider_customer_id` → `provisionRecurrence({ reference: subscription.id, nextDueDate: accessUntil, amountCents: contracted_price_cents, … })` → `PROVISIONED` + `provider_subscription_id`; falha → `last_error`, continua `PENDING`. Nunca cria cobrança imediata (`nextDueDate` = `accessUntil`).
  5. assinaturas `ACTIVE|PAST_DUE` com `provider_subscription_id` → `listSubscriptionPayments(id, accessUntil - 1 ciclo)` → cada evento vira `webhook_events` sintético (`provider = 'asaas-reconcile'`, `provider_event_id = '<paymentId>:<kind>'`) via `ReceiveWebhookUseCase` (mesmo caminho idempotente).
- `src/reconcile.ts` — roda uma vez, loga `ReconcileSummary` em JSON (`event: 'reconcile_summary'`), sai 0 (ou 1 se `errors > 0`).

- [ ] **Step 1: Testes que falham** — unitários com gateway falso para cada ramo dos passos 1–5, inclusive: recorrência provisionada com `nextDueDate` igual ao `accessUntil` (sem cobrança imediata) e chamada repetida não provisiona duas vezes; `Unavailable` não altera estado. Integração: tentativa `PROCESSING` cujo checkout existe no provedor → adotada, sem novo `createCheckout` (cenário "timeout do Asaas com resultado desconhecido → conciliação antes de repetir"); Pix expirado (tentativa `AWAITING_PAYMENT` vencida, provedor `EXPIRED`) → `EXPIRED`, reserva liberada, nenhuma assinatura.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Verde.**
- [ ] **Step 5: Commit** — `feat(reconcile): scheduled reconciliation with the payment provider`.

### Task 10: Contrato, cenários do portão e documentação do serviço

**Files:** `src/__tests__/{billing-openapi.contract.test.ts,gate-scenarios.int.test.ts}`, `scripts/load-webhooks.mjs`, `README.md`, `docs/runbook.md`, `.env.example`
- Test: os dois arquivos acima

**Interfaces:**
- Consumes: tudo das tarefas 2–9.

- [ ] **Step 1: Testes que falham** — `billing-openapi.contract.test.ts`: `/billing_api/docs/json` lista todas as rotas públicas e internas com os códigos de resposta das Global Constraints e os esquemas `CheckoutView`, erro único e acesso. `gate-scenarios.int.test.ts` (Postgres, gateway falso, fila e publicador em memória, ponta a ponta pela HTTP API e pelo webhook): cartão mensal aprovado cobra `6990` e agenda recorrência; anual com `ANUAL10` cobra `62991` no 1º período e provisiona recorrência de `69990`; cartão recusado (checkout expira sem pagamento) → sem acesso; Pix pago → acesso; Pix expirado → tentativa `EXPIRED` sem recorrência; webhook repetido não estende o período duas vezes; evento antigo não reverte renovação; preço e cupom do produto A inaplicáveis ao B; usuário `MEMBER` não contrata; estorno reduz o acesso.
- [ ] **Step 2: Rodar e ver falhar** (só o que ainda não existir; se tudo passar de primeira, registrar no relatório).
- [ ] **Step 3: Escrever** `scripts/load-webhooks.mjs` (Node puro, sem dependência nova: N req/s por D segundos com `id` único por requisição, contando status), `README.md` (o que o serviço faz, variáveis, como rodar API/worker/conciliação, testes, deploy: migrator → API → worker → regra do EventBridge Scheduler; tabela de erros), `docs/runbook.md` (localizar tentativa por referência, reprocessar DLQ com `aws sqs start-message-move-task`, pausar vendas — desligar a rota de checkout por `CHECKOUT_ENABLED=false`, que esta tarefa adiciona ao `env.ts` com default `true` e retorno 503 `SALES_PAUSED` — alarmes e retenção de `webhook_events` (proposta: 400 dias, a aprovar)).
- [ ] **Step 4: Verde** — suíte inteira (`npx vitest run` e `src/__tests__`), `tsc`, `biome`; rodar `load-webhooks.mjs` localmente contra a API com fila em memória a 200 req/s por 30 s e anexar o resultado no relatório (o portão de 5 min com SQS real fica para homologação).
- [ ] **Step 5: Commit** — `docs: billing contract, gate scenarios, runbook and load script`.

### Task 11: Terraform da cobrança, roadmap e ADR (`authentication_api`)

**Files:** `infra-terraform-proposta/stack/billing.tf`, `infra-terraform-proposta/stack/variables.tf`, `infra-terraform-proposta/envs/homolog.tfvars`, `infra-terraform-proposta/envs/prod.tfvars`, `infra-terraform-proposta/README.md`, `doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md`, `doc/adr/ADR-001-topologia-dados-e-mensageria.md`

**Interfaces:**
- Consumes: nomes de variáveis da Global Constraints.

- [ ] **Step 1:** `billing_common_env` ganha `AUTH_ISSUER` (mesmo valor do `JWT_ISSUER` da auth), `BILLING_AUDIENCE`, `BILLING_PRODUCTS = jsonencode(var.billing_products)` (chaves camelCase), `ALLOWED_PRODUCTS` (já existe), `ASAAS_BASE_URL = var.asaas_base_url`, `QUEUE_DRIVER = "sqs"`, `EVENTS_DRIVER = "eventbridge"`, `EVENT_SOURCE = "billing-api"`, `CHECKOUT_ENABLED = var.billing_checkout_enabled`; `AUTH_TOKEN_URL` e `AUTH_CLIENT_SECRET` ficam com comentário "uso na E5 (client_credentials); a billing_api da E4 não os lê". Variáveis novas: `billing_products` (`map(object({ audience, success_url, cancel_url, expired_url }))`, default `{}`, validação de `https://`), `asaas_base_url` (validação contra a allowlist de produção/sandbox), `billing_checkout_enabled` (bool, default `true`). `homolog.tfvars` com `vetorthoplan` apontando para o sandbox; `prod.tfvars` com `api.asaas.com`. Health check do serviço continua `/health/billing_api`.
- [ ] **Step 2:** roadmap: E4 com link para este plano, status `[~]`, entregas marcadas, portão com o que é automatizado (citar os testes) e o que depende de sandbox/homologação, notas de deploy e rollback; ADR-001: pendência do contrato de eventos aponta para `billing_api/docs/events.md`.
- [ ] **Step 3:** se `terraform` existir, `terraform fmt -check -recursive infra-terraform-proposta && terraform -chdir=infra-terraform-proposta/stack validate`; senão registrar no relatório. Conferir sintaxe HCL à mão.
- [ ] **Step 4: Commit** — `chore(infra,docs): billing service configuration and E4 roadmap`.
