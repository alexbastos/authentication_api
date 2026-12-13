# E5 — Acesso comercial na API do produto — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a API clínica (`orthovetia_backend`, produto `vetorthoplan`) passa a decidir o acesso comercial de cada organização consultando a `billing_api` com um token de serviço (`client_credentials` emitido pela `authentication_api`), com cache de 5 min invalidado por eventos `subscription.*`, modo observação e fallback para o último período pago confirmado.

**Architecture:** duas metades. (A) `authentication_api` ganha o grant `client_credentials` para clientes de serviço cadastrados com uma audiência permitida e escopos explícitos; o token de serviço tem `tokenUse: "service"` e nunca carrega `org_id`. (B) `orthovetia_backend` (pacote Python `vetorthoplan`) ganha um módulo de acesso comercial em clean architecture: política pura no `domain`, casos de uso e portas no `application`, adaptadores (HTTP da cobrança, token de serviço, Postgres, SQS, métricas) no `infrastructure`, e uma dependência FastAPI no `api` aplicada aos routers clínicos.

**Tech Stack:** A: Node 22, TypeScript, Fastify + TypeBox, Prisma 6, jose, vitest. B: Python 3.12, FastAPI, SQLAlchemy async + Alembic, httpx, PyJWT, boto3 (SQS), opentelemetry-api, pytest, ruff.

**Spec:** `doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md` seção "E5. Acesso comercial na API do produto" e "Notas para a E5"; contrato da cobrança em `../billing_api/docs/events.md` (rota interna e eventos). ADR-001 (`doc/adr/ADR-001-topologia-dados-e-mensageria.md`).

**Repositórios e branches:**
- Tarefas 1–3: `/Users/alex/Documents/projetos/authentication_api`, branch atual `features/checkout_onbording_E5`.
- Tarefas 4–9: `/Users/alex/Documents/projetos/orthovetia/orthovetia_backend`, branch nova `feature/e5-acesso-comercial` criada a partir de `master`.

## Global Constraints

- Contrato da cobrança (não mudar a `billing_api`): `GET {BILLING_API_BASE_URL}/billing_api/internal/v1/organizations/{organizationId}/products/{productId}/access`, `Authorization: Bearer <token de serviço>`. Resposta 200: `{organizationId, productId, hasAccess, status: "ACTIVE"|"PAST_DUE"|"CANCELED"|null, accessUntil: ISO-8601|null, planCode: string|null, evaluatedAt: ISO-8601}`. Erros: `401 INVALID_TOKEN`, `403 SCOPE_REQUIRED`, `404 PRODUCT_NOT_FOUND`, `429`.
- Token de serviço aceito pela cobrança: RS256 via JWKS da auth, `iss` = `JWT_ISSUER` da auth, `aud` = `billing-api`, `sub` = client_id, `exp` obrigatório, escopos em `scopes` (array) — escopo exigido `billing:read:vetorthoplan`. **Nunca** `org_id` (a cobrança rejeita com `service_token_with_org`).
- Eventos (`detail-type` `subscription.activated|renewed|past_due|canceled|access_reduced`, `source` `billing-api`, `detail.version` `1`, `detail.organizationId`, `detail.productId`, `detail.eventId`): entrega pelo menos uma vez e fora de ordem; **são só dica de invalidação** — nunca derivar estado do evento.
- Cache: TTL de **300 s** por `(organization_id, product_id)`; evento invalida; após invalidação a próxima requisição consulta a cobrança.
- Modo observação: registra a decisão e **nunca bloqueia**; métrica de "bloquearia" (`would_block`).
- Cobrança indisponível (timeout, erro de rede, 5xx, 429, 401 persistente, 403, 404): mantém o **último período pago confirmado** — permite se o último snapshot confirmado tem `access_until > agora`; sem snapshot confirmado, decisão `UNKNOWN` (nega em `enforce`).
- Produto da API clínica: `vetorthoplan`. Cliente de serviço cadastrado na auth: nome `orthovetia_backend` (o `clientId` é gerado pela auth no cadastro).
- OWASP: segredos (`client_secret`, tokens) nunca em log nem em resposta de erro; segredo de cliente só com hash bcrypt; erros de autenticação de cliente genéricos (`INVALID_CLIENT`); `Cache-Control: no-store` na resposta de token; rate limit no `/oauth/token`; HTTPS obrigatório para URLs de saída fora de `local`/`test`; timeout em toda chamada de saída; validação estrita de entrada (TypeBox `additionalProperties: false`; Pydantic).
- Clean architecture: em B, `domain` não importa `fastapi`, `sqlalchemy`, `httpx`, `boto3`, `vetorthoplan.application|infrastructure|api` (teste `tests/architecture/test_dependencies.py`); `application` só depende de `domain` e das próprias portas. Em A, regra nova fica em use case + porta; controller só traduz HTTP.
- Verificação A: `npm run typecheck && npm run lint && npx vitest run <arquivos tocados>`. Verificação B: `.venv/bin/python -m pytest -q` e `.venv/bin/ruff check <arquivos tocados>` (há 2 avisos de ruff pré-existentes em outros arquivos; não aumentar).
- Commits pequenos, mensagem convencional, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Sem push.

## Review Focus

1. **Cobrança responde 403/404 por configuração errada** (escopo ou produto) — deve virar "indisponível" (fallback + log de erro), nunca "sem acesso". Teste na Tarefa 7.
2. **Token de serviço expira ou é revogado entre chamadas / chamadas concorrentes** — 401 da cobrança renova o token uma única vez e repete; renovação concorrente faz uma só chamada ao `/oauth/token`. Testes na Tarefa 7.
3. **`hasAccess: true` com `accessUntil: null`, ou `access_until` exatamente igual a agora** — fallback só aceita `access_until` estritamente maior que agora; `null` nunca conta como período confirmado. Testes na Tarefa 4.
4. **Evento de outro produto, de outra origem, malformado ou repetido** — ignorado ou idempotente, mensagem removida da fila sem travar o consumidor. Testes na Tarefa 9.
5. **Token de serviço usado em rota de usuário** (na auth ou na API clínica) — rejeitado com 401. Testes nas Tarefas 2 e 8.

---

## Parte A — `authentication_api`

### Task 1: Cadastro de clientes de serviço

**Files:**
- Modify: `prisma/schema.prisma` (model `ClientApp`: `serviceAudience String? @map("service_audience") @db.VarChar(100)`)
- Create: `prisma/migrations/20261215000000_client_service_audience/migration.sql` (aditiva: `ALTER TABLE "client_apps" ADD COLUMN "service_audience" VARCHAR(100);`)
- Modify: `src/domain/entities/client-app.entity.ts`, `src/infrastructure/database/repositories/*client-app*.repository.ts` (mapear o campo)
- Modify: `src/infrastructure/config/env.ts` (+ `env.test.ts`): `SERVICE_TOKEN_AUDIENCES` (CSV, default `"billing-api"`), `SERVICE_TOKEN_TTL_SECONDS` (int, default `300`, mín `60`, máx `900`)
- Modify: `src/application/use-cases/client-app/register-client-app.use-case.ts` (+ input `serviceAudience?: string`), schema/rota de cadastro (`src/adapters/http/schemas/client-app.schema.ts`), `src/container.ts` (injetar a allowlist)
- Test: `src/application/use-cases/client-app/register-client-app.use-case.test.ts`

**Interfaces:**
- Produces: `ClientApp.serviceAudience: string | null`; `RegisterClientAppUseCase(repo, hasher, allowedServiceAudiences: readonly string[])`; env `SERVICE_TOKEN_AUDIENCES: string[]`, `SERVICE_TOKEN_TTL_SECONDS: number`.

Regras de cadastro quando `grantTypes` contém `client_credentials` (cada violação → `400` com erro de domínio novo `InvalidServiceClientError` code `INVALID_SERVICE_CLIENT`):
- `grantTypes` deve ser exatamente `['client_credentials']` (cliente de serviço não mistura grant de usuário);
- `serviceAudience` obrigatório e presente em `SERVICE_TOKEN_AUDIENCES`; nunca igual à audiência padrão da auth;
- `tokenEndpointAuth` ∈ {`client_secret_basic`, `client_secret_post`} (nunca `none`);
- `redirectUrls` vazio;
- `scopes` não vazio, cada um casando `^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*:[a-z0-9-]+$` (ex.: `billing:read:vetorthoplan`).
Sem `client_credentials`, `serviceAudience` deve ser ausente.

- [ ] **Step 1: testes que falham** — `it('registers the orthovetia_backend service client with billing-api audience and billing:read:vetorthoplan')` (`name: 'orthovetia_backend'`) (retorna `clientSecret` uma vez, `grantTypes == ['client_credentials']`, `serviceAudience == 'billing-api'`); `it.each` de rejeições: audiência fora da allowlist, sem audiência, `tokenEndpointAuth: 'none'`, `redirectUrls` não vazio, mistura com `authorization_code`, escopo `billing:read` (sem produto), escopo com maiúscula; `it('rejects serviceAudience on a user-facing client')`; teste de env: default `['billing-api']`, TTL fora de 60..900 rejeitado.
- [ ] **Step 2:** `npx vitest run src/application/use-cases/client-app src/infrastructure/config/env.test.ts` → FAIL.
- [ ] **Step 3:** implementar schema, migração, entidade, repositório, env, regras no use case e campo no schema HTTP de cadastro (`serviceAudience` opcional, `maxLength: 100`).
- [ ] **Step 4:** `npx prisma generate && npm run typecheck && npx vitest run src/application/use-cases/client-app src/infrastructure/config/env.test.ts` → PASS.
- [ ] **Step 5:** commit `feat(oauth): service clients with allowed audience and scopes`.

### Task 2: Token de serviço

**Files:**
- Modify: `src/application/ports/token-manager.port.ts`, `src/infrastructure/security/jose-token-manager.ts`
- Test: `src/infrastructure/security/jose-token-manager.test.ts`

**Interfaces:**
- Consumes: env `SERVICE_TOKEN_TTL_SECONDS` (Task 1) — passado ao construtor do `JoseTokenManager` (ajustar `src/container.ts`).
- Produces: `ITokenManager.generateServiceToken(payload: { clientId: string; audience: string; scopes: string[] }): Promise<{ token: string; expiresIn: number }>`.

Claims do token: `sub = clientId`, `aud = audience`, `iss` = issuer da auth, `iat`, `exp = iat + SERVICE_TOKEN_TTL_SECONDS`, `jti` (uuid v4), `scopes` (array), `tokenUse: "service"`. Sem `email`, `role`, `sid`, `org_id`, `org_role`, `product_id`. Mesmo header (`RS256`, `kid` atual).

- [ ] **Step 1: testes que falham** — `it('signs a service token verifiable with the JWKS for the requested audience')` (verifica com `jose.jwtVerify` usando a chave pública, `audience: 'billing-api'`, confere `scopes`, `tokenUse === 'service'`, `exp - iat === 300`); `it('service token carries no user or organization claims')` (ausência de `email`, `role`, `sid`, `org_id`, `org_role`, `product_id`); `it('verifyAccessToken rejects a service token even with allowAnyAudience')`.
- [ ] **Step 2:** `npx vitest run src/infrastructure/security/jose-token-manager.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando + `npm run typecheck` → PASS.
- [ ] **Step 5:** commit `feat(oauth): service access token`.

### Task 3: Grant `client_credentials` no `/oauth/token`

**Files:**
- Create: `src/application/use-cases/oauth/client-credentials.use-case.ts` (+ `.test.ts`)
- Modify: `src/adapters/http/routes/oauth.routes.ts`, `src/adapters/http/controllers/oauth.controller.ts`, `src/container.ts`
- Modify: `src/adapters/http/routes/oauth.routes.test.ts` (contrato HTTP)
- Modify: `doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md` (marcar o primeiro item da E5) e a doc de OAuth existente, se houver seção do `/oauth/token`, com um exemplo de `client_credentials`

**Interfaces:**
- Consumes: Task 1 (`ClientApp.serviceAudience`, `grantTypes`, `scopes`, `tokenEndpointAuth`), Task 2 (`generateServiceToken`), `IHasher.compare`.
- Produces: `ClientCredentialsUseCase.execute(input: { clientId: string; clientSecret?: string; clientAuthMethod: 'basic'|'post'|'none'; scope?: string }): Promise<{ access_token: string; token_type: 'Bearer'; expires_in: number; scope: string }>`.

Regras: cliente inexistente, inativo, sem `client_credentials`, sem `serviceAudience`, método de autenticação diferente do cadastrado, segredo ausente ou inválido → `InvalidOAuthClientError` (mesma resposta para todos; comparar o segredo com bcrypt mesmo quando o cliente não existe, contra um hash fixo, para não vazar existência por tempo). `scope` ausente → todos os escopos do cliente; presente → separado por espaço, deve ser subconjunto não vazio dos escopos do cliente, senão `InvalidScopeError`. Sem refresh token, sem id_token.

HTTP: o corpo de `POST /oauth/token` vira `Type.Union` de dois objetos com `additionalProperties: false` — o atual (`grant_type: 'authorization_code'`) e `{ grant_type: 'client_credentials', client_id?: string(maxLength 100), client_secret?: string(maxLength 200), scope?: string(maxLength 1000) }`. Resposta 200 ganha `scope` opcional. Rota com `config.rateLimit: { max: 30, timeWindow: '1 minute' }`. Controller reaproveita a leitura de `Authorization: Basic` existente, despacha por `grant_type`, responde com `Cache-Control: no-store` e `Pragma: no-cache`, e registra log `oauth_client_credentials_issued` com `clientId`, `audience`, `scopes` (nunca segredo nem token). Grant desconhecido continua 400.

- [ ] **Step 1: testes que falham** — unit: `issues a billing-api token with all client scopes when scope is omitted`; `narrows to the requested subset`; `rejects scope outside the client's scopes (INVALID_SCOPE)`; `it.each` de `INVALID_CLIENT`: cliente inexistente, inativo, grant não permitido, segredo errado, método `post` para cliente `basic`; `compares a dummy hash when the client does not exist` (hasher fake registra 1 chamada). Contrato (`oauth.routes.test.ts`, `app.inject`): Basic válido → 200 com `token_type: 'Bearer'`, `expires_in: 300`, cabeçalho `cache-control` contendo `no-store`; segredo errado → 401 `INVALID_CLIENT` sem ecoar o segredo no corpo; campo extra no corpo → 400; `grant_type: 'password'` → 400; o token emitido usado como Bearer numa rota autenticada de usuário (`GET /authentication_api/api/v1/auth/me` ou a rota protegida já usada nos testes) → 401.
- [ ] **Step 2:** `npx vitest run src/application/use-cases/oauth src/adapters/http/routes/oauth.routes.test.ts` → FAIL.
- [ ] **Step 3:** implementar use case, rota, controller, container e docs.
- [ ] **Step 4:** `npm run typecheck && npm run lint && npx vitest run src/application/use-cases/oauth src/adapters/http/routes/oauth.routes.test.ts src/adapters/http/routes/organization-token.contract.test.ts` → PASS.
- [ ] **Step 5:** commit `feat(oauth): client_credentials grant for service clients`.

---

## Parte B — `orthovetia_backend` (pacote Python `src/vetorthoplan`)

Antes da Task 4: `git -C /Users/alex/Documents/projetos/orthovetia/orthovetia_backend switch -c feature/e5-acesso-comercial master`.

### Task 4: Política de acesso comercial (domain)

**Files:**
- Create: `src/vetorthoplan/domain/commercial/__init__.py`, `src/vetorthoplan/domain/commercial/access.py`
- Test: `tests/unit/domain/test_commercial_access.py`

**Interfaces:**
- Produces:
  - `@dataclass(frozen=True) class CommercialAccessSnapshot: organization_id: str; product_id: str; has_access: bool; status: str | None; access_until: datetime | None; plan_code: str | None; evaluated_at: datetime; fetched_at: datetime; invalidated_at: datetime | None`
    - `def is_fresh(self, now: datetime, ttl: timedelta) -> bool` — `invalidated_at is None and now - fetched_at < ttl`.
  - `class AccessOutcome(StrEnum): ALLOWED, DENIED, ALLOWED_FROM_LAST_PAID_PERIOD, UNKNOWN`
  - `@dataclass(frozen=True) class AccessDecision: outcome: AccessOutcome; reason: str` com `property allows -> bool` (`True` para `ALLOWED` e `ALLOWED_FROM_LAST_PAID_PERIOD`).
  - `def decide(current: CommercialAccessSnapshot | None, last_confirmed: CommercialAccessSnapshot | None, billing_available: bool, now: datetime) -> AccessDecision` — com cobrança disponível usa `current.has_access` (`reason` `"subscription_active"` / `"no_active_subscription"`); indisponível usa `last_confirmed` com `has_access` e `access_until is not None and access_until > now` → `ALLOWED_FROM_LAST_PAID_PERIOD` (`"billing_unavailable_last_paid_period"`), senão `UNKNOWN` (`"billing_unavailable_no_paid_period"`).
  - `class CommercialMode(StrEnum): OFF = "off", OBSERVE = "observe", ENFORCE = "enforce"` e `def should_block(mode: CommercialMode, decision: AccessDecision) -> bool` (só `ENFORCE` e `not decision.allows`).

- [ ] **Step 1: testes que falham** — `test_active_subscription_allows`; `test_no_subscription_denies`; `test_billing_down_uses_last_paid_period`; `test_billing_down_access_until_equal_now_is_unknown`; `test_billing_down_access_until_none_is_unknown` (com `has_access=True`); `test_billing_down_without_history_is_unknown`; `test_is_fresh_respects_ttl_and_invalidation` (299 s fresco, 300 s não, invalidado não); `test_observe_never_blocks` e `test_enforce_blocks_denied_and_unknown`. Datas sempre com `tzinfo=UTC`.
- [ ] **Step 2:** `.venv/bin/python -m pytest tests/unit/domain/test_commercial_access.py -q` → FAIL.
- [ ] **Step 3:** implementar (sem I/O, sem framework).
- [ ] **Step 4:** mesmo comando + `.venv/bin/python -m pytest tests/architecture -q` → PASS.
- [ ] **Step 5:** commit `feat(commercial): access decision policy`.

### Task 5: Casos de uso e portas (application)

**Files:**
- Create: `src/vetorthoplan/application/ports/commercial_access.py`, `src/vetorthoplan/application/use_cases/commercial_access.py`
- Modify: `src/vetorthoplan/application/use_cases/__init__.py` (exportar)
- Test: `tests/unit/application/test_commercial_access.py`

**Interfaces:**
- Consumes: Task 4; porta `Clock` existente (`application/ports/clock.py`).
- Produces (portas, `Protocol`):
  - `class CommercialAccessUnavailable(Exception)` (sem mensagem com dados sensíveis).
  - `CommercialAccessGateway.fetch(organization_id: str, product_id: str) -> CommercialAccessSnapshot` (async; levanta `CommercialAccessUnavailable`; `fetched_at` e `invalidated_at=None` preenchidos pelo adaptador).
  - `CommercialAccessSnapshotRepository`: `async get(organization_id, product_id) -> CommercialAccessSnapshot | None`; `async save(snapshot) -> None` (upsert; zera `invalidated_at`); `async get_last_confirmed(organization_id, product_id) -> CommercialAccessSnapshot | None` (último com `has_access=True`); `async invalidate(organization_id, product_id, at: datetime) -> None` (no-op se não existe).
  - `CommercialAccessObserver.record(organization_id: str, product_id: str, mode: CommercialMode, decision: AccessDecision, blocked: bool) -> None`.
- Produces (casos de uso):
  - `CheckCommercialAccess(gateway, snapshots, observer, clock, product_id: str, ttl: timedelta)`; `async execute(organization_id: str, mode: CommercialMode) -> AccessDecision` — snapshot fresco → decide sem chamar a cobrança; senão `gateway.fetch` + `snapshots.save`; `CommercialAccessUnavailable` → `decide(None, last_confirmed, False, now)`; chama `observer.record` sempre; com `mode == OFF` retorna `ALLOWED` sem I/O.
  - `InvalidateCommercialAccess(snapshots, clock)`; `async execute(organization_id: str, product_id: str) -> None`.

Repositório guarda duas linhas lógicas por chave? Não: uma linha por `(organization_id, product_id)` com o snapshot atual **e** colunas `last_paid_access_until`/`last_paid_confirmed_at` atualizadas só quando `has_access=True` — `get_last_confirmed` monta o snapshot a partir delas. (Decisão do plano: evita histórico ilimitado.)

- [ ] **Step 1: testes que falham** (fakes em memória no próprio teste) — `test_fresh_snapshot_skips_gateway`; `test_stale_snapshot_fetches_and_saves`; `test_invalidated_snapshot_fetches`; `test_gateway_unavailable_falls_back_to_last_paid_period`; `test_gateway_unavailable_without_history_is_unknown`; `test_off_mode_does_no_io`; `test_observer_records_would_block_in_observe_mode` (DENIED em observe → `blocked=False`); `test_invalidate_marks_snapshot`.
- [ ] **Step 2:** `.venv/bin/python -m pytest tests/unit/application/test_commercial_access.py -q` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando + `tests/architecture` → PASS.
- [ ] **Step 5:** commit `feat(commercial): check and invalidate use cases`.

### Task 6: Persistência do snapshot (Postgres)

**Files:**
- Modify: `src/vetorthoplan/infrastructure/database/models.py` (`CommercialAccessSnapshotModel`, tabela `commercial_access_snapshots`)
- Create: `migrations/versions/20261215_0021_commercial_access_snapshots.py` (down_revision = a revisão de `20261028_0020_format_agnostic_implant_assets.py`)
- Create: `src/vetorthoplan/infrastructure/database/commercial_access_repository.py` (`SqlAlchemyCommercialAccessSnapshotRepository(session)`)
- Test: `tests/integration/test_commercial_access_repository.py` (segue o padrão de `VETORTHOPLAN_TEST_DATABASE_URL` de `tests/integration/test_authenticated_tenant_idempotency.py`; pula sem a variável)

Tabela: PK composta `(organization_id VARCHAR(255), product_id VARCHAR(64))`; `has_access BOOLEAN NOT NULL`; `status VARCHAR(20) NULL`; `access_until TIMESTAMPTZ NULL`; `plan_code VARCHAR(100) NULL`; `evaluated_at`, `fetched_at TIMESTAMPTZ NOT NULL`; `invalidated_at TIMESTAMPTZ NULL`; `last_paid_access_until TIMESTAMPTZ NULL`; `last_paid_confirmed_at TIMESTAMPTZ NULL`. `save` usa `INSERT … ON CONFLICT (organization_id, product_id) DO UPDATE` e só sobrescreve `last_paid_*` quando `has_access` é verdadeiro. `invalidate` é `UPDATE … SET invalidated_at = :at` (idempotente). Commit fica com quem abriu a sessão (padrão do projeto).

- [ ] **Step 1: testes que falham** — `test_save_and_get_roundtrip`; `test_save_without_access_keeps_last_paid_period`; `test_invalidate_then_save_clears_invalidation`; `test_invalidate_unknown_key_is_noop`.
- [ ] **Step 2:** com banco de teste (`docker compose up -d` do projeto, se disponível) `VETORTHOPLAN_TEST_DATABASE_URL=… .venv/bin/python -m pytest tests/integration/test_commercial_access_repository.py -q` → FAIL. Sem banco disponível: registrar no relatório que os testes ficaram `skipped` e rodar `alembic upgrade head --sql` para validar a migração offline.
- [ ] **Step 3:** implementar modelo, migração e repositório.
- [ ] **Step 4:** mesmo comando → PASS (ou skipped + SQL offline gerado sem erro); suíte inteira `.venv/bin/python -m pytest -q` verde.
- [ ] **Step 5:** commit `feat(commercial): snapshot persistence`.

### Task 7: Cliente da cobrança com token de serviço

**Files:**
- Modify: `src/vetorthoplan/config/settings.py` (+ `tests/unit/config/test_settings.py`)
- Create: `src/vetorthoplan/infrastructure/commercial/__init__.py`, `service_token.py`, `billing_gateway.py`
- Test: `tests/unit/infrastructure/test_service_token.py`, `tests/unit/infrastructure/test_billing_gateway.py` (usar `httpx.MockTransport`)

**Interfaces:**
- Consumes: Task 5 (`CommercialAccessGateway`, `CommercialAccessUnavailable`), Task 4 (`CommercialAccessSnapshot`), `Clock`.
- Produces:
  - Settings: `commercial_access_mode: Literal["off","observe","enforce"] = "off"`; `commercial_product_id: str = "vetorthoplan"`; `commercial_cache_ttl_seconds: int = Field(300, ge=30, le=3600)`; `billing_api_base_url: str | None`; `auth_token_url: str | None`; `billing_client_id: str | None`; `billing_client_secret: SecretStr | None`; `billing_scope: str = "billing:read:vetorthoplan"`; `billing_timeout_seconds: float = Field(3.0, gt=0, le=15)`; `commercial_events_queue_url: str | None`. Validação: com modo ≠ `off`, exige `identity_mode == "jwt"`, `billing_api_base_url`, `auth_token_url`, `billing_client_id`, `billing_client_secret`; fora de `local`/`test` as duas URLs exigem `https://`.
  - `ClientCredentialsTokenProvider(token_url: str, client_id: str, client_secret: SecretStr, scope: str, timeout_seconds: float, client: httpx.AsyncClient | None = None)`; `async get_token() -> str`; `def invalidate() -> None`. Autentica com `client_secret_basic`, corpo `grant_type=client_credentials&scope=<scope>`; reutiliza o token até `expires_in - 30 s`; `asyncio.Lock` para uma única renovação concorrente; falha → `CommercialAccessUnavailable`.
  - `HttpCommercialAccessGateway(base_url: str, tokens: ClientCredentialsTokenProvider, clock: Clock, timeout_seconds: float, client: httpx.AsyncClient | None = None)` implementa a porta: monta a URL com `organization_id` e `product_id` codificados (`urllib.parse.quote(…, safe="")`); 200 → valida o corpo com um modelo Pydantic estrito (`organizationId`/`productId` iguais aos pedidos; datas ISO com timezone) e devolve o snapshot; 401 → `tokens.invalidate()` e repete **uma** vez; 403, 404, 429, 5xx, timeout, erro de rede, corpo inválido → `CommercialAccessUnavailable` + log de nível `error` (403/404) ou `warning` (demais) **sem** token nem segredo.

- [ ] **Step 1: testes que falham** — settings: modo `observe` sem credenciais → erro; URL `http://` em `production` → erro; `billing_client_secret` não aparece em `repr(settings)`. Token: `test_reuses_token_until_expiry_margin`; `test_concurrent_calls_fetch_once` (`asyncio.gather` de 5 → 1 requisição); `test_token_endpoint_error_is_unavailable`; `test_uses_basic_auth_and_scope`. Gateway: `test_200_maps_snapshot`; `test_401_refreshes_token_once_then_succeeds`; `test_401_twice_is_unavailable`; `test_403_and_404_are_unavailable_not_denied`; `test_429_5xx_timeout_unavailable`; `test_body_for_other_org_is_unavailable`; `test_path_segments_are_encoded` (org `"../x"` não altera o caminho).
- [ ] **Step 2:** `.venv/bin/python -m pytest tests/unit/infrastructure/test_service_token.py tests/unit/infrastructure/test_billing_gateway.py tests/unit/config -q` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** mesmo comando → PASS; `.venv/bin/ruff check src/vetorthoplan/infrastructure/commercial src/vetorthoplan/config` limpo.
- [ ] **Step 5:** commit `feat(commercial): billing gateway with client_credentials token`.

### Task 8: Gate nas rotas clínicas (api)

**Files:**
- Modify: `src/vetorthoplan/application/context.py` (`TenantContext.organization_id: str | None = None`)
- Modify: `src/vetorthoplan/api/dependencies.py` (preencher `organization_id` com o claim `org_id`; nova dependência `enforce_commercial_access`)
- Create: `src/vetorthoplan/infrastructure/commercial/observer.py` (`LoggingMetricsCommercialAccessObserver`: log estruturado `commercial_access_decision` com `organization_id`, `product_id`, `mode`, `outcome`, `reason`, `would_block`, `blocked` + contador OpenTelemetry `vetorthoplan.commercial_access.decisions` com atributos `mode`, `outcome`, `would_block`)
- Modify: `src/vetorthoplan/bootstrap.py` (aplicar `dependencies=[Depends(enforce_commercial_access)]` em `cases_router`, `image_uploads_router`, `images_router`, `plans_router`, `tplo_router`; **não** em `health_router` nem `implant_catalog_router`)
- Test: `tests/api/test_commercial_access_gate.py`

**Interfaces:**
- Consumes: Tasks 5–7.
- Produces: `async def enforce_commercial_access(context: TenantContext = Depends(get_tenant_context), settings = Depends(get_settings), session = Depends(get_database_session)) -> None` — monta `CheckCommercialAccess` (gateway e token provider como singletons de processo via `lru_cache`, como `_get_jwks_provider`), executa, faz `await session.commit()` do snapshot e, se `should_block`, levanta `HTTPException(403, detail={"code": "COMMERCIAL_ACCESS_REQUIRED", "message": "A organização não tem acesso comercial ativo ao VetOrthoPlan."})`. Modo `off` ou `identity_mode == "local"` → retorna sem I/O.

- [ ] **Step 1: testes que falham** (sobrescrever dependências com fakes via `app.dependency_overrides`, seguindo `tests/api/test_authenticated_contract.py`) — `test_off_mode_does_not_call_billing`; `test_observe_mode_allows_and_records_would_block`; `test_enforce_denies_without_subscription_with_403_code`; `test_enforce_allows_active_subscription`; `test_enforce_allows_last_paid_period_when_billing_down`; `test_enforce_unknown_when_billing_down_without_history_is_403`; `test_health_and_implant_catalog_are_not_gated`; `test_service_token_is_rejected_on_clinical_route` (token sem `org_id`/`sid`, `aud=billing-api` → 401 antes do gate).
- [ ] **Step 2:** `.venv/bin/python -m pytest tests/api/test_commercial_access_gate.py -q` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** `.venv/bin/python -m pytest -q` (suíte inteira, inclusive `tests/architecture`) → PASS; ruff limpo nos arquivos tocados.
- [ ] **Step 5:** commit `feat(commercial): commercial access gate on clinical routes`.

### Task 9: Consumidor de eventos `subscription.*` e documentação

**Files:**
- Create: `src/vetorthoplan/infrastructure/commercial/events.py` (parsing do envelope EventBridge→SQS), `src/vetorthoplan/commercial_events_worker.py` (entrypoint `python -m vetorthoplan.commercial_events_worker [--once]`)
- Test: `tests/unit/infrastructure/test_commercial_events.py`
- Modify: `README.md` e `.env.example` (variáveis novas, modos, como registrar o cliente de serviço na auth); `docs/` — criar `docs/ACESSO_COMERCIAL.md` (fluxo, modos, fallback, eventos, métricas, rollback = `COMMERCIAL_ACCESS_MODE=observe`/`off`)
- Modify: `/Users/alex/Documents/projetos/authentication_api/doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md` (E5 `[~]`, itens 2–4 marcados com evidência; nota: regra EventBridge → SQS e variáveis no `vetorthoplan_terraform` ficam como pendência de infraestrutura) — commit separado no repositório da auth.

**Interfaces:**
- Consumes: Task 5 (`InvalidateCommercialAccess`), Task 6 (repositório), settings `commercial_events_queue_url`, `commercial_product_id`.
- Produces: `def parse_subscription_event(body: str, product_id: str) -> tuple[str, str] | None` — retorna `(organization_id, product_id)` para `source == "billing-api"`, `detail-type` na lista do contrato, `detail.version == 1`, `detail.productId == product_id`, `organizationId` string não vazia ≤ 255; senão `None`. `async def run_commercial_events_worker(*, once: bool) -> None` — long polling SQS (`WaitTimeSeconds=20`, `MaxNumberOfMessages=10`, chamadas boto3 via `asyncio.to_thread`), invalida e apaga cada mensagem; `None` → log `warning` sem o corpo e apaga; erro inesperado → não apaga (volta à fila; DLQ é da infra). Sai com 0 em `SIGTERM`/`SIGINT` após o lote. Sem `commercial_events_queue_url` → erro de configuração na partida.

- [ ] **Step 1: testes que falham** — `test_parses_activated_event`; `test_ignores_other_product`; `test_ignores_other_source`; `test_ignores_unknown_detail_type_and_version`; `test_malformed_json_returns_none`; `test_worker_invalidates_and_deletes` (fila fake); `test_worker_deletes_ignored_message`; `test_worker_keeps_message_on_unexpected_error`; `test_duplicate_event_is_idempotent` (duas invalidações seguidas sem erro).
- [ ] **Step 2:** `.venv/bin/python -m pytest tests/unit/infrastructure/test_commercial_events.py -q` → FAIL.
- [ ] **Step 3:** implementar código e docs.
- [ ] **Step 4:** `.venv/bin/python -m pytest -q` → PASS; ruff limpo nos arquivos tocados.
- [ ] **Step 5:** commits `feat(commercial): subscription events invalidate access cache` (backend clínico) e `docs(roadmap): E5 progress` (auth).

## Decisões registradas

- **Cache em Postgres, não Redis.** A API clínica não tem Redis; a tabela de snapshots é compartilhada entre réplicas (invalidação por evento vale para todas) e guarda o último período pago após reinício. Custo se errado: uma consulta por PK por requisição clínica; trocar por Redis depois só muda o adaptador da porta.
- **`UNKNOWN` nega em `enforce`.** Falha fechada (OWASP A01). Clientes ativos sempre têm snapshot (TTL 5 min), então o caso só atinge quem nunca foi avaliado com a cobrança fora do ar. `enforce` é ativado só na E7.
- **Infraestrutura fora deste plano.** Regra EventBridge → SQS, fila/DLQ do consumidor e variáveis do serviço clínico ficam para o `vetorthoplan_terraform`/stack da plataforma (Terraform pausado pelo usuário em 2026-12-12).
