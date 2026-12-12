# Etapas E1–E2: e-mail por aplicação e onboarding global — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enviar e-mails de conta com marca, remetente e link do software de origem (E1) e entregar o onboarding global com `POST /onboarding`, situação em `/users/me`, restrições da conta individual e aceite de convite que conclui o onboarding (E2).

**Architecture:** Clean Architecture existente (domain → application → adapters/infrastructure). O registro de aplicações é uma porta de aplicação com implementação baseada em ambiente; depois (E6) ganha implementação em banco. O onboarding é um caso de uso que delega a um repositório transacional (`SELECT … FOR UPDATE` na linha do usuário) e a restrição "uma INDIVIDUAL por dono" é garantida por índice único parcial no Postgres.

**Tech Stack:** Node 20, TypeScript, Fastify 5, TypeBox, Prisma 6 + PostgreSQL 15, Vitest, AWS SES.

**Spec:** [doc/PLANO_EMAIL_MULTICLIENTE_E_ONBOARDING.md](../../../doc/PLANO_EMAIL_MULTICLIENTE_E_ONBOARDING.md) e [doc/PLANO_GERAL_ONBOARDING_E_CHECKOUT.md](../../../doc/PLANO_GERAL_ONBOARDING_E_CHECKOUT.md). Acompanhamento: [ROADMAP](../../../doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md).

## Global Constraints

- Prefixo das rotas: `/authentication_api/api/v1`.
- `applicationId` segue `^[a-z0-9][a-z0-9._-]{0,79}$`; identificador desconhecido → `400` com código `AUTH_APP_URL_UNCONFIGURED` (já existente, não renomear).
- Sem `applicationId`, manter `APP_URL` e `EMAIL_FROM_ADDRESS` (clientes legados).
- Migrações só aditivas; colunas novas anuláveis ou com default.
- Erros novos: `ONBOARDING_ALREADY_COMPLETED` → 409, `INDIVIDUAL_ACCOUNT_RESTRICTED` → 409, `APPLICATION_MISMATCH` → 400 (todos em `statusMap` de `src/app.ts`).
- Enums: `accountType` ∈ `INDIVIDUAL|ORGANIZATION`; `plan` ∈ `STARTER|PRO|ENTERPRISE` (default `STARTER`); `occupation` ∈ `orthopedic-surgeon|general-surgeon|general-practitioner|resident|student|educator|other`; `memberJobTitle` ∈ `owner|clinical-director|veterinarian|manager|other`; `teamSize` ∈ `solo|small|medium|large`.
- `name` e `organizationName`: 2–100 caracteres; `referralSource` ≤ 200; strings vazias são rejeitadas; `acceptedTerms` literal `true`; `marketingOptIn` booleano obrigatório.
- Versões de documentos aceitos vêm do servidor (`TERMS_VERSION`, `PRIVACY_VERSION`), nunca do cliente.
- Testes de integração ficam em `src/__tests__/integration/` (já é o diretório de `npm run test:integration`) e usam `DATABASE_URL_TEST`; pulam com `describe.skipIf(!process.env.DATABASE_URL_TEST)`.

## Review Focus

1. **Onboarding duplo em duas abas** (ou duplo clique): espera-se uma organização e 409 na segunda chamada — coberto na Tarefa 7 (integração paralela).
2. **Convite aceito e onboarding direto ao mesmo tempo:** espera-se só um caminho concluindo; o outro recebe 409 — coberto na Tarefa 10 (integração).
3. **Slug gerado colide com organização existente** (`joao-silva` já existe): espera-se sufixo e sucesso silencioso — coberto na Tarefa 7.
4. **Reenvio do e-mail no software B enquanto há token pendente do software A:** o link de A continua válido — coberto na Tarefa 4.
5. **Usuário do Google (sem senha, e-mail verificado) sem onboarding:** recebe `pending` e conclui pela mesma rota — coberto na Tarefa 9.

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
| --- | --- |
| `src/application/ports/application-registry.port.ts` (novo) | `ApplicationContext`, `IApplicationRegistry` |
| `src/infrastructure/config/env-application-registry.ts` (novo) | Implementação baseada em `AUTH_APPLICATIONS` + legado |
| `src/application/ports/email.port.ts` | Recebe `EmailBrand` |
| `src/infrastructure/email/aws-ses-email.service.ts`, `console-email.service.ts` | Usam a marca recebida |
| `src/infrastructure/email/templates/account-email.template.ts` (novo) | HTML/texto com nome, logo e link |
| `prisma/migrations/20261212*_verification_token_application/` | `application_id` em `verification_tokens` |
| `prisma/migrations/20261213*_onboarding/` | Campos de onboarding, `user_consents`, índice parcial |
| `src/domain/entities/organization.entity.ts` | `type`, `plan`, `ownerUserId`, `teamSize` |
| `src/domain/repositories/onboarding.repository.ts` (novo) | Contrato transacional do onboarding |
| `src/infrastructure/database/repositories/prisma-onboarding.repository.ts` (novo) | Transação com lock e retry de slug |
| `src/application/services/slug.service.ts` (novo) | Slug a partir do nome |
| `src/application/use-cases/onboarding/complete-onboarding.use-case.ts` (novo) | Regras do onboarding |
| `src/application/use-cases/onboarding/get-onboarding-status.use-case.ts` (novo) | Situação + convites pendentes |
| `src/adapters/http/schemas/onboarding.schema.ts`, `routes/onboarding.routes.ts`, `controllers/onboarding.controller.ts` (novos) | HTTP |
| `src/application/use-cases/organization/*` | Restrições da conta individual |
| `scripts/backfill-onboarding.sql` (novo) | Backfill + queries de verificação |

---

# E1 — E-mail por aplicação

### Task 1: Registro de aplicações

**Files:**
- Create: `src/application/ports/application-registry.port.ts`
- Create: `src/infrastructure/config/env-application-registry.ts`
- Modify: `src/infrastructure/config/env.ts` (novas vars `AUTH_APPLICATIONS`, `APP_PRODUCT_NAME`)
- Modify: `.env.example`
- Test: `src/infrastructure/config/env-application-registry.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface ApplicationContext {
    id: string | null;            // null = legado/padrão
    appUrl: string;               // sem barra final
    productName: string;
    fromAddress: string;
    logoUrl: string | null;
    products: string[];           // usado na E3
  }
  export interface IApplicationRegistry {
    resolve(applicationId?: string): ApplicationContext | null; // null só para id informado e desconhecido
    isKnown(applicationId: string): boolean;
  }
  export class EnvApplicationRegistry implements IApplicationRegistry {
    constructor(cfg: {
      applications: Record<string, { appUrl: string; productName: string; fromAddress?: string; logoUrl?: string; products?: string[] }>;
      legacyAppUrls: Record<string, string>;   // AUTH_APP_URLS
      defaultAppUrl: string;                   // APP_URL
      defaultFromAddress: string;              // EMAIL_FROM_ADDRESS
      defaultProductName: string;              // APP_PRODUCT_NAME, default 'Sua conta'
    });
  }
  ```

- [ ] **Step 1: Write the failing tests**

```ts
describe('EnvApplicationRegistry', () => {
  it('returns default context when applicationId is omitted', () => {
    expect(registry.resolve()).toEqual({ id: null, appUrl: 'https://default.example', productName: 'Sua conta',
      fromAddress: 'no-reply@default.example', logoUrl: null, products: [] });
  });
  it('returns configured application with its own sender and trims trailing slash', () => {
    expect(registry.resolve('vetorthoplan')).toMatchObject({ id: 'vetorthoplan', appUrl: 'https://vet.example',
      productName: 'VetOrthoPlan', fromAddress: 'no-reply@vet.example', products: ['vetorthoplan'] });
  });
  it('falls back to default sender for legacy AUTH_APP_URLS entries', () => {
    expect(registry.resolve('captagov')).toMatchObject({ id: 'captagov', appUrl: 'https://capta.example',
      fromAddress: 'no-reply@default.example', productName: 'Sua conta' });
  });
  it('prefers AUTH_APPLICATIONS over AUTH_APP_URLS for the same id', () => {
    // mesma chave nos dois: vence AUTH_APPLICATIONS
  });
  it('returns null for unknown applicationId', () => {
    expect(registry.resolve('unknown')).toBeNull();
  });
});
```
E em `env.test.ts` (criar se não existir): `AUTH_APPLICATIONS` com `appUrl` http em `NODE_ENV=production` → erro de validação; JSON inválido → erro.

- [ ] **Step 2:** `npx vitest run src/infrastructure/config/env-application-registry.test.ts` → FAIL (módulo inexistente)
- [ ] **Step 3: Implementar** a porta, a classe e o schema zod de `AUTH_APPLICATIONS` (mesmas regras de URL já aplicadas a `AUTH_APP_URLS`: https em produção, sem query/hash; `fromAddress` é e-mail).
- [ ] **Step 4:** rodar o teste → PASS; `npm run typecheck`
- [ ] **Step 5: Commit** `feat(apps): add application registry with legacy fallback`

### Task 2: Controller usa o registro

**Files:**
- Modify: `src/adapters/http/controllers/auth.controller.ts:41-45,49,122-133,171,183`
- Modify: `src/container.ts:416` (injeta `EnvApplicationRegistry` no lugar de `env.AUTH_APP_URLS`/`env.APP_URL`)
- Modify: use cases `register-user`, `send-verification-email`, `resend-verification-email`, `request-password-reset`: trocar `appUrl: string` por `application: ApplicationContext`
- Test: `src/adapters/http/controllers/auth-registration-application.test.ts` (adaptar)

**Interfaces:**
- Consumes: `IApplicationRegistry` (Task 1)
- Produces: inputs dos use cases com `application: ApplicationContext` (consumido na Task 3)

- [ ] **Step 1:** Adaptar os testes existentes do arquivo para criar o controller com um `IApplicationRegistry` fake e afirmar:
  - `register` com `applicationId: 'vetorthoplan'` → `registerUC.execute` chamado com `application.id === 'vetorthoplan'`
  - `applicationId: 'unknown'` → `reply.status(400)` e corpo com `code: 'AUTH_APP_URL_UNCONFIGURED'`, use case não chamado
  - sem `applicationId` → `application.id === null`
  - os mesmos três casos para `resendVerification` e `forgotPassword`
- [ ] **Step 2:** `npx vitest run src/adapters/http/controllers/auth-registration-application.test.ts` → FAIL
- [ ] **Step 3:** Implementar; o construtor do controller recebe `applicationRegistry: IApplicationRegistry` no lugar de `appUrl` e `authAppUrls`.
- [ ] **Step 4:** `npm run test:unit && npm run typecheck` → PASS
- [ ] **Step 5: Commit** `refactor(auth): resolve application context through registry`

### Task 3: E-mail com marca da aplicação

**Files:**
- Modify: `src/application/ports/email.port.ts`
- Create: `src/infrastructure/email/templates/account-email.template.ts`
- Modify: `src/infrastructure/email/aws-ses-email.service.ts`, `console-email.service.ts`
- Modify: `src/container.ts:202` (SES não recebe mais `appUrl`)
- Test: `src/infrastructure/email/aws-ses-email.service.test.ts`, `templates/account-email.template.test.ts`

**Interfaces:**
- Consumes: `ApplicationContext`
- Produces:
  ```ts
  export type EmailBrand = Pick<ApplicationContext, 'appUrl' | 'productName' | 'fromAddress' | 'logoUrl'>;
  interface IEmailService {
    sendVerificationEmail(to: string, name: string, token: string, brand: EmailBrand): Promise<void>;
    sendPasswordResetEmail(to: string, name: string, token: string, brand: EmailBrand): Promise<void>;
    sendMfaCode(to: string, name: string, code: string, brand?: EmailBrand): Promise<void>;
  }
  export function renderAccountEmail(kind: 'verify' | 'reset', p: { name: string; link: string; brand: EmailBrand }): { subject: string; html: string; text: string };
  ```

- [ ] **Step 1: Testes que falham**
  - SES (mock de `SESClient.send`): `sendVerificationEmail(..., brand vet)` → `Source === 'no-reply@vet.example'` e o HTML contém `https://vet.example/verify-email?token=` (**regressão do bug atual**: o link usava a `APP_URL` global)
  - reset → link `https://vet.example/reset-password?token=`
  - template: `name` com `<script>` sai escapado; `logoUrl` null → sem `<img>`; assunto contém `productName`
- [ ] **Step 2:** rodar → FAIL
- [ ] **Step 3:** Implementar; escapar HTML de `name` e `productName` no template; use cases passam `input.application` como `brand`.
- [ ] **Step 4:** `npm run test:unit` → PASS
- [ ] **Step 5: Commit** `fix(email): use application brand and URL in account emails`

### Task 4: Token de verificação ligado à aplicação

**Files:**
- Modify: `prisma/schema.prisma` (`VerificationToken.applicationId String? @map("application_id") @db.VarChar(80)` + `@@index([userId, type, applicationId])`)
- Create: migração `prisma migrate dev --name verification_token_application --create-only`
- Modify: `src/domain/entities/verification-token.entity.ts`, `src/domain/repositories/verification-token.repository.ts`, `src/infrastructure/database/repositories/prisma-verification-token.repository.ts`
- Modify: `send-verification-email.use-case.ts`, `verify-email.use-case.ts`, `src/adapters/http/schemas/auth.schema.ts` (`VerifyEmailBody.applicationId` opcional), `auth.controller.ts:162`
- Modify: `src/domain/errors/domain-errors.ts` (`ApplicationMismatchError` → `APPLICATION_MISMATCH`), `src/app.ts` statusMap
- Test: `src/application/use-cases/auth/verify-email.application.test.ts`, `send-verification-email.application.test.ts`

**Interfaces:**
- Produces:
  - `VerificationTokenProps.applicationId: string | null`
  - `IVerificationTokenRepository.deleteByUserId(userId, type, applicationId?: string | null): Promise<void>` — com `applicationId` informado apaga só os tokens daquela aplicação; sem o argumento mantém o comportamento atual
  - `VerifyEmailInput.applicationId?: string`

- [ ] **Step 1: Testes que falham**
  - send: token criado com `applicationId: 'vetorthoplan'`; `deleteByUserId` chamado com `(userId, EMAIL_VERIFICATION, 'vetorthoplan')`
  - send sem aplicação (legado): `deleteByUserId` chamado com `(userId, EMAIL_VERIFICATION, null)` → apaga só tokens sem aplicação
  - verify: token de `vetorthoplan` + input `applicationId: 'segundo-app'` → `ApplicationMismatchError`, `verifyEmailWithToken` não chamado
  - verify: token de `vetorthoplan` sem `applicationId` no input → sucesso (frontend ainda não migrado)
  - verify: token legado (`applicationId: null`) com `applicationId: 'vetorthoplan'` → sucesso
- [ ] **Step 2:** rodar → FAIL
- [ ] **Step 3:** Implementar e gerar a migração (só `ALTER TABLE … ADD COLUMN application_id VARCHAR(80) NULL` + índice).
- [ ] **Step 4:** `npm run test:unit && npx prisma migrate deploy` em banco local → PASS
- [ ] **Step 5: Commit** `feat(auth): bind verification tokens to originating application`

**→ Portão E1** (ver ROADMAP). Atualizar OpenAPI (descrições das rotas em `auth.routes.ts`) antes de abrir o PR da etapa.

---

# E2 — Onboarding global

### Task 5: Migração do onboarding e infraestrutura de teste de integração

**Files:**
- Modify: `prisma/schema.prisma`
- Create: migração `onboarding` com SQL manual para o índice parcial
- Create: `src/__tests__/integration/helpers/db.ts`
- Test: `src/__tests__/integration/onboarding-schema.int.test.ts`

**Interfaces:**
- Produces (schema):
  - `enum OrganizationType { INDIVIDUAL ORGANIZATION }`, `enum OrganizationPlan { STARTER PRO ENTERPRISE }`
  - `Organization.type OrganizationType @default(ORGANIZATION)`, `plan OrganizationPlan @default(STARTER)`, `ownerUserId String? @map("owner_user_id")`, `teamSize String? @map("team_size") @db.VarChar(20)`
  - `OrganizationMember.jobTitle String? @map("job_title") @db.VarChar(40)`
  - `User.onboardingCompletedAt DateTime? @map("onboarding_completed_at")`, `occupation String? @db.VarChar(40)`, `referralSource String? @map("referral_source") @db.VarChar(200)`
  - `model UserConsent { id, userId, kind ConsentKind, version VarChar(20), granted Boolean, scope VarChar(80)?, ipAddress VarChar(45)?, userAgent VarChar(500)?, createdAt; @@index([userId, kind, createdAt]) @@map("user_consents") }`, `enum ConsentKind { TERMS PRIVACY MARKETING }`
  - SQL manual: `CREATE UNIQUE INDEX organizations_one_individual_per_owner ON organizations(owner_user_id) WHERE type = 'INDIVIDUAL';`
  - `db.ts`: `export function testPrisma(): PrismaClient` e `export async function resetDb(p: PrismaClient): Promise<void>` (TRUNCATE … CASCADE das tabelas usadas)

- [ ] **Step 1: Teste de integração que falha**
```ts
describe.skipIf(!process.env.DATABASE_URL_TEST)('onboarding schema', () => {
  it('rejects a second INDIVIDUAL organization for the same owner', async () => {
    await p.organization.create({ data: { name: 'A', slug: 'a', type: 'INDIVIDUAL', ownerUserId: u.id } });
    await expect(p.organization.create({ data: { name: 'B', slug: 'b', type: 'INDIVIDUAL', ownerUserId: u.id } }))
      .rejects.toMatchObject({ code: 'P2002' });
  });
  it('allows many ORGANIZATION rows for the same owner', async () => { /* 2 creates resolvem */ });
  it('defaults existing rows to ORGANIZATION / STARTER', async () => { /* create sem type/plan */ });
});
```
- [ ] **Step 2:** `docker compose up -d postgres && DATABASE_URL_TEST=… DATABASE_URL=$DATABASE_URL_TEST npx prisma migrate deploy && npm run test:integration` → FAIL
- [ ] **Step 3:** Ajustar o schema e gerar com `--create-only`; acrescentar o índice parcial no `migration.sql`.
- [ ] **Step 4:** repetir o comando → PASS
- [ ] **Step 5: Commit** `feat(db): add onboarding fields, consents and individual-owner index`

### Task 6: Domínio — tipo/plano da organização e erros

**Files:**
- Modify: `src/domain/entities/organization.entity.ts`, `src/domain/entities/user.entity.ts`, `src/infrastructure/database/repositories/prisma-organization.repository.ts` (`toDomain`), `prisma-user.repository.ts`
- Modify: `src/domain/errors/domain-errors.ts`, `src/app.ts` (statusMap)
- Test: `src/domain/entities/organization.entity.test.ts`

**Interfaces:**
- Produces:
  - `OrganizationProps` + `type: 'INDIVIDUAL' | 'ORGANIZATION'; plan: 'STARTER' | 'PRO' | 'ENTERPRISE'; ownerUserId: string | null; teamSize: string | null`; getter `isIndividual: boolean`; `toJSON()` inclui `type` e `plan`
  - `User` + `onboardingCompletedAt: Date | null`
  - `OnboardingAlreadyCompletedError` (`ONBOARDING_ALREADY_COMPLETED`), `IndividualAccountRestrictedError` (`INDIVIDUAL_ACCOUNT_RESTRICTED`)

- [ ] **Step 1:** testes: `isIndividual` verdadeiro só para `INDIVIDUAL`; `toJSON()` tem `type` e `plan`; `statusMap` mapeia os dois códigos para 409 (teste em `src/app.test.ts` com `app.inject` numa rota fake que lança o erro, seguindo o padrão do arquivo)
- [ ] **Step 2:** → FAIL · **Step 3:** implementar (construtores atuais passam defaults `ORGANIZATION`/`STARTER`/`null`) · **Step 4:** `npm run test:unit` → PASS
- [ ] **Step 5: Commit** `feat(domain): organization type/plan and onboarding errors`

### Task 7: Repositório transacional e caso de uso de onboarding

**Files:**
- Create: `src/application/services/slug.service.ts` (+ test)
- Create: `src/domain/repositories/onboarding.repository.ts`
- Create: `src/infrastructure/database/repositories/prisma-onboarding.repository.ts`
- Create: `src/application/use-cases/onboarding/complete-onboarding.use-case.ts` (+ `.test.ts`)
- Modify: `src/infrastructure/config/env.ts` (`TERMS_VERSION`, `PRIVACY_VERSION`, obrigatórios em produção)
- Test: `src/__tests__/integration/complete-onboarding.int.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // slug.service.ts
  export function slugify(name: string): string; // minúsculas, sem acento, [a-z0-9-], máx 60, nunca vazio ('conta' se vazio)

  // onboarding.repository.ts
  export interface CompleteOnboardingCommand {
    userId: string;
    user: { name?: string; locale?: string; occupation?: string | null; referralSource?: string | null };
    organization: { name: string; baseSlug: string; type: 'INDIVIDUAL' | 'ORGANIZATION'; teamSize: string | null };
    member: { jobTitle: string | null };
    consents: Array<{ kind: 'TERMS' | 'PRIVACY' | 'MARKETING'; version: string; granted: boolean; scope: string | null }>;
    client: { ipAddress: string | null; userAgent: string | null };
  }
  export interface CompleteOnboardingResult {
    organization: { id: string; name: string; type: string; plan: string };
    completedAt: Date;
  }
  export interface IOnboardingRepository {
    complete(cmd: CompleteOnboardingCommand): Promise<CompleteOnboardingResult>; // lança OnboardingAlreadyCompletedError
  }

  // complete-onboarding.use-case.ts
  export type CompleteOnboardingInput =
    | { userId: string; accountType: 'INDIVIDUAL'; name: string; occupation?: string; referralSource?: string; locale?: string; acceptedTerms: true; marketingOptIn: boolean; ipAddress: string | null; userAgent: string | null }
    | { userId: string; accountType: 'ORGANIZATION'; organizationName: string; memberJobTitle?: string; teamSize?: string; locale?: string; acceptedTerms: true; marketingOptIn: boolean; ipAddress: string | null; userAgent: string | null };
  export class CompleteOnboardingUseCase {
    constructor(users: IUserRepository, onboarding: IOnboardingRepository, versions: { terms: string; privacy: string });
    execute(input: CompleteOnboardingInput): Promise<{ organization: CompleteOnboardingResult['organization']; onboarding: { status: 'completed'; completedAt: string } }>;
  }
  ```
- Regras da transação (`prisma.$transaction`, isolamento padrão):
  1. `SELECT onboarding_completed_at FROM users WHERE id = $1 FOR UPDATE` (`tx.$queryRaw`); não nulo → `OnboardingAlreadyCompletedError`
  2. criar a organização com slug `baseSlug`; em `P2002` no `slug`, tentar `baseSlug-<4 chars aleatórios [a-z0-9]>` até 5 vezes, usando **savepoint** (`SAVEPOINT s; … ROLLBACK TO SAVEPOINT s`) para não abortar a transação; `ownerUserId = userId`
  3. `P2002` no índice `organizations_one_individual_per_owner` → `OnboardingAlreadyCompletedError`
  4. criar o vínculo `OWNER` com `jobTitle`; gravar consents; atualizar user (`name` só para INDIVIDUAL, `locale`, `occupation`, `referralSource`, `onboardingCompletedAt = now()`)
- Regras do use case: usuário inexistente → `UserNotFoundError`; `emailVerified` falso → `EmailNotVerifiedError` (403 já mapeado); INDIVIDUAL → nome da organização = `name`, `baseSlug = slugify(name)`; consents sempre `TERMS` e `PRIVACY` com `granted: true` e versões do servidor, e `MARKETING` com `granted: marketingOptIn`; `scope: null` (o escopo por produto entra na E3).

- [ ] **Step 1: Testes unitários que falham** (`complete-onboarding.use-case.test.ts` com repositórios fake)
  - INDIVIDUAL: `onboarding.complete` recebe `organization.type === 'INDIVIDUAL'`, `name === 'Ana Souza'`, `baseSlug === 'ana-souza'`, `user.name === 'Ana Souza'`
  - ORGANIZATION: `organization.name === 'Clínica Boa Vista'`, `teamSize === 'small'`, `member.jobTitle === 'clinical-director'`, `user.name` indefinido
  - consents: 3 itens, versões `'2026-12'` vindas do construtor, `MARKETING.granted === false` quando `marketingOptIn: false`
  - e-mail não verificado → `EmailNotVerifiedError`, `complete` não chamado
  - resposta: `{ organization: {…, plan: 'STARTER'}, onboarding: { status: 'completed', completedAt: ISO } }`
  - `slugify('  João  da Silva!! ') === 'joao-da-silva'`; `slugify('!!!') === 'conta'`; tamanho ≤ 60
- [ ] **Step 2: Testes de integração que falham** (`complete-onboarding.int.test.ts`)
  - 10 chamadas paralelas `Promise.allSettled` do repositório real para o mesmo usuário → 1 fulfilled, 9 rejeitadas com `OnboardingAlreadyCompletedError`; `count(organizations where owner_user_id = u) === 1`
  - organização `ana-souza` pré-existente → onboarding resolve com slug `ana-souza-xxxx`
  - consentimento com `kind` inválido forçado (cast) → rejeita **e** `count(organizations) === 0` e `onboarding_completed_at IS NULL` (rollback)
- [ ] **Step 3:** rodar unitários e integração → FAIL
- [ ] **Step 4:** Implementar serviço, repositório e use case; registrar no `container.ts`.
- [ ] **Step 5:** `npm run test:unit && npm run test:integration` → PASS
- [ ] **Step 6: Commit** `feat(onboarding): transactional onboarding with user lock and slug retry`

### Task 8: Rota `POST /onboarding`

**Files:**
- Create: `src/adapters/http/schemas/onboarding.schema.ts`, `controllers/onboarding.controller.ts`, `routes/onboarding.routes.ts`
- Modify: `src/app.ts` (registrar rotas), `src/container.ts`
- Test: `src/adapters/http/routes/onboarding.contract.test.ts`

**Interfaces:**
- Consumes: `CompleteOnboardingUseCase` (Task 7), `resolveClientContext` (`src/adapters/http/client-context.ts`), middleware de autenticação existente
- Produces: `POST /authentication_api/api/v1/onboarding` → 201 `{ organization: { id, name, type, plan }, onboarding: { status, completedAt } }`

- [ ] **Step 1: Teste de contrato que falha** (`app.inject` com use case fake, padrão de `mfa.contract.test.ts`)
  - sem token → 401
  - `accountType: 'INDIVIDUAL'` sem `name` → 400 e use case não chamado
  - `acceptedTerms: false` → 400
  - `name: ''` → 400; `name` com 101 caracteres → 400
  - `accountType: 'ORGANIZATION'` com `occupation` (campo da outra variante) → 400 (`additionalProperties: false` em cada variante)
  - `teamSize: 'huge'` → 400
  - corpo válido → 201 com o formato acima; use case recebe `ipAddress`/`userAgent` de `resolveClientContext`
  - use case lança `OnboardingAlreadyCompletedError` → 409 `ONBOARDING_ALREADY_COMPLETED`
  - use case lança `EmailNotVerifiedError` → 403
- [ ] **Step 2:** → FAIL · **Step 3:** implementar schema como `Type.Union([Individual, Organization])` com `accountType: Type.Literal(...)` e `acceptedTerms: Type.Literal(true)` · **Step 4:** → PASS
- [ ] **Step 5: Commit** `feat(onboarding): POST /onboarding endpoint`

### Task 9: Situação em `/users/me` e `type`/`plan` em `/organizations`

**Files:**
- Create: `src/application/use-cases/onboarding/get-onboarding-status.use-case.ts` (+ test)
- Modify: `src/domain/repositories/org-invitation.repository.ts` (`countPendingByEmail(email: string): Promise<number>`), `prisma-org-invitation.repository.ts`
- Modify: controller/rota de `GET /users/me` (`src/adapters/http/routes/user.routes.ts:30`) e schema de resposta
- Modify: `list-user-organizations.use-case.ts` e o schema de `GET /organizations` (`organization.routes.ts:50`)
- Test: `src/adapters/http/controllers/user.controller.test.ts` (estender), `get-onboarding-status.use-case.test.ts`

**Interfaces:**
- Produces:
  - `GetOnboardingStatusUseCase.execute(userId): Promise<{ status: 'pending' | 'completed'; completedAt: string | null; pendingInvitations?: number }>` — `pendingInvitations` só quando `pending`; conta convites com `acceptedAt IS NULL`, `expiresAt > now()` e de organização ativa
  - `GET /users/me` → corpo atual + `onboarding`
  - `GET /organizations` → cada item com `type` e `plan`

- [ ] **Step 1: Testes que falham**
  - usuário sem conclusão e 2 convites válidos → `{ status: 'pending', completedAt: null, pendingInvitations: 2 }`
  - usuário concluído → `{ status: 'completed', completedAt: '<ISO>' }` sem `pendingInvitations`
  - usuário Google (`passwordHash: null`, `emailVerified: true`) sem conclusão → `pending`
  - convite expirado não conta
  - `GET /organizations` → itens com `type: 'INDIVIDUAL'` e `plan: 'STARTER'`
- [ ] **Step 2:** → FAIL · **Step 3:** implementar (o schema de resposta do Fastify precisa declarar os campos novos, senão eles são removidos na serialização) · **Step 4:** → PASS
- [ ] **Step 5: Commit** `feat(onboarding): expose onboarding status and organization type/plan`

### Task 10: Restrições da conta individual e aceite que conclui o onboarding

**Files:**
- Modify: `src/application/use-cases/organization/invite-member.use-case.ts`, `accept-invitation.use-case.ts`, `change-member-role.use-case.ts`, `remove-member.use-case.ts`
- Modify: `src/infrastructure/database/repositories/prisma-org-invitation.repository.ts:59-90` (`acceptAndAddMember`)
- Test: `src/application/use-cases/organization/individual-restrictions.test.ts`, `src/__tests__/integration/accept-invitation-onboarding.int.test.ts`

**Interfaces:**
- Consumes: `Organization.isIndividual` (Task 6), `IndividualAccountRestrictedError`
- Produces: `acceptAndAddMember` passa a, na mesma transação, travar o usuário (`FOR UPDATE`), recusar se a organização for `INDIVIDUAL` (relendo `type` dentro da transação) e preencher `onboarding_completed_at` quando nulo. Retorno inalterado (`Promise<boolean>`); recusa por tipo lança `IndividualAccountRestrictedError`.

- [ ] **Step 1: Testes unitários que falham**
  - convidar para organização `INDIVIDUAL` → `IndividualAccountRestrictedError`, convite não criado
  - aceitar convite antigo de organização `INDIVIDUAL` → `IndividualAccountRestrictedError`
  - mudar papel em `INDIVIDUAL` → erro; remover membro de `INDIVIDUAL` → erro
  - organização `ORGANIZATION` → comportamento atual mantido (testes existentes continuam verdes)
- [ ] **Step 2: Testes de integração que falham**
  - usuário pendente aceita convite de clínica → vínculo criado e `onboarding_completed_at` preenchido
  - usuário já concluído aceita convite → `onboarding_completed_at` inalterado
  - aceite e `onboarding.complete` em paralelo para o mesmo usuário → exatamente um conclui; se o aceite ganhar, o onboarding recebe `OnboardingAlreadyCompletedError`
- [ ] **Step 3:** → FAIL · **Step 4:** implementar · **Step 5:** `npm run test:unit && npm run test:integration` → PASS
- [ ] **Step 6: Commit** `feat(org): restrict individual accounts and complete onboarding on invite accept`

### Task 11: Backfill, verificação e OpenAPI

**Files:**
- Create: `scripts/backfill-onboarding.sql`
- Create: `src/__tests__/integration/backfill-onboarding.int.test.ts`
- Modify: `README.md` (seção de onboarding), descrições OpenAPI das rotas novas

**Interfaces:**
- Produces: script idempotente
  ```sql
  UPDATE users u SET onboarding_completed_at = now()
  WHERE u.onboarding_completed_at IS NULL
    AND EXISTS (SELECT 1 FROM organization_members m JOIN organizations o ON o.id = m.organization_id
                WHERE m.user_id = u.id AND o.is_active);
  ```
  seguido das queries de verificação do portão E2 (ROADMAP).

- [ ] **Step 1: Teste de integração que falha:** 3 usuários (membro de org ativa, membro só de org inativa, sem vínculo) → após o script, só o primeiro concluído; rodar o script duas vezes não muda `onboarding_completed_at` do primeiro
- [ ] **Step 2:** → FAIL · **Step 3:** escrever o script; o teste lê o arquivo e executa com `$executeRawUnsafe` · **Step 4:** → PASS
- [ ] **Step 5:** `npm run build && npm start` local e conferir `/docs` com `POST /onboarding`, `onboarding` em `/users/me`, `type`/`plan` em `/organizations`
- [ ] **Step 6: Commit** `chore(onboarding): backfill script and OpenAPI docs`

**→ Portão E2** (ver ROADMAP).
