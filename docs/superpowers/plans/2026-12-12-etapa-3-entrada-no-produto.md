# Etapa E3: entrada no produto — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Associar organizações a produtos de forma explícita e autorizada, emitir token de organização com a audiência do produto (recusando produto sem entrada), rastrear o software de origem dos convites com no máximo um convite pendente por (organização, e-mail) e registrar aceites com escopo de produto.

**Architecture:** Clean Architecture existente (domain → application → adapters/infrastructure, ligação só em `src/container.ts`). Um novo registro de produtos (porta `IProductRegistry`, implementação por ambiente) resolve `productId → audiência`. A entrada é uma linha em `organization_products` com `UNIQUE(organization_id, product_id)`; a gravação da entrada e do aceite com escopo acontece numa transação. O token de organização passa a aceitar `productId`; sem ele, o comportamento legado é preservado e a exigência de entrada para o produto padrão fica atrás de `PRODUCT_ENTRY_ENFORCEMENT` (`observe` por padrão).

**Tech Stack:** Node 20, TypeScript, Fastify 5, TypeBox, Prisma 6 + PostgreSQL 15, Vitest, Terraform (proposta).

**Spec:** [doc/PLANO_GERAL_ONBOARDING_E_CHECKOUT.md](../../../doc/PLANO_GERAL_ONBOARDING_E_CHECKOUT.md) (seções "Identificadores e responsabilidades" e "Jornada integrada", itens 2 e 4) e o escopo da E3 em [ROADMAP](../../../doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md).

## Global Constraints

- Prefixo das rotas: `/authentication_api/api/v1`.
- `productId` e `applicationId` seguem `^[a-z0-9][a-z0-9._-]{0,79}$`. `applicationId` desconhecido → `400 AUTH_APP_URL_UNCONFIGURED` (código existente).
- Migrações só aditivas; colunas novas anuláveis ou com default. SQL de índices parciais escrito à mão; não incluir o drift pré-existente de FKs (`custom_roles`, `user_roles`, `webhook_endpoints`) que o Prisma emite.
- Erros novos, todos em `statusMap` de `src/app.ts`: `UNKNOWN_PRODUCT` → 400, `PRODUCT_NOT_ALLOWED_FOR_APPLICATION` → 403, `PRODUCT_NOT_ENABLED` → 403, `PRODUCT_TERMS_NOT_ACCEPTED` → 400, `INVITATION_ALREADY_PENDING` → 409.
- A audiência de qualquer produto nunca pode ser igual a `JWT_AUDIENCE` nem a `mfa-challenge`, e duas entradas não podem compartilhar audiência: falha na inicialização (`parseEnv`).
- Sem `AUTH_PRODUCTS`, existe um único produto `DEFAULT_PRODUCT_ID` (default `vetorthoplan`) com audiência `VETORTHOPLAN_AUDIENCE` e nome `APP_PRODUCT_NAME`. Todo produto citado em `AUTH_APPLICATIONS[*].products` precisa existir no registro de produtos (falha na inicialização).
- `PRODUCT_ENTRY_ENFORCEMENT` ∈ `observe|enforce`, default `observe`. Só afeta a chamada legada (sem `productId`); com `productId` explícito a entrada é sempre exigida.
- Somente `OWNER` ou `ADMIN` da organização registram a entrada; qualquer membro consulta as entradas. Erros de autorização existentes (`NOT_ORGANIZATION_MEMBER`, `INSUFFICIENT_ORG_ROLE`) são verificados antes de revelar qualquer coisa sobre o produto ou a organização.
- Versões de aceite vêm do servidor (`termsVersion` do produto), nunca do cliente. Escopo gravado em `user_consents.scope` como `product:<productId>`.
- Rotas com body novo usam o validador estrito da rota de onboarding (sem coerção, sem `removeAdditional`, sem `useDefaults`). A E3 extrai esse compilador para um helper compartilhado e declara `@fastify/ajv-compiler` em `package.json`.
- Testes de integração ficam em `src/__tests__/integration/`, usam `DATABASE_URL_TEST` e pulam com `describe.skipIf(!process.env.DATABASE_URL_TEST)`. Rodar com `npx vitest run src/__tests__ --no-file-parallelism`. Unitários: `npx vitest run` (o script `test:unit` não encontra testes).

## Review Focus

1. **Token de produto reaproveitado contra a própria API de autenticação:** audiência de produto igual a `JWT_AUDIENCE` precisa derrubar a inicialização — Tarefa 1.
2. **Entrada removida ou membro removido depois da emissão:** o refresh de um token vinculado a produto precisa falhar e revogar a família — Tarefa 4.
3. **Dois administradores registram a mesma entrada ao mesmo tempo:** uma linha, as duas respostas 2xx, um único aceite com escopo — Tarefa 2 (integração) e Tarefa 3.
4. **Novo convite depois que o anterior expirou para o mesmo e-mail:** sucesso, e o token antigo deixa de ser aceito — Tarefa 5.
5. **Frontend legado sem `productId` em modo `observe`:** continua recebendo token para organização sem entrada, sem `product_id` no token e com log de "bloquearia" — Tarefa 4.

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
| --- | --- |
| `src/application/ports/product-registry.port.ts` (novo) | `ProductContext`, `IProductRegistry` |
| `src/infrastructure/config/env-product-registry.ts` (novo) | Implementação por `AUTH_PRODUCTS` com fallback para o produto padrão |
| `src/infrastructure/config/env.ts` | `AUTH_PRODUCTS`, `DEFAULT_PRODUCT_ID`, `PRODUCT_ENTRY_ENFORCEMENT` e validações cruzadas |
| `prisma/migrations/20261214000000_product_entry/` (novo) | `organization_products`, `refresh_tokens.product_id`, `org_invitations.application_id`/`revoked_at`, índice parcial de convite pendente |
| `src/domain/entities/organization-product.entity.ts` (novo) | Entidade da entrada |
| `src/domain/repositories/organization-product.repository.ts` (novo) | Contrato |
| `src/infrastructure/database/repositories/prisma-organization-product.repository.ts` (novo) | Entrada + aceite em transação, idempotente |
| `src/application/use-cases/organization/enter-product.use-case.ts`, `list-organization-products.use-case.ts` (novos) | Regras |
| `src/adapters/http/strict-validator.ts` (novo) | Compilador Ajv estrito compartilhado (extraído de `onboarding.routes.ts`) |
| `src/adapters/http/schemas/organization-product.schema.ts` (novo), `routes/organization.routes.ts`, `controllers/organization.controller.ts` | HTTP |
| `src/application/use-cases/auth/issue-organization-token.use-case.ts`, `refresh-token.use-case.ts` | Produto no token e revalidação |
| `src/application/use-cases/organization/invite-member.use-case.ts`, `accept-invitation.use-case.ts`, repositório de convites | `applicationId`, unicidade de pendente, revogação |
| `scripts/backfill-product-entries.sql` (novo) | Entrada do produto padrão para organizações ativas + verificação |
| `infra-terraform-proposta/` | Variáveis `auth_products`, `default_product_id`, `product_entry_enforcement` |

---

### Task 1: Registro de produtos e configuração

**Files:**
- Create: `src/application/ports/product-registry.port.ts`, `src/infrastructure/config/env-product-registry.ts`, `src/infrastructure/config/env-product-registry.test.ts`
- Modify: `src/infrastructure/config/env.ts` (+ teste existente de env), `.env.example`, `src/container.ts`, `infra-terraform-proposta/` (variáveis do stack, `envs/*/terraform.tfvars*` de exemplo, `stack/tests/stack.tftest.hcl`)

**Interfaces:**
- Produces:
  ```ts
  export interface ProductContext { id: string; audience: string; name: string; termsVersion: string | null; }
  export interface IProductRegistry {
    resolve(productId: string): ProductContext | null; // own-property lookup
    defaultProduct(): ProductContext;
  }
  ```
  `env.AUTH_PRODUCTS: Record<string, { audience: string; name: string; termsVersion?: string }>` (JSON; vazio/ausente → `{}`), `env.DEFAULT_PRODUCT_ID: string` (default `'vetorthoplan'`), `env.PRODUCT_ENTRY_ENFORCEMENT: 'observe' | 'enforce'`. Container expõe `productRegistry`.

- [ ] **Step 1: Testes que falham** — `env-product-registry.test.ts`: sem `AUTH_PRODUCTS`, `resolve('vetorthoplan')` → `{ id:'vetorthoplan', audience: VETORTHOPLAN_AUDIENCE, name: APP_PRODUCT_NAME, termsVersion:null }`; `resolve('constructor')` e `resolve('__proto__')` → `null`; com `AUTH_PRODUCTS` contendo `segundo` → resolve com `termsVersion`. Teste de env (`parseEnv`): rejeita produto com `audience` igual a `JWT_AUDIENCE`; rejeita `audience: 'mfa-challenge'`; rejeita duas entradas com a mesma audiência; rejeita `AUTH_APPLICATIONS` citando produto inexistente; rejeita `AUTH_PRODUCTS` definido sem `DEFAULT_PRODUCT_ID` entre as chaves; rejeita chave fora de `^[a-z0-9][a-z0-9._-]{0,79}$`; `termsVersion` ≤ 20 caracteres; `PRODUCT_ENTRY_ENFORCEMENT='x'` rejeitado.
- [ ] **Step 2: Rodar e ver falhar** — `npx vitest run src/infrastructure/config`
- [ ] **Step 3: Implementar** porta, implementação (mesmo padrão `Object.hasOwn` de `EnvApplicationRegistry`) e validações em `parseEnv` via `superRefine`. Ligar no container.
- [ ] **Step 4: Terraform** — variáveis `auth_products` (string JSON, default `""`), `default_product_id` (default `"vetorthoplan"`), `product_entry_enforcement` (default `"observe"`, `validation` `observe|enforce`), passadas ao container de auth; `terraform fmt -check`, `terraform validate` e `terraform test` em `infra-terraform-proposta/stack` verdes (se o binário `terraform` não existir, registrar no relatório).
- [ ] **Step 5: Rodar** `npx vitest run` e `npx tsc --noEmit`; **Commit** `feat(products): product registry and configuration`.

### Task 2: Migração, entidade e repositório da entrada

**Files:**
- Create: `prisma/migrations/20261214000000_product_entry/migration.sql`, `src/domain/entities/organization-product.entity.ts`, `src/domain/repositories/organization-product.repository.ts`, `src/infrastructure/database/repositories/prisma-organization-product.repository.ts`, `src/__tests__/integration/organization-product.int.test.ts`
- Modify: `prisma/schema.prisma`, `src/__tests__/integration/helpers/db.ts` (`resetDb` inclui as tabelas novas), entidade/mapeamento de `OrgInvitation` e `RefreshToken` só para os campos novos

**Interfaces:**
- Produces:
  ```ts
  export enum OrganizationProductStatus { ACTIVE = 'ACTIVE', SUSPENDED = 'SUSPENDED' }
  export class OrganizationProduct { id; organizationId; productId; status; createdBy: string | null; createdAt: Date; get isActive(): boolean; toJSON() }
  export interface IOrganizationProductRepository {
    /** Idempotente: cria ou devolve a existente. `consent` gravado só quando a linha é criada, na mesma transação. */
    enter(input: { organizationId: string; productId: string; createdBy: string;
      consent: { userId: string; version: string; ipAddress: string | null; userAgent: string | null } | null;
    }): Promise<{ entry: OrganizationProduct; created: boolean }>;
    find(organizationId: string, productId: string): Promise<OrganizationProduct | null>;
    listByOrganization(organizationId: string): Promise<OrganizationProduct[]>;
  }
  ```
  `RefreshToken` ganha `productId: string | null`; `OrgInvitation` ganha `applicationId: string | null` e `revokedAt: Date | null` (`isRevoked`).

- [ ] **Step 1: Migração** (SQL à mão): enum `OrganizationProductStatus`; tabela `organization_products` (`id` text PK, `organization_id` FK → organizations ON DELETE CASCADE, `product_id` varchar(80), `status` default `ACTIVE`, `created_by` text NULL, `created_at` default now()), `UNIQUE(organization_id, product_id)`, índice em `product_id`; `refresh_tokens.product_id varchar(80) NULL`; `org_invitations.application_id varchar(80) NULL`, `org_invitations.revoked_at timestamp NULL`; `UPDATE` que preenche `revoked_at = now()` nos convites pendentes duplicados (mesma organização e `lower(email)`, `accepted_at IS NULL AND revoked_at IS NULL`), mantendo o mais recente por `created_at`; índice único parcial `org_invitations_one_pending_per_email` em `(organization_id, lower(email)) WHERE accepted_at IS NULL AND revoked_at IS NULL`. Atualizar `schema.prisma` para os campos (o índice parcial fica só no SQL, como em `organizations_one_individual_per_owner`).
- [ ] **Step 2: Testes de integração que falham** (`organization-product.int.test.ts`): `enter` cria (`created:true`) e grava 1 `user_consents` com `kind=TERMS`, `scope='product:<id>'`; segunda chamada → `created:false`, sem novo aceite; 10 `enter` paralelos para o mesmo par → 1 linha, 1 aceite, exatamente um `created:true`; `consent:null` não grava aceite; falha forçada na gravação do aceite → nenhuma entrada (rollback); duplicata de convite pendente inserida por SQL → violação do índice; convite revogado não conta no índice.
- [ ] **Step 3: Implementar** o repositório: transação; `INSERT ... ON CONFLICT (organization_id, product_id) DO NOTHING RETURNING` (ou `createMany skipDuplicates` + leitura) para decidir `created`; aceite só se `created`. Nenhum `SELECT` antes do insert decidindo a criação.
- [ ] **Step 4: Rodar** `prisma validate`, `prisma migrate deploy` no banco de teste, integração e `npx vitest run`; **Commit** `feat(products): organization product entry storage`.

### Task 3: Rotas de entrada no produto

**Files:**
- Create: `src/application/use-cases/organization/enter-product.use-case.ts` (+ `.test.ts`), `list-organization-products.use-case.ts` (+ `.test.ts`), `src/adapters/http/strict-validator.ts`, `src/adapters/http/schemas/organization-product.schema.ts`, `src/adapters/http/routes/organization-product.contract.test.ts`
- Modify: `src/adapters/http/routes/onboarding.routes.ts` (usa o helper), `src/adapters/http/routes/organization.routes.ts`, `src/adapters/http/controllers/organization.controller.ts`, `src/domain/errors/domain-errors.ts`, `src/app.ts` (`statusMap`), `src/container.ts`, `package.json` (`@fastify/ajv-compiler` na versão já instalada)

**Interfaces:**
- Consumes: `IProductRegistry`, `IApplicationRegistry`, `IOrganizationProductRepository.enter/listByOrganization`, `IOrganizationRepository.findById/findMember`.
- Produces:
  - `POST /organizations/:orgId/products` body `{ applicationId: string; productId: string; acceptedTerms?: true }` (allowlist de propriedades, validador estrito) → `201` `{ organizationId, productId, status, createdAt }` quando criada, `200` mesmo corpo quando já existia.
  - `GET /organizations/:orgId/products` → `200` `{ products: [{ productId, status, createdAt }] }`.
  - Erros de domínio: `UnknownProductError` (`UNKNOWN_PRODUCT`), `ProductNotAllowedForApplicationError` (`PRODUCT_NOT_ALLOWED_FOR_APPLICATION`), `ProductNotEnabledError` (`PRODUCT_NOT_ENABLED`, usado na Tarefa 4), `ProductTermsNotAcceptedError` (`PRODUCT_TERMS_NOT_ACCEPTED`).

- [ ] **Step 1: Testes unitários que falham** do caso de uso, nesta ordem de verificação: organização inexistente ou inativa → `OrganizationNotFoundError`; não membro → `NotOrganizationMemberError`; `MEMBER`/`VIEWER` → `InsufficientOrgRoleError`; `applicationId` desconhecido → resultado que o controller converte em `400 AUTH_APP_URL_UNCONFIGURED`; `productId` desconhecido → `UnknownProductError`; produto fora de `application.products` → `ProductNotAllowedForApplicationError`; produto com `termsVersion` e `acceptedTerms` ausente → `ProductTermsNotAcceptedError`; com `termsVersion` → `enter` recebe `consent.version = termsVersion`; sem `termsVersion` → `consent: null`. Organização `INDIVIDUAL` do próprio dono pode entrar.
- [ ] **Step 2: Testes de contrato que falham** com `app.inject`: 401 sem sessão; 400 para propriedade extra, `productId` fora do padrão, `acceptedTerms: "true"`/`1`/`false`; 201 e depois 200 na repetição; 403 `PRODUCT_NOT_ALLOWED_FOR_APPLICATION`; 400 `UNKNOWN_PRODUCT`; `GET` lista as entradas para um `MEMBER`; não membro recebe 403 nas duas rotas.
- [ ] **Step 3: Implementar** — extrair o compilador estrito de `onboarding.routes.ts` para `strict-validator.ts` (os testes de onboarding continuam verdes), use cases, controller, rotas com OpenAPI (respostas 200/201/400/401/403/404), `statusMap`, container. IP e user agent do aceite via `resolveClientContext`.
- [ ] **Step 4: Rodar** `npx vitest run`, integração e `npx tsc --noEmit`; **Commit** `feat(products): enter product and list organization products`.

### Task 4: Token de organização com audiência do produto

**Files:**
- Modify: `src/application/use-cases/auth/issue-organization-token.use-case.ts` (+ teste existente `issue-organization-token.multi-org.test.ts` ou novo `.product.test.ts`), `src/application/use-cases/auth/refresh-token.use-case.ts` (+ teste), `src/application/ports/token-manager.port.ts`, `src/infrastructure/security/jose-token-manager.ts` (+ teste), `src/adapters/http/controllers/auth.controller.ts`, `src/adapters/http/routes/auth.routes.ts` (+ schema), repositório de refresh tokens (campo `productId`), `src/container.ts`
- Test: `src/__tests__/integration/product-token.int.test.ts`

**Interfaces:**
- Consumes: `IProductRegistry`, `IOrganizationProductRepository.find`, `ProductNotEnabledError`, `UnknownProductError`.
- Produces: `POST /auth/organizations/:orgId/token` aceita body opcional `{ productId?: string }` (allowlist, validador estrito; body ausente continua válido). `IssueOrganizationTokenInput.productId?: string`. Claim `product_id` no access token quando o token está vinculado a produto; `TokenPayload.productId?: string` lido de `product_id` na verificação. `RefreshToken.productId` gravado com o mesmo valor do vínculo.

Regras:
- Com `productId`: desconhecido → `UnknownProductError` (400); entrada inexistente ou não `ACTIVE` → `ProductNotEnabledError` (403); audiência = `product.audience`; vínculo = `productId`. Validar membro antes de consultar a entrada.
- Sem `productId`: produto = `defaultProduct()`; audiência = sua audiência. Em `enforce`, as mesmas regras acima com vínculo. Em `observe`, emite sem vínculo (`product_id` ausente no token e `NULL` no refresh) e, quando a entrada não existe, registra log `warn` com `{ event: 'product_entry_would_block', organizationId, productId }` (sem e-mail nem token).
- Refresh: se `existingToken.productId` não for nulo, exigir entrada `ACTIVE`; senão revogar a família e a sessão e lançar `TokenRevokedError` (mesmo padrão da checagem de membro).

- [ ] **Step 1: Testes que falham** — unitários das regras acima (inclui: claim `product_id` presente só com vínculo; audiência do produto B quando `productId='b'`; `observe` sem entrada emite e chama o logger; `enforce` sem entrada → 403); refresh com vínculo e entrada removida → `TokenRevokedError` e família revogada; refresh sem vínculo não consulta entradas. Integração `product-token.int.test.ts` (portão E3): organização com entrada só no produto A → token para B recusado com 403 `PRODUCT_NOT_ENABLED`; token para A tem `aud` de A e `product_id='a'`; contrato: body `{ productId: 1 }` → 400, propriedade extra → 400.
- [ ] **Step 2: Implementar.** O logger entra no use case por injeção (porta de log existente, ou função `onWouldBlock` injetada pelo container); nenhuma dependência de Fastify na camada de aplicação.
- [ ] **Step 3: Rodar** `npx vitest run`, integração e `npx tsc --noEmit`; atualizar descrição OpenAPI da rota (deixa de dizer só "VetOrthoPlan audience"); **Commit** `feat(products): product-scoped organization tokens`.

### Task 5: Convites com aplicação de origem e um pendente por e-mail

**Files:**
- Modify: `src/application/use-cases/organization/invite-member.use-case.ts`, `accept-invitation.use-case.ts`, `src/domain/repositories/org-invitation.repository.ts`, implementação Prisma do repositório de convites, entidade `OrgInvitation`, `src/adapters/http/schemas/organization.schema.ts` (`InviteMemberBodySchema`), controller/rotas de organização (OpenAPI 409), `src/domain/errors/domain-errors.ts`, `src/app.ts`, `src/container.ts`
- Test: unitários dos use cases, `src/__tests__/integration/org-invitation-pending.int.test.ts`, ajuste de `org-invitation-count.int.test.ts` se necessário

**Interfaces:**
- Consumes: `IApplicationRegistry.isKnown`.
- Produces: body de convite aceita `applicationId?: string` (padrão do identificador); desconhecido → `400 AUTH_APP_URL_UNCONFIGURED`, verificado depois da autorização do solicitante. Convite devolvido e listado inclui `applicationId` (nunca `tokenHash`). `IOrgInvitationRepository.createPending(invitation): Promise<OrgInvitation>` substitui `create` no caso de uso: numa transação, revoga (`revoked_at = now()`) o pendente expirado do mesmo (organização, e-mail) e insere; pendente não expirado existente, ou violação do índice parcial numa corrida → `InvitationAlreadyPendingError` (`INVITATION_ALREADY_PENDING`, 409).
- Aceite: convite revogado → `InvitationNotFoundError` (mesma resposta de token inexistente). `acceptAndAddMember` só aceita se `revoked_at IS NULL`. `countPendingByEmail` e `findPendingByEmail` ignoram revogados.

- [ ] **Step 1: Testes que falham** — unitários: `applicationId` desconhecido → erro que o controller transforma em 400 `AUTH_APP_URL_UNCONFIGURED`; não membro com `applicationId` desconhecido recebe 403 (autorização primeiro). Integração: segundo convite pendente para o mesmo e-mail (inclusive com caixa diferente) → 409; após expirar o primeiro (ajuste de `expires_at` por SQL), novo convite → sucesso e o token antigo → 404 no aceite; dois convites paralelos para o mesmo e-mail → um sucesso e um 409; `countPendingByEmail` não conta revogados; `applicationId` gravado e devolvido.
- [ ] **Step 2: Implementar** e documentar 409 `INVITATION_ALREADY_PENDING` e 400 `AUTH_APP_URL_UNCONFIGURED` na rota de convite.
- [ ] **Step 3: Rodar** `npx vitest run`, integração e `npx tsc --noEmit`; **Commit** `feat(org): track invitation application and allow one pending invite per email`.

### Task 6: Backfill, documentação e portão

**Files:**
- Create: `scripts/backfill-product-entries.sql`, `src/__tests__/integration/backfill-product-entries.int.test.ts`, `src/adapters/http/routes/product-entry-openapi.contract.test.ts`
- Modify: `README.md` (seção "Entrada no produto"), `doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md` (E3: plano detalhado, entregas, portão, ordem de deploy, rollback)

**Interfaces:**
- Consumes: tudo acima.

- [ ] **Step 1: Teste de integração que falha** — o script (lido do arquivo e executado com o id do produto substituído) cria entrada `ACTIVE` com `created_by = owner_user_id` para cada organização ativa sem entrada; não toca organizações inativas; segunda execução não cria nada (idempotente); a consulta da seção `VERIFICATION` retorna 0.
- [ ] **Step 2: Implementar o script** — variável psql `:'product_id'`, transação, `INSERT ... SELECT ... ON CONFLICT DO NOTHING`, `id` com `gen_random_uuid()::text`; seção `VERIFICATION` somente com `SELECT` (organizações ativas sem entrada no produto → 0; convites pendentes duplicados → 0).
- [ ] **Step 3: Teste OpenAPI** — `/docs/json` contém `POST`/`GET /organizations/{orgId}/products`, body opcional com `productId` em `/auth/organizations/{orgId}/token`, 409 `INVITATION_ALREADY_PENDING` na rota de convite.
- [ ] **Step 4: Documentação** — README: contrato das rotas, regras de autorização, `PRODUCT_ENTRY_ENFORCEMENT`, `AUTH_PRODUCTS`. Roadmap E3: entregas, portão (os três itens do rascunho + backfill com verificação = 0 + ensaio `observe` → `enforce`), ordem de deploy (migrar → API com `AUTH_PRODUCTS`/`PRODUCT_ENTRY_ENFORCEMENT=observe` → backfill → verificação → acompanhar logs `product_entry_would_block` → `enforce`), rollback (`PRODUCT_ENTRY_ENFORCEMENT=observe`; migração aditiva).
- [ ] **Step 5: Rodar** suíte completa, integração, `npx tsc --noEmit`, `npx prisma validate`; **Commit** `chore(products): backfill script and docs for product entry`.
