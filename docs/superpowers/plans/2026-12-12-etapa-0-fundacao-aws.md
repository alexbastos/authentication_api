# Etapa 0 — Fundação AWS (parte de código) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar a `authentication_api` pronta para rodar no ECS da proposta Terraform (chaves JWT por variável, migração fora do start, TLS obrigatório para datastores, imagem ARM64), corrigir as lacunas da proposta Terraform e registrar as ADRs da E0.

**Architecture:** Clean Architecture existente: as mudanças ficam em `infrastructure/` (config, security) e no `container.ts` (composição). Nenhum caso de uso ou entidade muda. A proposta Terraform em `infra-terraform-proposta/` ganha a imagem de migração separada e o segredo que faltava; os testes offline (`terraform test`) cobrem as mudanças.

**Tech Stack:** Node 22, TypeScript, Fastify 5, zod (env), jose (RS256), Vitest, Docker multi-stage, Terraform 1.15 + AWS provider ~> 6.0.

**Spec:** `doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md` (seção E0) e `infra-terraform-proposta/README.md` (seção "Adaptações necessárias na aplicação").

**Fora deste plano (executados por pessoas):** `terraform apply` em homologação, spike Asaas sandbox, aprovação dos números da ADR-002.

## Global Constraints

- Nenhum material de chave (PEM), senha ou `DATABASE_URL` aparece em log, mensagem de erro ou saída de teste (OWASP A09/A02).
- Desenvolvimento local continua funcionando sem variáveis novas: `JWT_PRIVATE_KEY_PATH`/`JWT_PUBLIC_KEY_PATH` seguem como fallback e o `docker-compose.yml` sobe sem mudança de `.env`.
- O container de runtime não executa migração e não baixa pacotes em tempo de execução (`npx` sempre com `--no`) (OWASP A08).
- Estilo do repositório: arquivos `.ts` em `src/` seguem o Biome do projeto (`npm run lint`); imports com sufixo `.js`.
- Terraform: `terraform fmt -check -recursive` limpo; `terraform test` em `infra-terraform-proposta/stack` passa sem credenciais AWS.
- Commits pequenos, mensagem em inglês no padrão `feat:`/`fix:`/`chore:`/`docs:`; terminar com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- PEM vindo do Secrets Manager com `\n` literal em vez de quebra de linha: deve funcionar (normalizar), não falhar no primeiro login.
- Par de chaves trocado ou de pares diferentes (privada A, pública B): a API deve recusar subir, não emitir tokens que o JWKS não valida.
- Só uma das duas variáveis PEM definida: erro de configuração no boot, sem cair silenciosamente para o arquivo.
- `REQUIRE_DATASTORE_TLS=true` com `DATABASE_URL` sem `sslmode` ou com `sslmode=disable`/`prefer`: boot falha; mensagem não ecoa a URL.
- `docker compose up` local (NODE_ENV=production, Redis sem TLS) continua subindo, porque `REQUIRE_DATASTORE_TLS` é falso por padrão.

---

### Task 1: Chaves JWT por variável de ambiente com verificação no boot

**Files:**
- Create: `src/infrastructure/security/jwt-key-source.ts`
- Create: `src/infrastructure/security/jwt-key-source.test.ts`
- Modify: `src/infrastructure/security/jose-token-manager.ts` (construtor e `loadKeys`)
- Modify: `src/infrastructure/security/jose-token-manager.test.ts` (usar a nova assinatura)
- Modify: `src/infrastructure/config/env.ts` (novas variáveis + regra "ambas ou nenhuma")
- Modify: `src/container.ts:179-185` (montar a fonte de chaves)
- Modify: `src/server.ts` (chamar `verifyKeys()` antes do `listen`)

**Interfaces:**
- Produces:
  - `type PemSource = { pem: string } | { path: string }`
  - `interface JwtKeySource { privateKey: PemSource; publicKey: PemSource }`
  - `function normalizePem(raw: string): string` — se não houver quebra de linha real e houver `\n` literal, troca por `\n` real; faz `trim()` e garante quebra final.
  - `function jwtKeySourceFromEnv(env: Pick<Env, 'JWT_PRIVATE_KEY' | 'JWT_PUBLIC_KEY' | 'JWT_PRIVATE_KEY_PATH' | 'JWT_PUBLIC_KEY_PATH'>): JwtKeySource` — PEMs quando ambos definidos, senão caminhos.
  - `async function readPem(source: PemSource): Promise<string>`
  - `new JoseTokenManager(keys: JwtKeySource, issuer: string, accessTokenExpiry = '15m', defaultAudience = 'authentication-api')`
  - `JoseTokenManager.verifyKeys(): Promise<void>` — carrega as chaves, assina um JWT de prova com a privada e verifica com a pública; em falha lança `Error('JWT key pair is invalid or does not match')` (sem conteúdo da chave).
  - `Container` expõe `tokenManager` com `verifyKeys` acessível ao `server.ts` (pelo tipo concreto ou por um método `verifyStartup()` do container — escolha do implementador, contanto que o `server.ts` chame antes do `listen` e encerre com `process.exit(1)` em falha, logando só a mensagem genérica).
- Env (em `env.ts`): `JWT_PRIVATE_KEY` e `JWT_PUBLIC_KEY`, opcionais, string vazia vira `undefined`. Regras no `superRefine`:
  - exatamente uma definida → issue em `['JWT_PRIVATE_KEY']` com mensagem `JWT_PRIVATE_KEY and JWT_PUBLIC_KEY must be set together`;
  - privada definida que, depois de `normalizePem`, não começa com `-----BEGIN PRIVATE KEY-----` → issue `JWT_PRIVATE_KEY must be a PKCS#8 PEM`;
  - pública que não começa com `-----BEGIN PUBLIC KEY-----` → issue `JWT_PUBLIC_KEY must be an SPKI PEM`.
  - Para testar sem `process.exit`, exporte `parseEnv(source: NodeJS.ProcessEnv): { success: true; data: Env } | { success: false; issues: { path: string; message: string }[] }` e faça `loadEnv` usá-la. O formato de erro impresso por `loadEnv` não pode incluir os valores recebidos (hoje `error.format()` não inclui valores; mantenha assim).

- [ ] **Step 1: Testes que falham** em `jwt-key-source.test.ts`:
  - `normalizePem converts literal \n sequences into newlines` — entrada `'-----BEGIN PUBLIC KEY-----\\nABC\\n-----END PUBLIC KEY-----'` gera texto com 3 linhas e quebra final.
  - `normalizePem keeps real newlines untouched`.
  - `jwtKeySourceFromEnv prefers PEM values when both are set` → `{ privateKey: { pem }, publicKey: { pem } }`.
  - `jwtKeySourceFromEnv falls back to paths when PEMs are absent`.
  - Em `jose-token-manager.test.ts` (adaptar `createManager` para a nova assinatura e cobrir ambas as fontes):
    - `issues and verifies tokens with keys given as PEM strings`;
    - `issues and verifies tokens with keys given as file paths`;
    - `verifyKeys rejects a private key that does not match the public key` — duas chamadas a `jose.generateKeyPair`, espera `rejects.toThrow('JWT key pair is invalid or does not match')`, e a mensagem não contém `BEGIN`.
  - Em `src/infrastructure/config/env.test.ts` (novo): `rejects only one JWT PEM variable`, `rejects a private PEM that is not PKCS#8`, `accepts escaped-newline PEMs`, `keeps defaults when no JWT PEM is set` (com `DATABASE_URL` válido mínimo).
- [ ] **Step 2:** `npx vitest run src/infrastructure/security src/infrastructure/config` → FAIL (módulo/assinatura inexistente).
- [ ] **Step 3:** Implementar conforme Interfaces. `JWKS` e `kid` não mudam.
- [ ] **Step 4:** `npx vitest run src/infrastructure && npm run typecheck && npm run lint` → PASS. Rodar também `npm run test:unit` para garantir que nada mais usa a assinatura antiga.
- [ ] **Step 5: Commit** `feat: accept JWT keys as PEM env vars and verify key pair at startup`.

### Task 2: TLS obrigatório para Postgres e Redis quando a infraestrutura exigir

**Files:**
- Modify: `src/infrastructure/config/env.ts`
- Modify: `src/infrastructure/config/env.test.ts`

**Interfaces:**
- Consumes: `parseEnv` da Task 1.
- Env nova: `REQUIRE_DATASTORE_TLS` (`booleanFromString`, padrão `false`). Quando `true`:
  - `REDIS_TLS` precisa ser `true` → issue em `['REDIS_TLS']`: `REDIS_TLS must be true when REQUIRE_DATASTORE_TLS=true`;
  - o parâmetro `sslmode` da `DATABASE_URL` precisa ser `require`, `verify-ca` ou `verify-full` → issue em `['DATABASE_URL']`: `DATABASE_URL must use sslmode=require, verify-ca or verify-full`. A mensagem nunca inclui a URL.

- [ ] **Step 1: Testes que falham** em `env.test.ts`: `REQUIRE_DATASTORE_TLS rejects REDIS_TLS=false`; `rejects DATABASE_URL without sslmode`; `rejects sslmode=prefer`; `accepts sslmode=verify-full with REDIS_TLS=true`; `issue messages never contain the database password` (URL com senha `s3cr3t`; nenhuma mensagem contém `s3cr3t`); `defaults to not requiring TLS`.
- [ ] **Step 2:** `npx vitest run src/infrastructure/config` → FAIL.
- [ ] **Step 3:** Implementar no `superRefine` lendo `new URL(DATABASE_URL).searchParams.get('sslmode')`.
- [ ] **Step 4:** `npx vitest run src/infrastructure/config && npm run typecheck && npm run lint` → PASS.
- [ ] **Step 5: Commit** `feat: enforce TLS to Postgres and Redis when REQUIRE_DATASTORE_TLS is set`.

### Task 3: Imagem sem migração no start e build ARM64

**Files:**
- Modify: `docker/Dockerfile` (stages `migrator` e `runner`)
- Create: `scripts/build-images.sh`
- Modify: `README.md` (seção de deploy/Docker: um parágrafo sobre as duas imagens)

**Interfaces:**
- Produces: duas imagens por versão: `<repo>:<tag>` (target `runner`) e `<repo>:<tag>-migrator` (target `migrator`). A Task 4 usa esse sufixo `-migrator`.
- `runner`: `CMD ["node", "dist/server.js"]`. Remover a migração do `CMD`. Manter `USER nodejs`, `HEALTHCHECK` e o resto.
- `migrator`: `CMD ["npx", "--no", "prisma", "migrate", "deploy"]` (`--no` impede download em tempo de execução).
- `scripts/build-images.sh`: `set -euo pipefail`; argumentos `--repo <uri>` (obrigatório), `--tag <tag>` (padrão `git rev-parse --short HEAD`), `--platform <p>` (padrão `linux/arm64`), `--push` (opcional). Usa `docker buildx build --platform "$PLATFORM" --target runner` e `--target migrator`, repassando `GIT_BRANCH`, `GIT_COMMIT`, `BUILD_DATE` como `--build-arg`. Sem `--push`, usa `--load`. Recusa tag `latest` (imagens imutáveis no ECR). Imprime `--help`.

- [ ] **Step 1:** Verificação que falha antes: `grep -n 'migrate deploy && node' docker/Dockerfile` encontra a linha atual.
- [ ] **Step 2:** Editar Dockerfile e criar o script (`chmod +x`).
- [ ] **Step 3:** Verificar: `grep -c 'migrate deploy && node' docker/Dockerfile` → `0`; `bash -n scripts/build-images.sh`; `shellcheck scripts/build-images.sh` se instalado (senão registrar no report); `scripts/build-images.sh --help` sai 0; `scripts/build-images.sh --repo x --tag latest` sai ≠ 0. Se o Docker estiver disponível, `docker build -f docker/Dockerfile --target runner .` conclui; se não estiver, registrar no report.
- [ ] **Step 4:** Confirmar que `docker-compose.yml` não depende da migração no start (o serviço `migrate` já usa o target `migrator`); nenhuma mudança esperada nele.
- [ ] **Step 5: Commit** `chore: split migration from runtime image and add arm64 build script`.

### Task 4: Terraform — imagem de migração, segredo de criptografia e TLS exigido

**Files:**
- Modify: `infra-terraform-proposta/modules/ecs-service/variables.tf`, `main.tf` (task definition de migração)
- Modify: `infra-terraform-proposta/stack/main.tf`, `stack/secrets.tf`, `stack/billing.tf` (se usar o mesmo padrão de migração)
- Modify: `infra-terraform-proposta/stack/tests/stack.tftest.hcl`
- Modify: `infra-terraform-proposta/README.md` (tabela de adaptações e passo de provisionamento dos segredos)

**Interfaces:**
- Consumes: sufixo `-migrator` da Task 3; variáveis `REQUIRE_DATASTORE_TLS` (Task 2), `JWT_PRIVATE_KEY`/`JWT_PUBLIC_KEY` (Task 1).
- `module ecs-service`: nova `variable "migration_image"` (string, padrão `null`); a task de migração usa `coalesce(var.migration_image, var.image)`.
- Stack auth-api: `migration_image = "<mesmo repo>:${var.auth_image_tag}-migrator"`, `migration_command = ["npx", "--no", "prisma", "migrate", "deploy"]`.
- Segredo novo `data-encryption-key` no `for_each` de `aws_secretsmanager_secret.auth`, injetado como `DATA_ENCRYPTION_KEY` (a app sai no boot em produção sem ela).
- `environment` da auth-api ganha `REQUIRE_DATASTORE_TLS = "true"`.
- README: o segredo `database-url` deve conter `?sslmode=verify-full&sslrootcert=...` ou, no mínimo, `sslmode=require` (explicar o trade-off em uma linha); `data-encryption-key` é gerado com `openssl rand -hex 32`; tabela de adaptações marca JWT por variável, migração separada e ARM64 como resolvidos na E0 (com o nome do script).

- [ ] **Step 1: Testes que falham** em `stack.tftest.hcl` (modo `plan`, mesmos mocks já usados): run `auth_api_runtime_contract` com asserts:
  - `contains(keys(module.auth_api...secrets...), "DATA_ENCRYPTION_KEY")` — use a forma de acesso que os runs existentes já usam (ex.: output ou atributo de input do módulo exposto); se nada expõe os secrets/env no plan, adicione um output `auth_runtime_contract` no stack com `{ secret_names = keys(...), require_datastore_tls = ..., migration_image = ... }` e asserte nele;
  - `require_datastore_tls == "true"`;
  - `endswith(migration_image, "-migrator")`.
- [ ] **Step 2:** `cd infra-terraform-proposta/stack && terraform init -backend=false && terraform test` → FAIL no run novo.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `terraform fmt -check -recursive infra-terraform-proposta` → sem saída; `terraform validate` em `stack`; `terraform test` → todos os runs passam; rodar também `terraform test -filter=tests/envs.tftest.hcl -var-file=../envs/homolog.tfvars` e com `prod.tfvars` (como o README descreve). Remover `.terraform/` e `.terraform.lock.hcl` gerados se não existiam antes.
- [ ] **Step 5: Commit** `fix(infra): separate migrator image, add data encryption key secret and require datastore TLS`.

### Task 5: Script do portão E0

**Files:**
- Create: `infra-terraform-proposta/scripts/e0-gate.sh`
- Modify: `infra-terraform-proposta/README.md` (seção "Portão E0" passa a chamar o script)

**Interfaces:**
- Entradas: `--env homolog|prod` (padrão `homolog`), `--api-domain <host>` (obrigatório), `--cluster <nome>`, `--billing-db-endpoint <host>` (opcional; sem ele o teste de isolamento é pulado com aviso), `--skip-waf` (opcional).
- Checagens, cada uma imprimindo `PASS`/`FAIL`/`SKIP` e o script terminando com código ≠ 0 se houver `FAIL`:
  1. `terraform plan -detailed-exitcode -var-file=../envs/<env>.tfvars` em `stack/` → exit 0 (sem diffs);
  2. `curl` em `https://<api-domain>/health/authentication_api` → 200;
  3. Isolamento: `aws ecs list-tasks` (serviço da auth-api) + `aws ecs execute-command ... nc -zv -w 3 <billing-db> 5432` → precisa **falhar** para dar PASS;
  4. WAF: 600 requisições `POST /authentication_api/api/v1/auth/login` com corpo inválido (sem credenciais reais), concorrência 20, usando `hey` se instalado, senão laço com `curl` em paralelo (`xargs -P`); PASS se houver ao menos um `403`.
- Nunca imprime segredos; não usa credenciais de usuário nos requests.
- `set -euo pipefail`, `--help`, dependências checadas no início (`terraform`, `aws`, `curl`; `hey` opcional).

- [ ] **Step 1:** `bash -n` e `shellcheck` (se instalado) no script; `--help` sai 0; sem `--api-domain` sai ≠ 0 com mensagem de uso.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3:** Repetir as verificações do Step 1 → OK.
- [ ] **Step 4: Commit** `chore(infra): add E0 gate verification script`.

### Task 6: ADRs da E0

**Files:**
- Create: `doc/adr/ADR-001-topologia-dados-e-mensageria.md`
- Create: `doc/adr/ADR-002-requisitos-nao-funcionais.md`
- Create: `doc/adr/ADR-003-identidade-compartilhada-entre-marcas.md`
- Modify: `doc/implementacao/ROADMAP_ONBOARDING_CHECKOUT.md` (E0: marcar entregas de ADR como feitas, com links; não marcar o portão)

**Conteúdo (formato: Status, Data 2026-12-12, Decisores "a definir", Contexto, Decisão, Opções consideradas com tabela Complexidade/Custo/Escalabilidade/Familiaridade, Trade-offs, Consequências, Ações):**
- ADR-001 (Status: Aceito): RDS separado auth × cobrança vs. mesmo cluster com schemas vs. mesmo banco; SQS + DLQ para webhooks do Asaas vs. processamento síncrono; EventBridge para eventos de assinatura vs. chamadas diretas. Referenciar os módulos `rds-postgres`, `billing-messaging` e `stack/billing.tf`.
- ADR-002 (Status: Proposto — números aguardam aprovação): login p95 < 300 ms, `/users/me` p95 < 150 ms, checkout start p95 < 1,5 s (inclui Asaas), RPO 5 min / RTO 1 h; como medir cada um (métrica do ALB `TargetResponseTime` por rota, alarmes do módulo `alarms`, PITR do RDS para o RPO).
- ADR-003 (Status: Proposto — texto jurídico a validar): uma identidade por e-mail compartilhada entre softwares; consentimento por aplicação (`scope`); comportamento quando o e-mail já existe em outra marca (não revelar em quais aplicações a conta existe — mitigação de enumeração, OWASP A07); texto de aviso LGPD em rascunho.

- [ ] **Step 1:** Escrever os três arquivos e atualizar o roadmap.
- [ ] **Step 2:** Verificar links relativos: `grep -o '](\.\./[^)]*)' doc/adr/*.md` e conferir que cada caminho existe.
- [ ] **Step 3: Commit** `docs: add E0 architecture decision records`.
