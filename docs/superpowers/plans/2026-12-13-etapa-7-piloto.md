# E7 — Piloto: controles independentes e runbook — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar à operação três controles independentes para o piloto — onboarding (authentication_api), vendas com grupo piloto (billing_api) e bloqueio comercial com grupo piloto (orthovetia_backend) — e um runbook do piloto com os passos operacionais.

**Architecture:** Cada serviço lê seus controles do ambiente (decisão do usuário: lista no ambiente, sem banco). A regra "esta organização está liberada?" é uma função pura de domínio em cada serviço; o adaptador HTTP só a aplica. A pausa de emergência continua sendo a flag global já existente (`CHECKOUT_ENABLED`, `COMMERCIAL_ACCESS_MODE`); o grupo piloto apenas restringe quem é atingido quando a flag global está ligada.

**Tech Stack:** authentication_api e billing_api: Node 22/TS, Fastify, zod, vitest, biome. orthovetia_backend: Python 3.12+, FastAPI, pydantic-settings, pytest, ruff.

**Spec:** `doc/PLANO_IMPLANTACAO_CHECKOUT.md` (linhas 16-18 e seção "Operação, piloto e reversão") + `doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md` seção E7 + decisões do usuário em 2026-12-13 (escopo "controles + runbook"; grupo piloto como lista de ids no ambiente; branches E7 a partir de E4/E5).

## Repositórios e branches

| Repo | Caminho | Branch de trabalho (criado pelo controlador antes da tarefa) |
| --- | --- | --- |
| authentication_api | `/Users/alex/Documents/projetos/authentication_api` | `features/checkout_onbording_E7` (já existe) |
| billing_api | `/Users/alex/Documents/projetos/billing_api` | `features/checkout_onbording_E7`, a partir de `features/checkout_onbording_E4` |
| orthovetia_backend | `/Users/alex/Documents/projetos/orthovetia/orthovetia_backend` | `features/checkout_onbording_E7`, a partir de `feature/e5-acesso-comercial` |

## Global Constraints

- Clean architecture: regra de elegibilidade em domínio (função pura, sem I/O); config em `config/env`/`settings`; aplicação da regra no adaptador HTTP/dependência. Nada de leitura de `process.env`/`os.environ` fora do módulo de config.
- OWASP: configuração inválida derruba o boot (fail closed); ids de organização validados com `^[A-Za-z0-9_-]{1,64}$`; no máximo 200 ids por lista; ids duplicados são deduplicados; espaços ao redor de cada id são removidos e itens vazios ignorados.
- Nunca logar tokens, segredos, e-mails ou payloads; o `organization_id` já é logado hoje e pode continuar.
- Defaults preservam o comportamento atual: `ONBOARDING_ENABLED=true`, `SALES_SCOPE=all`, `COMMERCIAL_ENFORCE_SCOPE=all`.
- Nomes exatos de variáveis: `ONBOARDING_ENABLED`, `SALES_SCOPE` (`all`|`pilot`), `SALES_PILOT_ORGANIZATION_IDS` (lista separada por vírgula), `COMMERCIAL_ENFORCE_SCOPE` (`all`|`pilot`), `COMMERCIAL_PILOT_ORGANIZATION_IDS` (lista separada por vírgula).
- Códigos de erro exatos: authentication_api `ONBOARDING_PAUSED` (503); billing_api `SALES_NOT_AVAILABLE` (403). `SALES_PAUSED` (503) existente não muda.
- Lista piloto vazia com escopo `pilot` é válida e significa "ninguém" (nunca "todos").
- Cada repo: testes, typecheck e lint sem diagnósticos novos nos arquivos tocados. Documentar as variáveis no README e no `.env.example` (quando o repo tiver um).
- Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca `git push`, `git stash`, `git reset`, `git checkout -- <arquivo>`, `git clean`. Não adicionar arquivos não rastreados que não sejam da tarefa (ex.: `docs/PLANO_IMPLANTACAO_IMPLANTES_BACKEND.md` no orthovetia_backend; `doc/*` e `docs/*` não rastreados na authentication_api).
- Não subir Docker nem serviços externos.

## Review Focus

1. Escopo `pilot` com lista vazia libera todo mundo por engano (fail open) — esperado: ninguém liberado. Testes em T1 e T2.
2. Id piloto com espaço, maiúscula diferente ou duplicado — esperado: espaços removidos, comparação exata (case-sensitive, ids são opacos), duplicados aceitos uma vez. Testes em T1 e T2.
3. Organização fora do piloto chega ao provedor de pagamento ou cria tentativa — esperado: 403 antes de qualquer escrita ou chamada ao gateway. Teste em T1.
4. Org fora do piloto com `COMMERCIAL_ACCESS_MODE=enforce` é bloqueada — esperado: tratada como `observe` (consulta e registra, nunca bloqueia). Teste em T2.
5. Onboarding pausado ainda cria organização se a requisição for válida — esperado: 503 `ONBOARDING_PAUSED`, nenhum registro criado, e `/me` informa `onboarding.available=false`. Teste em T3.

---

### Task 1: billing_api — vendas com grupo piloto

**Files:**
- Modify: `src/config/env.ts`, `src/config/env.test.ts`
- Create: `src/domain/services/sales-availability.ts`, `src/domain/services/sales-availability.test.ts`
- Modify: `src/adapters/http/routes/checkout.routes.ts`, `src/adapters/http/errors.ts`, `src/container.ts`
- Create: `src/__tests__/checkout-pilot.contract.test.ts`
- Modify: `src/__tests__/billing-openapi.contract.test.ts` (se ele enumera rotas), `docs/runbook.md` (seção "Pausar vendas"), README / `.env.example` se existirem

**Interfaces:**
- Produces: `type SalesScope = 'all' | 'pilot'`; `interface SalesPolicy { checkoutEnabled: boolean; scope: SalesScope; pilotOrganizationIds: ReadonlySet<string> }`; `salesAvailability(policy: SalesPolicy, organizationId: string): { available: boolean; reason: 'paused' | 'not_in_pilot' | null }` (paused vence not_in_pilot).
- Produces (HTTP): `GET /billing_api/api/v1/sales/availability` com `requireUser`, resposta 200 `{ available: boolean, reason: 'paused'|'not_in_pilot'|null }`; responde mesmo com vendas pausadas (não usa o `pausedGuard`).
- Config: `SALES_SCOPE: 'all'|'pilot'` default `all`; `SALES_PILOT_ORGANIZATION_IDS: ReadonlySet<string>` default vazio.

- [ ] **Step 1: Testes de config (`env.test.ts`)**
  - `SALES_SCOPE` default `all`; aceita `pilot`; rejeita `everyone` com erro mencionando `SALES_SCOPE`.
  - `SALES_PILOT_ORGANIZATION_IDS=" org-1, org-2 ,,org-1"` → Set `{'org-1','org-2'}`.
  - Rejeita id `org 1`, id com 65 chars, `org/1`, e 201 ids — erro mencionando `SALES_PILOT_ORGANIZATION_IDS`.
- [ ] **Step 2: Testes de domínio (`sales-availability.test.ts`)**
  - `checkoutEnabled=false` → `{available:false, reason:'paused'}` em qualquer escopo.
  - `scope='all'` → `{available:true, reason:null}`.
  - `scope='pilot'`, lista vazia → `{available:false, reason:'not_in_pilot'}`.
  - `scope='pilot'`, org na lista → disponível; `ORG-1` com lista `{'org-1'}` → `not_in_pilot`.
- [ ] **Step 3: Rodar e ver falhar** — `npx vitest run src/config/env.test.ts src/domain/services/sales-availability.test.ts` → FAIL.
- [ ] **Step 4: Implementar config e função de domínio.** Reaproveitar o estilo de parse de `env.ts` (issues coletadas em `ConfigError`).
- [ ] **Step 5: Testes de contrato (`checkout-pilot.contract.test.ts`)**, montados como `checkout.contract.test.ts`/`checkout-paused.contract.test.ts`:
  - `pilot_org_outside_list_403`: `SALES_SCOPE=pilot`, lista `{'org-pilot'}`, token `org_id='org-other'`, `POST /checkouts` válido → 403 `{code:'SALES_NOT_AVAILABLE'}`; o fake gateway não recebeu chamada e nenhuma tentativa foi gravada.
  - `pilot_org_inside_list_proceeds`: mesmo cenário com `org_id='org-pilot'` → mesmo status que o teste de sucesso existente.
  - `paused_wins_over_pilot`: `checkoutEnabled=false` → 503 `SALES_PAUSED` (sem token também).
  - `availability_reports_reason`: `GET /sales/availability` → `{available:false, reason:'not_in_pilot'}` / `{available:true, reason:null}` / `{available:false, reason:'paused'}`; sem token → 401.
- [ ] **Step 6: Implementar** no `checkout.routes.ts`: `CheckoutRouteDeps` ganha `salesPolicy: SalesPolicy` (substitui `checkoutEnabled`, que passa a ser `salesPolicy.checkoutEnabled`; manter o `pausedGuard` no `onRequest` antes da auth). Adicionar um guard de piloto depois de `requireBillingWrite` no POST (antes do handler e de qualquer use case). Registrar `SALES_NOT_AVAILABLE: 403` em `errors.ts`. Mensagem: `'Sales are not available for this organization'`. Ligar no `container.ts`.
- [ ] **Step 7: Verificar** — `npm test && npm run typecheck` verdes; `npx biome check <arquivos tocados>` sem diagnóstico novo versus a base.
- [ ] **Step 8: Docs** — `docs/runbook.md` "Pausar vendas": diferenciar pausa global (`CHECKOUT_ENABLED=false`, 503) do grupo piloto (`SALES_SCOPE`/`SALES_PILOT_ORGANIZATION_IDS`, 403), ambos exigem reinício/redeploy; documentar `GET /sales/availability` no contrato que o repo já mantém.
- [ ] **Step 9: Commit** — `feat(billing): restrict sales to pilot organizations`.

### Task 2: orthovetia_backend — bloqueio comercial com grupo piloto

**Files:**
- Modify: `src/vetorthoplan/config/settings.py`
- Modify: `src/vetorthoplan/domain/commercial/access.py`
- Modify: `src/vetorthoplan/api/dependencies.py`
- Tests: `tests/unit/...` (config e domínio, seguindo a árvore existente), `tests/api/test_commercial_access_gate.py`
- Modify: README / docs de configuração do acesso comercial e `.env.example` se existirem

**Interfaces:**
- Produces: em `access.py`, `class EnforceScope(StrEnum): ALL = "all"; PILOT = "pilot"` e `def effective_mode(mode: CommercialMode, scope: EnforceScope, pilot_organization_ids: frozenset[str], organization_id: str) -> CommercialMode` — retorna `OBSERVE` só quando `mode == ENFORCE`, `scope == PILOT` e a org não está na lista; caso contrário retorna `mode`.
- Settings: `commercial_enforce_scope: Literal["all", "pilot"] = "all"`; `commercial_pilot_organization_ids: str = ""` (texto cru do ambiente) e propriedade `commercial_pilot_organization_id_set -> frozenset[str]`.

- [ ] **Step 1: Testes de settings** — default `all` e conjunto vazio; `" org-1, org-2 ,,org-1"` → `frozenset({"org-1","org-2"})`; ids inválidos (`org 1`, 65 chars, `org/1`) e 201 ids → `ValidationError` mencionando `COMMERCIAL_PILOT_ORGANIZATION_IDS`; `commercial_enforce_scope="everyone"` → `ValidationError`.
- [ ] **Step 2: Testes de domínio** — `effective_mode`: `(ENFORCE, PILOT, {}, "org-1") → OBSERVE`; `(ENFORCE, PILOT, {"org-1"}, "org-1") → ENFORCE`; `(ENFORCE, ALL, {}, "org-1") → ENFORCE`; `(OBSERVE, PILOT, {"org-1"}, "org-1") → OBSERVE`; `(OFF, PILOT, {"org-1"}, "org-1") → OFF`; comparação case-sensitive.
- [ ] **Step 3: Rodar e ver falhar** — `pytest tests/unit -q` → FAIL.
- [ ] **Step 4: Implementar** settings (validação no `model_validator` existente, mensagens em português como as vizinhas) e `effective_mode`.
- [ ] **Step 5: Testes de API** em `test_commercial_access_gate.py`, no estilo dos testes existentes:
  - `test_enforce_pilot_org_outside_list_is_observed`: `mode=enforce`, `scope=pilot`, lista sem a org, billing nega acesso → requisição passa (não 403); o checker foi chamado com `CommercialMode.OBSERVE`.
  - `test_enforce_pilot_org_in_list_is_blocked`: org na lista, billing nega → 403 `COMMERCIAL_ACCESS_REQUIRED`.
  - `test_enforce_pilot_outside_list_billing_down_not_503`: org fora da lista e checker lança erro → não 503.
- [ ] **Step 6: Implementar** em `enforce_commercial_access`: calcular o modo efetivo com `effective_mode` logo depois do teste `OFF/local` e usar esse modo no `checker.execute`, no tratamento de exceção (503 só em ENFORCE efetivo) e em `should_block`.
- [ ] **Step 7: Verificar** — `pytest -q` verde; `ruff check` e `ruff format --check` nos arquivos tocados sem diagnóstico novo versus a base.
- [ ] **Step 8: Docs + commit** — documentar as duas variáveis junto de `COMMERCIAL_ACCESS_MODE` (incluindo "voltar ao modo observação" = `COMMERCIAL_ACCESS_MODE=observe`). Commit `feat(commercial): enforce commercial access only for pilot organizations`.

### Task 3: authentication_api — flag de onboarding

**Files:**
- Modify: `src/infrastructure/config/env.ts`, `src/infrastructure/config/env.test.ts`
- Modify: `src/application/use-cases/onboarding/complete-onboarding.use-case.ts`, `get-onboarding-status.use-case.ts` e seus testes
- Modify: `src/domain/errors/domain-errors.ts`, `src/app.ts` (statusMap), `src/adapters/http/routes/onboarding.routes.ts` (503 no schema), `src/adapters/http/schemas/onboarding.schema.ts` / `user.schema.ts` (campo `available`), `src/container.ts`
- Test: `src/adapters/http/routes/onboarding.contract.test.ts`, teste de contrato existente de `/me`
- Modify: `README.md`, `.env.example`

**Interfaces:**
- Config: `ONBOARDING_ENABLED: boolean` (usar `booleanFromString.default(true)`, como `ADMIN_MFA_REQUIRED`).
- Produces: `OnboardingPausedError` (code `ONBOARDING_PAUSED`, 503). `CompleteOnboardingUseCase` recebe `{ onboardingEnabled: boolean }` nas opções que já recebe e lança o erro como primeira verificação, antes de ler o usuário. `OnboardingStatus` ganha `available: boolean` (sempre presente; `false` quando a flag está desligada e o onboarding está pendente; `true` quando concluído).

- [ ] **Step 1: Testes**
  - env: default `true`; `ONBOARDING_ENABLED=false` → `false`; `maybe` → erro.
  - use case: `paused_throws_before_any_read` — flag desligada → `OnboardingPausedError` e o repositório de usuários não foi chamado; nenhuma escrita no repositório de onboarding.
  - status: pendente + flag desligada → `available:false`; concluído → `available:true`.
  - contrato: `POST /onboarding` com token válido e flag desligada → 503 `{code:'ONBOARDING_PAUSED'}`; `GET /me` (rota que hoje devolve `onboarding`) traz `onboarding.available` como boolean.
- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run <arquivos acima>` → FAIL.
- [ ] **Step 3: Implementar** config, erro (em `domain-errors.ts`), statusMap `ONBOARDING_PAUSED: 503`, use cases, schemas e wiring. A rota continua exigindo autenticação (o 503 vem depois do 401).
- [ ] **Step 4: Verificar** — `npm test && npx tsc --noEmit`; biome via `git diff --name-only <base> | grep '\.ts$' | xargs npx biome lint` sem diagnóstico novo versus a base.
- [ ] **Step 5: Docs + commit** — README (seção de configuração) e `.env.example`. Commit `feat(onboarding): add ONBOARDING_ENABLED switch for the pilot`.

### Task 4: runbook do piloto + roadmap

**Files:**
- Create: `doc/implementacao/RUNBOOK_PILOTO.md` (authentication_api)
- Modify: `doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md` (linha E7 da tabela aponta para o runbook e para este plano, status `[~]`; seção E7 com evidência dos commits de T1–T3 no item "Flags independentes")

**Interfaces:**
- Consumes: nomes de variáveis, códigos e rotas de T1–T3 (Global Constraints); `billing_api/docs/runbook.md` (seções existentes "Localizar uma tentativa", "Conciliação", "Pausar vendas", "Reprocessar a DLQ") — referenciar por caminho e título, não copiar.

- [ ] **Step 1: Escrever o runbook** em português, com estas seções e nada inventado além dos fatos dos repositórios:
  1. Responsáveis (tabela a preencher: publicar configuração, conciliar pagamentos, atender cancelamentos/estornos, decidir pausa/retomada — spec linha 68).
  2. Matriz de controles: serviço, variável, valores, default, efeito, como reverter; observar que mudança exige reinício/redeploy.
  3. Pré-requisitos: deploy de homologação/produção (E0, Terraform pausado), webhook Asaas configurado, alertas da spec (falha de webhook, atraso, reconciliação pendente, pagamento confirmado sem acesso, falha de provisionamento).
  4. Sequência de ativação: onboarding ligado → `COMMERCIAL_ACCESS_MODE=observe` para todos e comparação de decisões → `SALES_SCOPE=pilot` com a organização piloto → compra real controlada e conciliação (passos com referência ao runbook do billing) → `COMMERCIAL_ACCESS_MODE=enforce` com `COMMERCIAL_ENFORCE_SCOPE=pilot`.
  5. Ensaio de pausa de vendas (`CHECKOUT_ENABLED=false` → 503 `SALES_PAUSED`; webhook, conciliação e histórico seguem ativos; retomar só após reconciliar pendências).
  6. Ensaio de retorno do bloqueio ao modo observação.
  7. Primeira renovação real acompanhada (o que conferir).
  8. Critérios de expansão (spec linha 44) e resposta a incidente (spec linha 46, incluindo que flags não suspendem cobranças agendadas no Asaas).
  9. Registro de evidência (tabela: data, passo, responsável, evidência).
- [ ] **Step 2: Atualizar o roadmap** como descrito em Files.
- [ ] **Step 3: Commit** — só os dois arquivos: `docs(pilot): add pilot runbook and E7 roadmap progress`.

---

## Decisões registradas

- Onboarding não tem grupo piloto: a organização ainda não existe no momento do onboarding, então só há a flag global.
- Ids de organização são opacos: comparação exata, case-sensitive, mesmo `org_id` do token nos três serviços.
- Itens operacionais da E7 (compra real, conciliação, renovação) ficam no runbook para execução após o deploy.
