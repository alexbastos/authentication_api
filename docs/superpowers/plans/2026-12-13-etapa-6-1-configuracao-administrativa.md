# E6.1 — Configuração administrativa no backend da auth — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A configuração de aplicações (marca, URL, remetente, produtos) e de produtos (audience, nome, termos) passa a viver no banco, com precedência sobre o ambiente. Uma API administrativa permite consultar, criar e editar essa configuração e os clientes OAuth, com prévia de e-mail, histórico auditado e controle de concorrência, e só aceita `ADMIN` com sessão verificada por MFA.

**Architecture:**
- As portas síncronas existentes `IApplicationRegistry` e `IProductRegistry` continuam iguais. Novos registros em camadas leem um snapshot em memória do banco, atualizado periodicamente e logo após cada escrita administrativa, e caem no registro de ambiente atual (`EnvApplicationRegistry`/`EnvProductRegistry`) para ids ausentes no banco.
- As escritas administrativas são use cases com portas de repositório. Cada escrita grava a configuração e o evento de auditoria na mesma transação, com versão otimista (`If-Match`/`ETag`).
- O MFA chega à requisição por um claim `amr` no access token, derivado de `sessions.mfa_verified_at`.

**Tech Stack:** Node 22, TypeScript, Fastify + TypeBox, Prisma 6 (Postgres), jose, vitest, biome.

**Spec:** `doc/PLANO_PAINEL_ADMIN_CLIENTES.md` (fases 1–3, parte de backend) e `doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md` § E6. Decisões do usuário em 2026-12-13:
- a E6 é dividida em três planos (este é o E6.1, só o backend);
- o painel com BFF fica no `authentication_frontend` (E6.2);
- o segundo software é um produto real (E6.3).

## Global Constraints

- **Repositório e branch:** `/Users/alex/Documents/projetos/authentication_api`, branch `features/checkout_onbording_E6` (a partir de `a17827c`). Não fazer stage dos arquivos não rastreados `doc/*`, `docs/GUIA_*`, `docs/generate_pdf.py`, `*.code-workspace` nem dos planos em `docs/superpowers/plans/` (exceto quando a tarefa disser).
- **Clean architecture:**
  - `src/domain` não importa `application`, `infrastructure` nem `adapters`;
  - a regra nova fica em use case + porta (`src/application`);
  - o controller só traduz HTTP;
  - o Prisma fica só em `src/infrastructure`.
- **Prefixo das rotas novas:** `/authentication_api/api/v1/admin/...`. Toda rota administrativa (as novas e as `client-apps` existentes) usa `preHandler: [authMiddleware, createRoleMiddleware(Role.ADMIN), mfaRequiredMiddleware]`.
- **Formato de erro existente:** `{ statusCode, error, code, message }`.
  - Códigos novos: `MFA_REQUIRED` (403), `PRECONDITION_REQUIRED` (428), `VERSION_CONFLICT` (412), `INVALID_APPLICATION_CONFIG` (400), `INVALID_PRODUCT_CONFIG` (400), `APPLICATION_NOT_FOUND` (404), `PRODUCT_NOT_FOUND` (404), `CLIENT_APP_NOT_FOUND` (404), `APPLICATION_ALREADY_EXISTS` (409), `PRODUCT_ALREADY_EXISTS` (409).
- **Ids:** `applicationId` e `productId` seguem `^[a-z0-9][a-z0-9._-]{0,79}$`, o mesmo padrão de `env.ts`. A busca usa `Map` ou `Object.hasOwn`, nunca `obj[id]` cru.
- **Validação TypeBox:** sempre com `additionalProperties: false`.
- **Concorrência:**
  - Toda resposta de recurso editável traz `ETag: "<version>"` e o corpo traz `version`.
  - `PATCH` exige `If-Match: "<version>"`. Sem o header a resposta é 428 `PRECONDITION_REQUIRED`; com versão diferente da atual é 412 `VERSION_CONFLICT`.
  - A atualização é atômica: `UPDATE ... WHERE id = ? AND version = ?` incrementa `version`, e 0 linhas significa conflito.
- **Auditoria:** cada criação ou atualização grava um evento em `admin_audit_events` na mesma transação da escrita. O evento tem `actorId`, `action`, `targetType`, `targetId`, `changes` (JSON `{ campo: { from, to } }` só dos campos alterados) e `createdAt`.
  - **Nunca** gravar `clientSecret`, hash de segredo, tokens ou cabeçalhos.
- **Validação de destinos:**
  - Em `NODE_ENV=production`, `appUrl` e as `redirectUrls` exigem `https://`. Fora de produção, `http://localhost` e `http://127.0.0.1` também valem.
  - `logoUrl` exige `https://` sempre.
  - URLs não podem ter credenciais (`user:pass@`) nem fragmento.
  - Em produção, o domínio de `fromAddress` deve estar em `EMAIL_ALLOWED_SENDER_DOMAINS`, uma lista separada por vírgula.
  - `products` de uma aplicação devem existir no registro de produtos.
- **Precedência:** o banco vem antes do ambiente (`AUTH_APPLICATIONS`/`AUTH_PRODUCTS`), que vem antes do legado (`AUTH_APP_URLS`/padrões).
  - `APPLICATION_CONFIG_SOURCE=env` ignora o banco por completo. É o modo de restauração do spec; o padrão é `database`.
  - `APPLICATION_CONFIG_REFRESH_SECONDS`: padrão 30, faixa 5..300.
- **MFA administrativo:**
  - `ADMIN_MFA_REQUIRED`: padrão `true`. Só pode ser `false` fora de produção; `env.ts` rejeita `false` em produção.
  - O claim `amr` vale `["pwd","mfa"]` quando a sessão tem `mfa_verified_at`. Caso contrário, o claim é omitido.
- **Rate limit das mutações administrativas:** `config: { rateLimit: { max: 60, timeWindow: '1 minute' } }`.
- **Verificação:**
  - `npm run typecheck` limpo;
  - `npx vitest run <arquivos tocados>`;
  - `npx biome lint <arquivos tocados>` sem diagnósticos novos em relação à base, porque o biome do repositório já falha na base;
  - os testes de integração em `src/__tests__/integration/*.int.test.ts` usam `describe.skipIf(!hasIntDb)` com `DATABASE_URL_TEST`, seguindo o padrão de `helpers/`.
- **Commits:** pequenos e convencionais, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Sem push.

## Review Focus

1. **`ADMIN` com sessão sem MFA:** vale para login só com senha, para o refresh dessa sessão e para token social. Deve receber 403 `MFA_REQUIRED` também nas rotas `client-apps` existentes. Testes na Tarefa 1.
2. **Dois administradores editando o mesmo registro:** o segundo `PATCH` recebe 412 e nada é sobrescrito em silêncio; sem `If-Match`, 428. Testes nas Tarefas 2 (atomicidade no banco), 4 e 7.
3. **Banco indisponível na partida ou no refresh:** os registros mantêm o último snapshot bom (ou o ambiente, se nunca carregou) e login, cadastro e entrada no produto continuam. Testes na Tarefa 3.
4. **Segredos fora do histórico e prévia sem injeção:**
   - o `PATCH` de cliente OAuth nunca põe segredo ou hash em `changes`;
   - um `productName` com `<script>` sai escapado na prévia.
   - Testes nas Tarefas 6 e 7.
5. **Ids hostis:** `__proto__`, `constructor`, maiúsculas e `../x` são desconhecidos no registro e dão 400 nas rotas. Testes nas Tarefas 3 e 4.

---

### Task 1: MFA obrigatório para rotas administrativas

**Files:**
- Modify: `prisma/schema.prisma` (`Session.mfaVerifiedAt DateTime? @map("mfa_verified_at")`). Create a migration `prisma/migrations/20261216000000_session_mfa_verified/`.
- Modify: `src/domain/entities/session.entity.ts`, `src/infrastructure/database/repositories/prisma-session.repository.ts`
- Modify: `src/application/ports/token-manager.port.ts` (`amr?: string[]` em `TokenPayload` e no payload de `generateAccessToken`), `src/infrastructure/security/jose-token-manager.ts`
- Modify: `src/application/use-cases/mfa/complete-mfa-login.use-case.ts` (cria a sessão com `mfaVerifiedAt: new Date()` e emite `amr: ['pwd','mfa']`), `src/application/use-cases/auth/refresh-token.use-case.ts` (propaga `amr` a partir de `session.mfaVerifiedAt`)
- Create: `src/adapters/http/middlewares/mfa-required.middleware.ts`
- Modify: `src/infrastructure/config/env.ts` (`ADMIN_MFA_REQUIRED`), `src/adapters/http/routes/client-app.routes.ts`, `src/container.ts`/`src/app.ts` (wiring)
- Test: `src/adapters/http/middlewares/mfa-required.middleware.test.ts`, `src/application/use-cases/auth/refresh-token.use-case.test.ts` (estender), `src/infrastructure/security/jose-token-manager.test.ts` (estender), contrato em `src/adapters/http/routes/client-app.contract.test.ts`

**Interfaces:**
- Produces:
  - `createMfaRequiredMiddleware(options: { required: boolean }): (request, reply) => Promise<void>`. Com `required` verdadeiro, responde 403 `MFA_REQUIRED` quando `!request.user?.amr?.includes('mfa')`; com `required: false` é no-op.
  - O container expõe `mfaRequiredMiddleware`, usado por todas as tarefas seguintes.
  - `TokenPayload.amr?: string[]`.

- [ ] **Step 1: testes que falham.**
  - `mfa_required_rejects_admin_without_amr` → 403 `MFA_REQUIRED`;
  - `mfa_required_accepts_amr_mfa`;
  - `mfa_required_noop_when_disabled`;
  - `jose_round_trips_amr_claim`;
  - `refresh_keeps_amr_when_session_mfa_verified` e `refresh_omits_amr_for_password_session`;
  - `complete_mfa_login_sets_session_mfa_verified_at`;
  - contrato: `GET /client-apps` com token `ADMIN` sem `amr` → 403 `MFA_REQUIRED`; com `amr` → 200; usuário comum → 403 `INSUFFICIENT_ROLE`;
  - env: `ADMIN_MFA_REQUIRED=false` com `NODE_ENV=production` → erro de configuração.
- [ ] **Step 2:** `npx vitest run <os arquivos acima>` → FAIL.
- [ ] **Step 3:** implementar. A migração só adiciona a coluna, que é anulável.
- [ ] **Step 4:** testes → PASS; `npm run typecheck`.
- [ ] **Step 5:** commit `feat(auth): require MFA-verified session for admin routes`.

### Task 2: Persistência de configuração e auditoria

**Files:**
- Modify: `prisma/schema.prisma` + migration `prisma/migrations/20261216000100_admin_configuration/`:
  - `ApplicationConfig` (`application_configs`): `applicationId String @id @map("application_id") @db.VarChar(80)`, `clientAppId String? @unique @map("client_app_id")` (FK opcional para `client_apps.id`, `onDelete: SetNull`), `appUrl VarChar(2048)`, `productName VarChar(100)`, `fromAddress VarChar(254)`, `logoUrl VarChar(2048)?`, `products String[]`, `version Int @default(1)`, `createdAt`, `updatedAt`, `updatedBy VarChar(100)`;
  - `ProductConfig` (`product_configs`): `productId @id VarChar(80)`, `audience VarChar(255)`, `name VarChar(100)`, `termsVersion VarChar(20)?`, `version`, `createdAt`, `updatedAt`, `updatedBy`;
  - `AdminAuditEvent` (`admin_audit_events`): `id @default(cuid())`, `actorId VarChar(100)`, `action VarChar(50)`, `targetType VarChar(30)`, `targetId VarChar(100)`, `changes Json`, `createdAt`, `@@index([targetType, targetId, createdAt])`;
  - `ClientApp.version Int @default(1) @map("version")`.
- Create:
  - `src/domain/entities/application-config.entity.ts`, `src/domain/entities/product-config.entity.ts`, `src/domain/entities/admin-audit-event.entity.ts`;
  - `src/domain/services/config-diff.ts` (diff de campos);
  - `src/application/ports/admin-config.repository.port.ts`;
  - `src/infrastructure/database/repositories/prisma-admin-config.repository.ts`.
- Test: `src/domain/services/config-diff.test.ts`, `src/__tests__/integration/admin-config.int.test.ts`

**Interfaces:**
- Produces:
  - `diffFields<T extends object>(before: T | null, after: T, fields: readonly (keyof T)[]): Record<string, { from: unknown; to: unknown }>`. Arrays são comparados por conteúdo; campos iguais são omitidos.
  - `interface IAdminConfigRepository`:
    - `listApplications(): Promise<ApplicationConfig[]>`, `getApplication(id: string): Promise<ApplicationConfig | null>`;
    - `createApplication(cfg: NewApplicationConfig, audit: AuditInput): Promise<ApplicationConfig>`. Lança `ConfigAlreadyExistsError` em PK duplicada;
    - `updateApplication(id: string, expectedVersion: number, patch: ApplicationConfigPatch, audit: AuditInput): Promise<ApplicationConfig>`. Lança `ConfigNotFoundError` ou `VersionConflictError`;
    - os métodos equivalentes `listProducts`/`getProduct`/`createProduct`/`updateProduct`;
    - `listAuditEvents(targetType: 'application' | 'product' | 'client_app', targetId: string, limit: number): Promise<AdminAuditEvent[]>`, do mais recente ao mais antigo, com `limit` máximo 100;
    - `runInTransaction` não é exposto: cada método create/update grava config e auditoria numa `prisma.$transaction`.
  - `AuditInput = { actorId: string; action: string; changes: Record<string, { from: unknown; to: unknown }> }`.
  - Erros de domínio em `src/domain/errors/`, seguindo o padrão existente: `ConfigNotFoundError`, `ConfigAlreadyExistsError`, `VersionConflictError`.

- [ ] **Step 1: testes que falham.**
  - `diffFields`: inclusão de campo novo (`before` null), alteração, array igual em ordem diferente conta como alterado, campo igual omitido.
  - Integração (skipIf sem banco):
    - `create_then_update_increments_version_and_writes_audit`;
    - `stale_version_update_throws_conflict_and_writes_nothing`;
    - `concurrent_updates_same_version_one_wins`, com `Promise.allSettled` de duas atualizações com a mesma versão: exatamente uma resolve e a outra lança `VersionConflictError`;
    - `duplicate_create_throws_already_exists`;
    - `audit_list_is_newest_first_and_limited`.
- [ ] **Step 2:** `npx vitest run src/domain/services/config-diff.test.ts` → FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** testes unitários → PASS; `npx prisma validate` → ok; typecheck.
- [ ] **Step 5:** commit `feat(admin): persisted application/product config with audit and versioning`.

### Task 3: Registros em camadas (banco antes do ambiente)

**Files:**
- Create:
  - `src/application/services/config-snapshot.service.ts`;
  - `src/infrastructure/config/layered-application-registry.ts`, `src/infrastructure/config/layered-product-registry.ts`.
- Modify: `src/infrastructure/config/env.ts` (`APPLICATION_CONFIG_SOURCE`, `APPLICATION_CONFIG_REFRESH_SECONDS`, `EMAIL_ALLOWED_SENDER_DOMAINS`), `src/container.ts`, `src/app.ts`. O timer de refresh começa na subida e é limpo em `onClose`, com `unref()`.
- Test: `src/application/services/config-snapshot.service.test.ts`, `src/infrastructure/config/layered-application-registry.test.ts`, `src/infrastructure/config/layered-product-registry.test.ts`

**Interfaces:**
- Consumes: `IAdminConfigRepository.listApplications/listProducts` (Task 2); `EnvApplicationRegistry`, `EnvProductRegistry` (existentes).
- Produces:
  - `class ConfigSnapshotService`:
    - `constructor(repo: Pick<IAdminConfigRepository,'listApplications'|'listProducts'>, logger, options: { enabled: boolean })`;
    - `refresh(): Promise<void>` mantém o último snapshot bom quando falha e loga em `error` sem detalhes de conexão;
    - `applications(): ReadonlyMap<string, ApplicationConfig>`, `products(): ReadonlyMap<string, ProductConfig>`;
    - `loaded: boolean`.
    - Com `enabled: false`, os mapas ficam vazios e `refresh` é no-op.
  - `class LayeredApplicationRegistry implements IApplicationRegistry` (`constructor(snapshot: ConfigSnapshotService, fallback: IApplicationRegistry)`) e `class LayeredProductRegistry implements IProductRegistry` (mesma forma). Ambos consultam primeiro o snapshot e depois o `fallback`. `defaultProduct()` usa o snapshot se o produto padrão existir nele.
  - O container passa a injetar os registros em camadas onde hoje injeta os de ambiente, e expõe `configSnapshot`.

- [ ] **Step 1: testes que falham.**
  - `db_entry_overrides_env_entry`;
  - `env_entry_used_when_absent_in_db`;
  - `legacy_url_still_resolves`;
  - `unknown_id_returns_null` para `__proto__`, `constructor` e `Vetorthoplan`;
  - `source_env_ignores_db`;
  - `refresh_failure_keeps_last_snapshot`;
  - `first_refresh_failure_falls_back_to_env`;
  - `product_db_overrides_env_and_default_product_resolves`;
  - `env_rejects_refresh_seconds_out_of_range`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar. Na subida, aguardar um `refresh()` inicial; se ele falhar, a app sobe com o ambiente.
- [ ] **Step 4:** PASS; suíte das rotas de auth e de produto continua verde (`npx vitest run src/adapters/http/routes`); typecheck.
- [ ] **Step 5:** commit `feat(config): database-first application and product registries with env fallback`.

### Task 4: API administrativa de aplicações

**Files:**
- Create:
  - `src/application/use-cases/admin/application-config-validator.ts`;
  - `src/application/use-cases/admin/manage-application-config.use-case.ts`, com `List`, `Get`, `Create`, `Update` e `History` como classes no mesmo arquivo ou em arquivos irmãos;
  - `src/adapters/http/controllers/admin-application.controller.ts`;
  - `src/adapters/http/routes/admin-application.routes.ts`.
- Modify: `src/container.ts`, `src/app.ts`.
- Test: `src/application/use-cases/admin/application-config-validator.test.ts`, `src/adapters/http/routes/admin-application.contract.test.ts`

**Interfaces:**
- Consumes: Task 2 (repositório e erros), Task 3 (`configSnapshot.refresh()` após escrita bem-sucedida; o registro de produtos para validar `products`), Task 1 (`mfaRequiredMiddleware`).
- Produces:
  - `validateApplicationConfig(input, ctx: { production: boolean; allowedSenderDomains: string[]; productExists: (id: string) => boolean }): string[]`, que devolve a lista de mensagens de erro (vazia quando válido). A Task 6 reaproveita.
  - Rotas:
    - `GET /admin/applications`: visão mesclada `[{ applicationId, source: 'database'|'env', ...campos, version|null }]`.
    - `GET /admin/applications/:applicationId`: 200 + `ETag`, ou 404.
    - `POST /admin/applications`: 201 + `ETag`.
    - `PATCH /admin/applications/:applicationId`: `If-Match`, 200 + `ETag`.
    - `GET /admin/applications/:applicationId/history?limit=`: padrão 20, máximo 100.
  - Corpo de criação: `{ applicationId, appUrl, productName, fromAddress, logoUrl?, products, clientAppId? }`. O `PATCH` aceita qualquer subconjunto, menos `applicationId`.
  - Um `PATCH` numa aplicação que só existe no ambiente responde 404 `APPLICATION_NOT_FOUND`. Para assumir uma aplicação do ambiente, o administrador usa `POST`; a Task 8 importa em lote.
  - `clientAppId` inexistente → 400 `INVALID_APPLICATION_CONFIG`.
  - `actorId` = `request.user.sub`; `action` = `application.created` ou `application.updated`.

- [ ] **Step 1: testes que falham.**
  - Validador:
    - `http` em produção rejeitado, `http://localhost` aceito fora de produção;
    - URL com credenciais rejeitada, URL com `#frag` rejeitada;
    - `logoUrl` http rejeitado;
    - remetente fora de `EMAIL_ALLOWED_SENDER_DOMAINS` rejeitado em produção;
    - produto desconhecido rejeitado.
  - Contrato:
    - `create_returns_201_with_etag`;
    - `create_duplicate_409`;
    - `patch_without_if_match_428`;
    - `patch_stale_version_412`;
    - `patch_ok_returns_new_etag_and_resolver_sees_change`, em que o registro em camadas resolve o valor novo sem esperar o timer;
    - `invalid_application_id_400` para `../x`, `__proto__` e `UP`;
    - `history_lists_changed_fields_only`;
    - `list_merges_env_and_db_with_source`;
    - `non_admin_403` e `admin_without_mfa_403`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS; typecheck.
- [ ] **Step 5:** commit `feat(admin): application configuration API with ETag concurrency and audit`.

### Task 5: API administrativa de produtos

**Files:**
- Create:
  - `src/application/use-cases/admin/manage-product-config.use-case.ts`;
  - `src/adapters/http/controllers/admin-product.controller.ts`;
  - `src/adapters/http/routes/admin-product.routes.ts`.
- Modify: `src/container.ts`, `src/app.ts`.
- Test: `src/adapters/http/routes/admin-product.contract.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces: as mesmas cinco rotas da Task 4 sob `/admin/products`.
  - Corpo: `{ productId, audience, name, termsVersion? }`. `termsVersion` segue `^[A-Za-z0-9._-]{1,20}$`.
  - `action`: `product.created` ou `product.updated`; `targetType`: `product`.

- [ ] **Step 1: testes que falham.**
  - `create_product_then_enter_product_resolves_new_audience`: depois do `POST`, `productRegistry.resolve(id)` devolve a audience nova;
  - `patch_stale_412`;
  - `patch_without_if_match_428`;
  - `invalid_terms_version_400`;
  - `history_newest_first`;
  - `non_admin_403`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar, reutilizando os helpers HTTP de ETag/If-Match criados na Task 4 em `src/adapters/http/etag.ts`. Se a Task 4 não os extraiu, extrair agora, sem duplicar a lógica.
- [ ] **Step 4:** PASS; typecheck.
- [ ] **Step 5:** commit `feat(admin): product configuration API`.

### Task 6: Prévia de e-mail

**Files:**
- Create:
  - `src/application/ports/email-preview.port.ts`;
  - `src/infrastructure/email/template-email-preview.renderer.ts`, que usa `renderAccountEmail` e monta o link exatamente como o envio real monta, extraindo a função de link do serviço de e-mail se preciso, sem duplicar;
  - `src/application/use-cases/admin/preview-application-email.use-case.ts`.
- Modify: `src/adapters/http/routes/admin-application.routes.ts`, `src/adapters/http/controllers/admin-application.controller.ts`, `src/container.ts`.
- Test: `src/infrastructure/email/template-email-preview.renderer.test.ts`, `src/adapters/http/routes/admin-application.contract.test.ts` (estender)

**Interfaces:**
- Consumes: `validateApplicationConfig` (Task 4), o registro em camadas (Task 3).
- Produces:
  - `interface IEmailPreviewRenderer { render(kind: 'verify' | 'reset', brand: EmailBrand): { subject: string; html: string; text: string; link: string } }`. O token do link é o literal `PREVIEW`.
  - Rota `POST /admin/applications/:applicationId/email-preview`, com corpo `{ kind: 'verify'|'reset', draft?: Partial<campos da aplicação> }`.
    - O rascunho é mesclado sobre a configuração efetiva e validado com o mesmo validador: inválido → 400 com as mensagens. **Nada é gravado.**
    - Resposta: `{ subject, html, text, link, fromAddress }`.
  - A rota não tem auditoria nem precisa de `If-Match`, mas aplica o rate limit das mutações.

- [ ] **Step 1: testes que falham.**
  - `preview_uses_draft_without_saving`: depois da prévia, o `GET` continua com o valor antigo e o histórico não muda;
  - `preview_link_points_to_app_url`;
  - `preview_escapes_html_in_product_name`, em que `<script>` aparece como `&lt;script&gt;`;
  - `preview_invalid_draft_400`;
  - `preview_unknown_application_404`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS; typecheck.
- [ ] **Step 5:** commit `feat(admin): email preview for application drafts`.

### Task 7: Detalhe e edição de clientes OAuth

**Files:**
- Create: `src/application/use-cases/client-app/get-client-app.use-case.ts`, `src/application/use-cases/client-app/update-client-app.use-case.ts`
- Modify:
  - `src/domain/entities/client-app.entity.ts` (`version`);
  - `src/infrastructure/database/repositories/prisma-client-app.repository.ts`: `findById` e `updateWithVersion(id, expectedVersion, patch, audit)` na mesma transação da auditoria, gravando via o `IAdminConfigRepository` da Task 2 ou uma porta de auditoria comum, sem duplicar a escrita de evento;
  - `src/adapters/http/controllers/client-app.controller.ts`, `src/adapters/http/routes/client-app.routes.ts`, `src/container.ts`.
- Test: `src/application/use-cases/client-app/update-client-app.use-case.test.ts`, `src/adapters/http/routes/client-app.contract.test.ts` (estender)

**Interfaces:**
- Produces:
  - `GET /authentication_api/api/v1/client-apps/:id`: `{ id, name, clientId, redirectUrls, grantTypes, scopes, tokenEndpointAuth, serviceAudience, isActive, createdAt, updatedAt, version }` + `ETag`, **sem** `clientSecret`.
  - `PATCH /authentication_api/api/v1/client-apps/:id` com `If-Match`. Campos editáveis: `name`, `redirectUrls`, `scopes`.
    - Fora de escopo nesta etapa (fase 4 do spec): mudar `grantTypes`, `serviceAudience`, `isActive` e segredo. Esses campos no corpo → 400, porque o schema é estrito.
    - Clientes de serviço (`client_credentials`) mantêm `redirectUrls` vazio. Enviar `redirectUrls` não vazio para eles → 400 `INVALID_SERVICE_CLIENT`.
  - `GET /client-apps/:id/history`.
  - Auditoria: `targetType: 'client_app'`, `action: 'client_app.updated'`.

- [ ] **Step 1: testes que falham.**
  - `get_never_returns_secret`;
  - `patch_redirect_urls_validated`: http em produção 400, fragmento 400;
  - `patch_stale_412`;
  - `patch_without_if_match_428`;
  - `patch_rejects_grant_types_field_400`;
  - `service_client_rejects_redirect_urls`;
  - `audit_changes_never_contain_secret`, com assert de que nenhum valor em `changes` contém `clientSecret` nem o hash;
  - `admin_without_mfa_403`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar. A migração de `version` já foi feita na Task 2.
- [ ] **Step 4:** PASS; typecheck.
- [ ] **Step 5:** commit `feat(admin): client app detail and versioned update`.

### Task 8: Importação idempotente do ambiente e documentação

**Files:**
- Create: `src/application/use-cases/admin/import-env-config.use-case.ts`, `scripts/import-env-config.ts` (entrypoint `npm run config:import-env`)
- Modify: `package.json` (script), `README.md` (seção "Configuração administrativa": precedência, `APPLICATION_CONFIG_SOURCE`, refresh, MFA de admin, rotas, If-Match/ETag, importação), `.env.example` (variáveis novas)
- Modify: `doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md` (E6 `[~]`, item 1 com evidência e item 2 parcial com nota de que o painel/BFF fica na E6.2). É um arquivo rastreado; commit separado.
- Test: `src/application/use-cases/admin/import-env-config.use-case.test.ts`

**Interfaces:**
- Consumes: `IAdminConfigRepository` (Task 2), a configuração de ambiente.
- Produces: `ImportEnvConfigUseCase.execute({ dryRun: boolean }): Promise<{ created: string[]; skipped: string[] }>`.
  - Cria no banco as aplicações e produtos do ambiente que ainda não existem, com auditoria `actorId: 'system:import-env'` e `action: '<tipo>.imported'`. **Nunca** sobrescreve o que já existe.
  - `dryRun` só relata.
  - Entradas legadas de `AUTH_APP_URLS` sem marca própria são importadas com os padrões de `APP_PRODUCT_NAME`/`EMAIL_FROM_ADDRESS`.

- [ ] **Step 1: testes que falham.**
  - `imports_missing_entries`;
  - `second_run_is_noop`;
  - `never_overwrites_existing_db_entry`;
  - `dry_run_writes_nothing`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar o código e a documentação.
- [ ] **Step 4:** PASS; `npm run typecheck`; `npx vitest run src/adapters/http/routes src/application` → verde.
- [ ] **Step 5:** commits `feat(admin): idempotent import of env configuration` e `docs(roadmap): E6.1 progress`.

## Decisões registradas

- **Portas síncronas preservadas com snapshot em memória.** Hoje cinco pontos chamam `resolve()`/`isKnown()` de forma síncrona. Um snapshot com refresh periódico evita propagar `async` por controllers e use cases. O custo é que outras réplicas veem a mudança em até `APPLICATION_CONFIG_REFRESH_SECONDS` (padrão 30 s); a réplica que recebeu a escrita atualiza na hora.
- **`amr` no token, não consulta por requisição.** O MFA da sessão é gravado em `sessions.mfa_verified_at` e propagado no refresh. O access token é curto, então uma sessão sem MFA nunca ganha `amr`.
- **Fora deste plano:**
  - o painel, o BFF, o CSRF e o cookie de sessão (E6.2);
  - o segundo software (E6.3);
  - rotação de segredo e desativação de clientes (fase 4 do spec);
  - templates de e-mail selecionáveis (só existe o template atual);
  - verificação de identidade SES via API: a allowlist `EMAIL_ALLOWED_SENDER_DOMAINS` espelha os domínios verificados no Terraform.
