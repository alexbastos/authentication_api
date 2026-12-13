# 🔐 Authentication API — Identity Provider Centralizado

Microserviço de autenticação reutilizável e modular que atua como **Provedor de Identidade (IdP) centralizado**, construído com **Clean Architecture**, **Node.js**, **TypeScript** e **Fastify**.

Emite tokens **JWT RS256** padrão OAuth 2.0 / OIDC que podem ser consumidos por múltiplas aplicações sem acoplamento.

---

## 📋 Índice

- [Visão Geral](#-visão-geral)
- [Arquitetura](#-arquitetura)
- [Stack Tecnológica](#-stack-tecnológica)
- [Requisitos](#-requisitos)
- [Início Rápido](#-início-rápido)
- [Configuração](#-configuração)
- [Configuração administrativa](#-configuração-administrativa)
- [Endpoints da API](#-endpoints-da-api)
- [Social Login (Google)](#-social-login-google)
- [Token Strategy](#-token-strategy)
- [Integração com API Gateway](#-integração-com-api-gateway)
- [Banco de Dados](#-banco-de-dados)
- [Docker & Deploy](#-docker--deploy)
- [Scripts Disponíveis](#-scripts-disponíveis)
- [Estrutura do Projeto](#-estrutura-do-projeto)

---

## 🎯 Visão Geral

Este serviço é um **Identity Broker** centralizado que:

- ✅ Autentica usuários via **email/senha** ou **Social Login** (Google, Apple, Facebook, GitHub)
- ✅ Emite **seu próprio JWT** padronizado (RS256) — nenhum outro microserviço precisa saber que o Google existe
- ✅ Fornece endpoint **JWKS público** para validação stateless por outros serviços
- ✅ Implementa **Refresh Token Rotation** com detecção de reuso
- ✅ Gerencia **Sessões Ativas** (listagem e revogação remota de dispositivos)
- ✅ Registra **Histórico de Login** para auditoria de acessos
- ✅ Permite **Vincular/Desvincular** múltiplas contas sociais a um único usuário
- ✅ Mantém **blocklist de tokens** via Redis para logout efetivo
- ✅ Suporta **RBAC** (Role-Based Access Control) com roles USER e ADMIN
- ✅ Possui **Swagger UI** auto-gerado para documentação dos endpoints
- ✅ Gerencia **Client Apps** (aplicações terceiras que usam o IdP)
- ✅ Suporta **Organizações / Multi-tenancy** (com convites e gestão de membros)
- ✅ **RBAC Avançado** (permissões granulares além de roles simples)
- ✅ **Webhooks** (disparo de eventos em tempo real como `USER_CREATED`)
- ✅ **OAuth 2.0 PKCE / OIDC** (Fluxos de Authorization Code com suporte a Consentimento e UserInfo)
- ✅ Preparado para rodar em **AWS ECS Fargate** com Docker

### Fluxo de Autenticação

```
┌──────────┐    ┌────────────┐    ┌──────────────┐    ┌──────────┐
│ Frontend  │───▶│ API Gateway │───▶│  Auth Service │───▶│ PostgreSQL│
│           │    │            │    │              │    │          │
│           │    │  Valida JWT│    │ Emite JWT    │    │ Usuários │
│           │    │  via JWKS  │    │ RS256        │    │ Tokens   │
└──────────┘    └────────────┘    └──────┬───────┘    └──────────┘
                                         │
                                   ┌─────▼─────┐
                                   │   Redis    │
                                   │ Blocklist  │
                                   │ Rate Limit │
                                   └───────────┘
```

---

## 🏛 Arquitetura

O projeto segue a **Clean Architecture** (Arquitetura Limpa) do Uncle Bob, dividido em 4 camadas concêntricas:

```
┌─────────────────────────────────────────────────┐
│              Infrastructure (Camada 4)           │
│  Prisma, Redis, Fastify, Google OAuth, bcrypt   │
│  ┌─────────────────────────────────────────────┐ │
│  │         Adapters (Camada 3)                 │ │
│  │  Controllers, Routes, Schemas, Middlewares  │ │
│  │  ┌─────────────────────────────────────────┐│ │
│  │  │      Application (Camada 2)             ││ │
│  │  │  Use Cases, Ports (Interfaces)          ││ │
│  │  │  ┌─────────────────────────────────────┐││ │
│  │  │  │       Domain (Camada 1)             │││ │
│  │  │  │  Entities, Errors, Repository IF    │││ │
│  │  │  └─────────────────────────────────────┘││ │
│  │  └─────────────────────────────────────────┘│ │
│  └─────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────┘
```

### Regra de Dependência
As dependências apontam **sempre para dentro**:
- Domain não conhece nada externo
- Application conhece Domain, mas não Infrastructure
- Adapters conhecem Application e Domain
- Infrastructure implementa interfaces definidas nas camadas internas

---

## 🛠 Stack Tecnológica

| Componente | Tecnologia | Versão |
|:---|:---|:---|
| Runtime | Node.js | >= 20 LTS |
| Linguagem | TypeScript | 5.x |
| Framework Web | Fastify | 5.x |
| ORM | Prisma | 6.x |
| Banco de Dados | PostgreSQL | 15+ |
| Cache/Blocklist | Redis (ioredis) | 7+ |
| JWT | jose (RS256) | 6.x |
| Password Hash | bcrypt | 5.x |
| Validação | TypeBox + Zod | - |
| Documentação | @fastify/swagger | - |
| Rate Limiting | @fastify/rate-limit | - |
| Containerização | Docker | - |

---

## 📦 Requisitos

- **Node.js** >= 20.0.0
- **npm** >= 9.0.0
- **Docker** e **Docker Compose** (para ambiente local)
- **OpenSSL** (para gerar chaves RSA)

---

## 🚀 Início Rápido

### 1. Clone o repositório

```bash
git clone <repo-url>
cd authentication_api
```

### 2. Instale as dependências

```bash
npm install
```

### 3. Configure as variáveis de ambiente

```bash
cp .env.example .env
# Edite o arquivo .env com suas configurações
```

### 4. Gere as chaves RSA para JWT

```bash
npm run keys:generate
# ou
bash scripts/generate-keys.sh
```

### 5. Suba o banco de dados e Redis (Docker)

```bash
docker-compose up -d postgres redis
```

### 6. Execute as migrações do banco

```bash
npm run db:migrate
```

### 7. Gere o Prisma Client

```bash
npm run db:generate
```

### 8. Inicie o servidor

```bash
npm run dev
```

### 9. Acesse o Swagger UI

Em desenvolvimento, abra **http://localhost:3000/docs/authentication_api**. Em
produção, a documentação fica desabilitada por padrão e só é publicada quando
`ENABLE_SWAGGER=true`.

---

## ⚙️ Configuração

Todas as variáveis de ambiente estão documentadas no arquivo `.env.example`:

| Variável | Descrição | Default |
|:---|:---|:---|
| `PORT` | Porta do servidor | `3000` |
| `HOST` | Host de escuta | `0.0.0.0` |
| `NODE_ENV` | Ambiente (development/production/test) | `development` |
| `TRUST_PROXY` | Habilita contexto encaminhado apenas pelos proxies autorizados | `false` |
| `TRUSTED_PROXY_CIDRS` | IPs/CIDRs autorizados, separados por vírgula; obrigatório quando `TRUST_PROXY=true` | - |
| `DATABASE_URL` | Connection string PostgreSQL | - |
| `DATABASE_URL_DOCKER` | Connection string usada pelos containers (`postgres` como host) | - |
| `REDIS_HOST` | Host do Redis | `localhost` |
| `REDIS_PORT` | Porta do Redis | `6379` |
| `JWT_PRIVATE_KEY` | Chave privada RSA em PEM (aceita `\n` literal). Informe junto com `JWT_PUBLIC_KEY` (ambas ou nenhuma); tem precedência sobre `JWT_PRIVATE_KEY_PATH` | - |
| `JWT_PUBLIC_KEY` | Chave pública RSA em PEM (aceita `\n` literal). Informe junto com `JWT_PRIVATE_KEY` | - |
| `JWT_PRIVATE_KEY_PATH` | Caminho da chave privada RSA (usado se `JWT_PRIVATE_KEY` não for definida) | `./keys/private.pem` |
| `JWT_PUBLIC_KEY_PATH` | Caminho da chave pública RSA (usado se `JWT_PUBLIC_KEY` não for definida) | `./keys/public.pem` |
| `REQUIRE_DATASTORE_TLS` | Exige `REDIS_TLS=true` e `DATABASE_URL` com `sslmode=require` (Prisma não suporta `verify-ca`/`verify-full`) | `false` |
| `JWT_ACCESS_TOKEN_EXPIRY` | TTL do access token | `15m` |
| `JWT_REFRESH_TOKEN_EXPIRY_DAYS` | TTL do refresh token (dias) | `7` |
| `JWT_ISSUER` | Emissor do JWT | `authentication-api` |
| `VETORTHOPLAN_AUDIENCE` | Audiência dos tokens clínicos emitidos após seleção de organização | `vetorthoplan-api` |
| `GOOGLE_CLIENT_ID` | Client ID do Google OAuth | - |
| `GOOGLE_CLIENT_SECRET` | Client Secret do Google OAuth | - |
| `BCRYPT_SALT_ROUNDS` | Rounds do bcrypt | `12` |
| `RATE_LIMIT_MAX` | Máximo de requests por janela | `100` |
| `RATE_LIMIT_WINDOW_MS` | Janela do rate limit (ms) | `60000` |
| `CORS_ORIGIN` | Origens permitidas (separadas por vírgula) | `http://localhost:3001` |
| `TERMS_VERSION` | Versão dos Termos de Uso gravada no consentimento do onboarding (1-20 caracteres `[A-Za-z0-9._-]`); obrigatória em produção | `dev` fora de produção |
| `PRIVACY_VERSION` | Versão da Política de Privacidade (e do opt-in de marketing) gravada no onboarding; mesmas regras de `TERMS_VERSION` | `dev` fora de produção |
| `AUTH_PRODUCTS` | Registro de produtos em JSON: `{"<id>":{"audience":"...","name":"...","termsVersion":"..."}}` (`termsVersion` opcional). Ids seguem `^[a-z0-9][a-z0-9._-]{0,79}$`. A audiência de um produto não pode ser igual a `JWT_AUDIENCE` nem a `mfa-challenge`, e dois produtos não podem compartilhar audiência (a API não sobe). Todo produto citado em `AUTH_APPLICATIONS[*].products` precisa existir aqui. Quando definido, `AUTH_PRODUCTS[DEFAULT_PRODUCT_ID].audience` deve ser igual a `VETORTHOPLAN_AUDIENCE` (a API não sobe caso contrário) | produto único `DEFAULT_PRODUCT_ID` com `VETORTHOPLAN_AUDIENCE` e `APP_PRODUCT_NAME` |
| `DEFAULT_PRODUCT_ID` | Produto usado quando a troca de token não informa `productId` | `vetorthoplan` |
| `PRODUCT_ENTRY_ENFORCEMENT` | `observe` ou `enforce`; só afeta a chamada legada (sem `productId`) | `observe` |

---

## 🛠 Configuração administrativa

Aplicações (marca, URL, remetente, produtos) e produtos (audience, nome, termos) podem ser mantidos no banco por uma API administrativa, com histórico auditado e controle de concorrência.

### Precedência

1. **Banco** (tabelas editadas pela API administrativa);
2. **Ambiente** (`AUTH_APPLICATIONS` e `AUTH_PRODUCTS`);
3. **Legado** (`AUTH_APP_URLS` e os padrões `APP_URL`, `APP_PRODUCT_NAME`, `EMAIL_FROM_ADDRESS`).

Se o banco estiver indisponível, a API mantém o último snapshot bom (ou o ambiente, se nunca carregou) e login, cadastro e entrada no produto continuam funcionando.

| Variável | Descrição | Default |
|:---|:---|:---|
| `APPLICATION_CONFIG_SOURCE` | `database` ou `env`. Com `env` o banco é ignorado por completo: é o **modo de restauração** quando uma configuração ruim no banco precisa ser contornada | `database` |
| `APPLICATION_CONFIG_REFRESH_SECONDS` | Intervalo (5..300) em que cada réplica recarrega o snapshot do banco. A réplica que recebe a escrita atualiza na hora; as demais só enxergam a mudança após até esse intervalo | `30` |
| `EMAIL_ALLOWED_SENDER_DOMAINS` | Domínios permitidos em `fromAddress`, separados por vírgula. Em produção o domínio do remetente precisa estar na lista | vazio |
| `ADMIN_MFA_REQUIRED` | Exige MFA nas rotas administrativas. Só aceita `false` fora de produção; em produção a API não sobe com `false` | `true` |
| `ONBOARDING_ENABLED` | Liga/desliga o onboarding. Com `false`, `POST /onboarding` responde `503 ONBOARDING_PAUSED` e `onboarding.available` em `/users/me` fica `false` enquanto o onboarding estiver pendente | `true` |

### MFA do administrador

Toda rota administrativa exige papel `ADMIN` **e** uma sessão que concluiu o login com MFA, indicada pelo claim `amr` (`["pwd","mfa"]`) do access token. Sem isso a resposta é 403 `MFA_REQUIRED`, inclusive nas rotas `/client-apps`. Tokens emitidos para uma organização ou produto **não** carregam `amr`: o administrador deve usar o token da sua própria sessão com MFA.

### Rotas

Prefixo `/authentication_api/api/v1`. Todas exigem `ADMIN` com MFA.

| Método | Rota | Descrição |
|:---|:---|:---|
| `GET` | `/admin/applications` | Lista (banco e ambiente; cada item traz `source`) |
| `POST` | `/admin/applications` | Cria (409 `APPLICATION_ALREADY_EXISTS` se já existir) |
| `GET` | `/admin/applications/:id` | Detalhe |
| `PATCH` | `/admin/applications/:id` | Edita (exige `If-Match`) |
| `GET` | `/admin/applications/:id/history` | Histórico de auditoria |
| `POST` | `/admin/applications/:id/email-preview` | Prévia do e-mail, com HTML escapado |
| `GET` | `/admin/products` | Lista |
| `POST` | `/admin/products` | Cria (409 `PRODUCT_ALREADY_EXISTS` se já existir) |
| `GET` | `/admin/products/:id` | Detalhe |
| `PATCH` | `/admin/products/:id` | Edita (exige `If-Match`) |
| `GET` | `/admin/products/:id/history` | Histórico de auditoria |
| `GET` | `/client-apps/:id` | Detalhe do cliente OAuth |
| `PATCH` | `/client-apps/:id` | Edita o cliente (exige `If-Match`) |
| `GET` | `/client-apps/:id/history` | Histórico do cliente (nunca contém segredo) |

Observações:

- `GET /admin/applications/:id` devolve 404 para aplicações que existem só no ambiente; a listagem as mostra com `source: "env"`. Para assumir uma aplicação do ambiente, crie-a por `POST` ou rode a importação (abaixo).
- `redirectUrls` de clientes: `https`, ou `http` apenas em `127.0.0.1` ou `[::1]` (`localhost` não vale), sem fragmento e sem credenciais.
- **Atenção:** alterar a `audience` de um produto afeta apenas as **novas** sessões de organização/produto. O refresh copia a audience antiga para cada token rotacionado, então sessões existentes a mantêm até terminarem ou serem revogadas (não apenas até o access token expirar). Para que adotem a nova audience, revogue-as; a API do produto precisa aceitar a nova.
- A criação e a edição de produtos aplicam as mesmas invariantes de audience do ambiente (não pode ser `JWT_AUDIENCE` nem `mfa-challenge`, não pode repetir a de outro produto, e o produto padrão deve manter `VETORTHOPLAN_AUDIENCE`); violações devolvem 400 `INVALID_PRODUCT_CONFIG`.
- Com `APPLICATION_CONFIG_SOURCE=env`, as escritas administrativas são gravadas e auditadas, mas **não têm efeito** até a fonte voltar a `database`. A listagem continua mostrando as linhas do banco como `source: "database"` mesmo com a resolução usando o ambiente.

### Concorrência (ETag / If-Match)

Todo recurso editável devolve `ETag: "<version>"` e `version` no corpo. O `PATCH` exige `If-Match: "<version>"`:

- ausente ou malformado (inclusive `*`): 428 `PRECONDITION_REQUIRED`;
- versão diferente da atual: 412 `VERSION_CONFLICT` (nada é sobrescrito; releia e tente de novo);
- `PATCH` sem nenhuma mudança real não incrementa a versão e devolve o mesmo `ETag`.

### Importação do ambiente

```bash
npm run config:import-env              # cria no banco o que só existe no ambiente
npm run config:import-env -- --dry-run # apenas relata
```

Importa produtos (antes) e aplicações (`AUTH_PRODUCTS`, `AUTH_APPLICATIONS` e `AUTH_APP_URLS`; entradas legadas usam `APP_PRODUCT_NAME` e `EMAIL_FROM_ADDRESS`), com auditoria `system:import-env`. É idempotente e **nunca sobrescreve** o que já está no banco; imprime em JSON o que foi `created` e `skipped`.

Para cada aplicação importada que não passaria nas regras atuais (por exemplo `appUrl` com query string), o script avisa no stderr com o id e as mensagens de validação (nunca os valores) e importa a linha mesmo assim.

**Atenção:** depois que um id existe no banco, essa linha **sobrepõe** qualquer edição posterior do mesmo id em `AUTH_APPLICATIONS`/`AUTH_PRODUCTS`, e as invariantes de boot do ambiente deixam de protegê-lo. Altere-o pela API administrativa.

---

## 📡 Endpoints da API

### Auth (Autenticação)

| Método | Endpoint | Descrição | Auth |
|:---|:---|:---|:---|
| `POST` | `/api/v1/auth/register` | Registrar novo usuário | ❌ |
| `POST` | `/api/v1/auth/login` | Login com email/senha | ❌ |
| `POST` | `/api/v1/auth/login/social` | Login com social provider | ❌ |
| `POST` | `/api/v1/auth/refresh` | Renovar access token | ❌ |
| `POST` | `/api/v1/auth/organizations/:orgId/token` | Emitir token VetOrthoPlan após validar associação ativa | ✅ Bearer |
| `POST` | `/api/v1/auth/logout` | Logout (revogar tokens) | ✅ Bearer |
| `POST` | `/api/v1/auth/verify-email` | Verificar e-mail com token via JSON | ❌ |
| `GET` | `/api/v1/auth/verify-email` | Verificar e-mail clicando direto no link (Retorna HTML) | ❌ |
| `POST` | `/api/v1/auth/resend-verification` | Reenviar e-mail de verificação (Rate Limited) | ❌ |
| `POST` | `/api/v1/auth/forgot-password` | Solicitar reset de senha | ❌ |
| `POST` | `/api/v1/auth/reset-password` | Redefinir senha com token | ❌ |
| `PUT` | `/api/v1/auth/change-password` | Trocar senha (usuário logado) | ✅ Bearer |
| `POST` | `/api/v1/auth/validate` | Validar token (API Gateway) | ❌ |
| `GET` | `/api/v1/auth/.well-known/jwks.json` | Chaves públicas (JWKS) | ❌ |

Registro, reenvio de verificação, recuperação de senha e confirmação de e-mail aceitam `applicationId` opcional. Nos três primeiros, ele escolhe a URL de link, o remetente (`fromAddress`) e o nome do produto da aplicação; um id desconhecido recebe `400 AUTH_APP_URL_UNCONFIGURED`. Clientes existentes que omitem `applicationId` continuam usando `APP_URL`, `EMAIL_FROM_ADDRESS` e `APP_PRODUCT_NAME` (padrão `"Sua conta"`). Cada frontend deve enviar seu identificador para receber links do próprio produto.

Configuração:

- `AUTH_APPLICATIONS`: objeto JSON `{ "<id>": { "appUrl", "productName", "fromAddress", "products": [], "logoUrl"? } }`. `appUrl` deve ser https em produção, sem query string nem fragmento; `logoUrl`, quando informado, deve ser https em qualquer ambiente. Tem precedência sobre `AUTH_APP_URLS`.
- `AUTH_APP_URLS`: formato legado, objeto JSON `{ "<id>": "<origem>" }`, usado quando o id não existe em `AUTH_APPLICATIONS`.
- `APP_PRODUCT_NAME`: nome do produto nos e-mails quando nenhum `applicationId` é enviado (padrão `Sua conta`).
- `PASSWORD_RESET_TOKEN_EXPIRY_HOURS`: validade do link de redefinição, também exibida no e-mail.

Em `POST /auth/verify-email`, `applicationId` é opcional: quando enviado, deve corresponder à aplicação para a qual o token foi emitido (senão `400 APPLICATION_MISMATCH`); tokens legados, emitidos sem aplicação, aceitam qualquer valor. Um id não configurado recebe `400 AUTH_APP_URL_UNCONFIGURED` antes de qualquer consulta ao token.

Observações: tokens de redefinição de senha intencionalmente não são vinculados a uma aplicação (o pedido mais recente vence, mesmo entre aplicações diferentes), e o intervalo mínimo de reenvio da verificação vale entre aplicações.

### Onboarding

| Método | Endpoint | Descrição | Auth |
|:---|:---|:---|:---|
| `POST` | `/api/v1/onboarding` | Concluir o onboarding (cria a organização, grava aceites) | ✅ Bearer (e-mail verificado) |

O onboarding é único por usuário e atômico: cria a organização, o vínculo `OWNER`, os aceites (termos, privacidade e marketing) e marca `onboarding_completed_at`. O `userId` vem sempre do token; os corpos têm chaves estritas (campo desconhecido, como `userId`, resulta em `400`). Resposta `201`: `{ organization: { id, name, type, plan }, onboarding: { status: "completed", completedAt } }`.

Duas variantes, discriminadas por `accountType`:

| Campo | `INDIVIDUAL` | `ORGANIZATION` |
|:---|:---|:---|
| `accountType` | `"INDIVIDUAL"` | `"ORGANIZATION"` |
| Nome | `name` (obrigatório, 2-100) | `organizationName` (obrigatório, 2-100) |
| Perfil | `occupation`: `orthopedic-surgeon`, `general-surgeon`, `general-practitioner`, `resident`, `student`, `educator`, `other`; `referralSource` (1-200) | `memberJobTitle`: `owner`, `clinical-director`, `veterinarian`, `manager`, `other`; `teamSize`: `solo`, `small`, `medium`, `large` |
| Comuns | `acceptedTerms` (literal `true`), `marketingOptIn` (booleano obrigatório), `locale` (1-10, opcional) | idem |

Strings vazias são rejeitadas. O plano inicial é sempre `STARTER`; slugs duplicados recebem sufixo automaticamente. As versões dos documentos aceitos vêm do servidor (`TERMS_VERSION` e `PRIVACY_VERSION`), nunca do cliente.

Erros:

| Status | Código | Quando |
|:---|:---|:---|
| `400` | `VALIDATION_ERROR` | Corpo inválido (nada é gravado) |
| `401` | `MISSING_TOKEN`, `INVALID_TOKEN`, ... | Sem sessão válida |
| `403` | `EMAIL_NOT_VERIFIED` | E-mail ainda não verificado |
| `409` | `ONBOARDING_ALREADY_COMPLETED` | Onboarding já concluído (inclui chamadas paralelas: uma vence, as demais recebem 409) |
| `409` | `INDIVIDUAL_ACCOUNT_RESTRICTED` | Operação de equipe numa conta individual (ver abaixo) |

Situação em `GET /users/me`: o campo `onboarding` traz `{ status: "pending" | "completed", completedAt, pendingInvitations }`; `pendingInvitations` só aparece quando `status` é `pending`. `GET /organizations` passa a devolver `type` (`INDIVIDUAL` | `ORGANIZATION`) e `plan` (`STARTER` | `PRO` | `ENTERPRISE`) em cada item.

Contas individuais não aceitam equipe: convidar membros, aceitar convite para ela, trocar papel e remover membro retornam `409 INDIVIDUAL_ACCOUNT_RESTRICTED`. Aceitar um convite para qualquer organização que não seja `INDIVIDUAL` conclui o onboarding do usuário na mesma transação; se ele já estava concluído, o aceite continua válido, cria o vínculo e preserva a data original. A verificação do tipo da organização no momento do aceite é a autoritativa e roda dentro da transação (a checagem no caso de uso é só um atalho). Aceite de convite e `POST /onboarding` simultâneos são serializados por lock na linha do usuário; quem recebe `409 ONBOARDING_ALREADY_COMPLETED` é o `POST /onboarding` concorrente, nunca o aceite.

Ordem de deploy: (1) `npm run db:migrate:prod`; (2) deploy da API (com `TERMS_VERSION` e `PRIVACY_VERSION`); (3) backfill `psql "$DATABASE_URL" -f scripts/backfill-onboarding.sql` (marca como concluídos os usuários que já pertencem a uma organização ativa; idempotente, em transação); (4) queries de verificação, no fim do mesmo arquivo (somente `SELECT`; a primeira deve retornar `0`).

### Entrada no produto

A organização precisa **entrar** num produto antes de receber tokens para ele. A entrada fica em `organization_products` (`ACTIVE` | `SUSPENDED`, única por organização + produto). O onboarding global (E2) não é repetido ao entrar num segundo software: quem já concluiu entra direto.

| Método | Endpoint | Descrição | Auth |
|:---|:---|:---|:---|
| `POST` | `/api/v1/organizations/:orgId/products` | Registra a entrada. Corpo estrito: `{ applicationId, productId, acceptedTerms? }`. `201` quando cria, `200` com o mesmo corpo quando já existia | ✅ Owner/Admin |
| `GET` | `/api/v1/organizations/:orgId/products` | Lista as entradas da organização | ✅ Qualquer membro |
| `POST` | `/api/v1/auth/organizations/:orgId/token` | Corpo opcional `{ productId }`: emite o token na audiência do produto, com a claim `product_id` | ✅ Bearer |

Regras de autorização: a organização precisa existir e estar ativa; `NOT_ORGANIZATION_MEMBER` e `INSUFFICIENT_ORG_ROLE` são verificados antes de revelar qualquer coisa sobre aplicação ou produto. Só `OWNER` ou `ADMIN` registram a entrada. O produto precisa estar habilitado para a aplicação (`AUTH_APPLICATIONS[*].products`). Se o produto tem `termsVersion`, `acceptedTerms` deve ser `true`; a versão vem sempre do servidor e o aceite é gravado em `user_consents` com `scope = product:<productId>`, IP e user agent.

Erros:

| Status | Código | Quando |
|:---|:---|:---|
| `400` | `AUTH_APP_URL_UNCONFIGURED` | `applicationId` desconhecido |
| `400` | `UNKNOWN_PRODUCT` | `productId` fora do registro |
| `400` | `PRODUCT_TERMS_NOT_ACCEPTED` | Produto com termos e `acceptedTerms` ausente/falso |
| `404` | `ORGANIZATION_NOT_FOUND` | Organização inexistente ou inativa |
| `403` | `NOT_ORGANIZATION_MEMBER`, `INSUFFICIENT_ORG_ROLE` | Sem vínculo ou sem papel `OWNER`/`ADMIN` |
| `403` | `PRODUCT_NOT_ALLOWED_FOR_APPLICATION` | Produto não habilitado para a aplicação |
| `403` | `PRODUCT_NOT_ENABLED` | Troca de token para produto em que a organização não tem entrada `ACTIVE` |

Claim `org_role`: todo token de organização (troca em `POST /auth/organizations/:orgId/token` e seus refreshes) carrega `org_role` ∈ `OWNER` | `ADMIN` | `MEMBER` | `VIEWER`, o papel do usuário no vínculo com a organização. No refresh o papel é relido do vínculo (mudança de papel vale a partir da próxima renovação, nunca é copiado do token antigo). Tokens sem organização (login comum) não têm `org_role`; verificadores devem tratar a ausência como sem permissão de escrita. Serviços como o de cobrança usam `OWNER`/`ADMIN` para autorizar compras.

Tokens por produto: com `productId`, a entrada `ACTIVE` é sempre exigida, o token usa a audiência do produto e carrega `product_id`; o refresh revalida a entrada (suspensão da entrada derruba renovações). Sem `productId` (chamada legada), o token usa a audiência do produto padrão e `PRODUCT_ENTRY_ENFORCEMENT` decide: em `observe` a chamada passa e, quando a organização não tem entrada, registra o log `product_entry_would_block`; em `enforce` ela é recusada como `PRODUCT_NOT_ENABLED`.

Convites: `applicationId` opcional identifica o software de origem (desconhecido → `400 AUTH_APP_URL_UNCONFIGURED`). Há no máximo um convite pendente por (organização, e-mail sem distinção de maiúsculas): outro convite retorna `409 INVITATION_ALREADY_PENDING`; um pendente expirado é revogado e substituído. A migração revogou convites pendentes duplicados já existentes, mantendo o mais recente.

Ordem de deploy: (1) `npm run db:migrate:prod`; (2) deploy da API com `AUTH_PRODUCTS` e `PRODUCT_ENTRY_ENFORCEMENT=observe`; (3) backfill `psql "$DATABASE_URL" -v product_id=vetorthoplan -f scripts/backfill-product-entries.sql` (entrada `ACTIVE` para cada organização ativa sem entrada; idempotente, em transação); (4) queries de verificação, no fim do mesmo arquivo (somente `SELECT`; as duas primeiras devem retornar `0`); (5) acompanhar os logs `product_entry_would_block`; (6) trocar para `PRODUCT_ENTRY_ENFORCEMENT=enforce`, somente depois de os logs `product_entry_would_block` ficarem em zero por um período sustentado e de o frontend chamar `POST /organizations/:orgId/products` (ou enviar `productId` na troca de token) para as organizações criadas depois do backfill: o onboarding e `POST /organizations` **não** criam entrada no produto, então, em `enforce`, essas organizações recebem `PRODUCT_NOT_ENABLED`. Rollback: voltar a `observe`; a migração é aditiva.

### Autenticação 2FA (MFA)

| Método | Endpoint | Descrição | Auth |
|:---|:---|:---|:---|
| `POST` | `/api/v1/auth/mfa/setup` | Iniciar configuração do MFA | ✅ Bearer |
| `POST` | `/api/v1/auth/mfa/verify-setup` | Confirmar e ativar MFA | ✅ Bearer |
| `POST` | `/api/v1/auth/mfa/verify` | Validar código MFA (Passo 2 do Login) | ❌ (Usa `mfaToken`) |
| `POST` | `/api/v1/auth/mfa/disable` | Desativar MFA | ✅ Bearer |
| `GET`  | `/api/v1/auth/mfa/status` | Ver status atual do MFA | ✅ Bearer |
| `POST` | `/api/v1/auth/mfa/recovery-codes/regenerate` | Gerar novos códigos de recuperação | ✅ Bearer |
| `POST` | `/api/v1/auth/mfa/email-code` | Enviar código MFA por E-mail | ❌ (Usa `mfaToken`) |

O login sempre responde `200 OK` quando as credenciais estão corretas e usa o campo `type` como discriminador:

```json
{
  "type": "authenticated",
  "accessToken": "jwt-access-token",
  "refreshToken": "refresh-token",
  "user": {
    "id": "user-id",
    "name": "Nome",
    "email": "usuario@email.com",
    "role": "USER",
    "emailVerified": true
  }
}
```

```json
{
  "type": "mfa_required",
  "mfaToken": "temporary-mfa-token",
  "availableMethods": ["TOTP", "EMAIL", "RECOVERY"]
}
```

O `mfaToken` é válido por 5 minutos, pertence a uma única tentativa, não funciona como Bearer token e é invalidado após o sucesso ou após 5 códigos inválidos. Contas TOTP podem usar `TOTP` ou `EMAIL`; contas EMAIL usam `EMAIL`; `RECOVERY` só é anunciado enquanto existirem códigos não utilizados. Para solicitar o código por e-mail durante o login, envie o `mfaToken` a `/auth/mfa/email-code`. Para desativar MFA ou regenerar códigos de uma conta EMAIL, autentique com Bearer, envie `{}` a esse endpoint e depois informe `method: "EMAIL"` na operação.

O setup TOTP sempre retorna `secret` e o QR code como Data URL PNG. O setup EMAIL envia o código automaticamente. Um novo setup substitui qualquer configuração pendente. A ativação e a regeneração retornam exatamente 10 códigos de recuperação no formato `XXXXXXXX-XXXXXXXX`; eles são exibidos uma única vez e só uma nova regeneração produz outra lista.

Erros MFA possuem códigos estáveis: `MFA_TOKEN_INVALID` e `MFA_TOKEN_EXPIRED` (`401`), `MFA_CODE_INVALID` (`401`), `MFA_METHOD_NOT_ALLOWED`, `MFA_NOT_ENABLED` e `MFA_SETUP_NOT_STARTED` (`400`), `MFA_ALREADY_ENABLED` (`409`), `MFA_ATTEMPTS_EXCEEDED` e `MFA_RATE_LIMITED` (`429`). O OpenAPI em `/docs/authentication_api/` contém exemplos de todas as etapas.

### Contexto do cliente encaminhado pelo BFF

Quando o fluxo passa por um BFF, ele deve encaminhar o IP e o User-Agent originais
para `login`, `login/social`, `mfa/verify` e `refresh`:

```http
X-Forwarded-For: 200.160.2.3
X-Original-User-Agent: Mozilla/5.0 ... Chrome/128.0
```

A API só utiliza esses headers quando `TRUST_PROXY=true` e o endereço do proxy que
abriu a conexão consta em `TRUSTED_PROXY_CIDRS`. Clientes diretos não conseguem
sobrescrever o IP ou o User-Agent persistido usando esses headers. O BFF deve
sobrescrever — e não concatenar a partir de entrada não confiável —
`X-Original-User-Agent`, e encaminhar a cadeia de IPs recebida apenas de sua
infraestrutura de borda confiável.

Exemplo para autorizar um único IP de saída do BFF:

```dotenv
TRUST_PROXY=true
TRUSTED_PROXY_CIDRS=203.0.113.10/32
```

Para uma **HTTP API do AWS API Gateway**, inclua todos os CIDRs de saída do
serviço na região da integração, e não apenas o IP observado em uma única
requisição. Esses endereços podem mudar. A aplicação também converte o header
RFC 7239 `Forwarded`, emitido por HTTP APIs, para a cadeia utilizada pelo
Fastify. Se `TRUST_PROXY=false`, o endereço do Gateway continuará sendo salvo.

Exemplo com o data source do provider AWS no Terraform:

```hcl
data "aws_ip_ranges" "api_gateway" {
  regions  = [var.aws_region]
  services = ["api_gateway"]
}
```

```dotenv
TRUST_PROXY=true
TRUSTED_PROXY_CIDRS=<cidr_blocks e ipv6_cidr_blocks separados por vírgula>
```

Em produção, restrinja também o acesso direto ao origin (por exemplo, usando
uma integração privada com VPC Link). Uma allowlist de faixas públicas da AWS
identifica a infraestrutura do serviço, mas não identifica exclusivamente a sua
API Gateway.

### Users (CRUD)

| Método | Endpoint | Descrição | Auth |
|:---|:---|:---|:---|
| `GET` | `/api/v1/users/me` | Perfil do usuário autenticado | ✅ Bearer |
| `GET` | `/api/v1/users` | Listar usuários (paginado) | ✅ Admin |
| `GET` | `/api/v1/users/:id` | Buscar usuário por ID | ✅ Bearer |
| `PUT` | `/api/v1/users/:id` | Atualizar usuário | ✅ Bearer |
| `DELETE` | `/api/v1/users/:id` | Desativar usuário (soft delete) | ✅ Bearer |
| `POST` | `/api/v1/users/me/avatar` | Upload de avatar (multipart, PNG/JPEG, até 5 MB) | ✅ Bearer |
| `DELETE` | `/api/v1/users/me/avatar` | Remover avatar do perfil | ✅ Bearer |

O upload usa `multipart/form-data` com o campo obrigatório `avatar`. A URL retornada é pré-assinada e válida por 7 dias; um novo `GET /api/v1/users/me` gera uma URL renovada para avatares armazenados internamente. A remoção é idempotente e retorna `200` mesmo quando não há avatar. O avatar não pode ser alterado pelo `PUT /api/v1/users/:id`.

### Controle de Sessão e Segurança

| Método | Endpoint | Descrição | Auth |
|:---|:---|:---|:---|
| `GET` | `/api/v1/users/me/sessions` | Listar sessões (dispositivos) ativas | ✅ Bearer |
| `DELETE` | `/api/v1/users/me/sessions/:id` | Revogar (deslogar) sessão específica | ✅ Bearer |
| `GET` | `/api/v1/users/me/login-history` | Histórico de tentativas de login | ✅ Bearer |
| `POST` | `/api/v1/users/me/social` | Vincular nova conta social | ✅ Bearer |
| `DELETE` | `/api/v1/users/me/social/:provider` | Desvincular conta social | ✅ Bearer |

Cada login bem-sucedido cria uma sessão independente para o dispositivo/aplicação. Sessões simultâneas são suportadas; um novo login não revoga os demais. A revogação pode ser feita individualmente pelo endpoint de sessões. Isso preserva sessões do CaptaGov quando o mesmo usuário entra no VetOrthoPlan e permite que uma identidade mantenha vínculos em várias organizações. A escolha de organização permanece no fluxo de emissão do token clínico e não altera os vínculos da conta.

### Client Apps

| Método | Endpoint | Descrição | Auth |
|:---|:---|:---|:---|
| `POST` | `/api/v1/client-apps` | Registrar app cliente | ✅ Admin |
| `GET` | `/api/v1/client-apps` | Listar apps clientes | ✅ Admin |

### Organizações (Multi-tenancy)

| Método | Endpoint | Descrição | Auth |
|:---|:---|:---|:---|
| `POST` | `/api/v1/organizations` | Criar organização | ✅ Bearer |
| `GET` | `/api/v1/organizations` | Listar minhas organizações | ✅ Bearer |
| `GET` | `/api/v1/organizations/:orgId` | Buscar organização por ID | ✅ Membro |
| `PUT` | `/api/v1/organizations/:orgId` | Atualizar organização | ✅ Owner/Admin |
| `GET` | `/api/v1/organizations/:orgId/members` | Listar membros da organização | ✅ Membro |
| `POST` | `/api/v1/organizations/:orgId/invitations` | Convidar usuário | ✅ Owner/Admin |
| `POST` | `/api/v1/organizations/invitations/accept` | Aceitar convite via token | ✅ Bearer |
| `DELETE` | `/api/v1/organizations/:orgId/members/:userId` | Remover membro | ✅ Owner/Admin |
| `PUT` | `/api/v1/organizations/:orgId/members/:userId/role`| Alterar role do membro | ✅ Owner |
| `POST` | `/api/v1/organizations/:orgId/products` | Registrar a entrada da organização num produto | ✅ Owner/Admin |
| `GET` | `/api/v1/organizations/:orgId/products` | Listar produtos em que a organização entrou | ✅ Membro |

### RBAC (Role-Based Access Control) Avançado

| Método | Endpoint | Descrição | Auth |
|:---|:---|:---|:---|
| `GET` | `/api/v1/rbac/permissions` | Listar permissões disponíveis no sistema | ✅ Admin |
| `POST` | `/api/v1/rbac/roles` | Criar nova Custom Role com permissões | ✅ Admin |
| `GET` | `/api/v1/rbac/roles` | Listar Custom Roles | ✅ Admin |
| `POST` | `/api/v1/rbac/users/:userId/roles` | Atribuir Role a um Usuário | ✅ Admin |
| `DELETE` | `/api/v1/rbac/users/:userId/roles/:roleId` | Revogar Role de um Usuário | ✅ Admin |

### Webhooks

| Método | Endpoint | Descrição | Auth |
|:---|:---|:---|:---|
| `POST` | `/api/v1/webhooks` | Registrar novo Webhook Endpoint | ✅ Admin |
| `GET` | `/api/v1/webhooks` | Listar Webhooks Ativos | ✅ Admin |
| `PUT` | `/api/v1/webhooks/:id` | Atualizar Webhook (URL, secret, events) | ✅ Admin |
| `DELETE` | `/api/v1/webhooks/:id` | Desativar Webhook | ✅ Admin |

### OAuth 2.0 PKCE / OIDC

| Método | Endpoint | Descrição | Auth |
|:---|:---|:---|:---|
| `GET` | `/oauth/authorize` | Authorization Endpoint (Geração de Code) | ✅ sessão Bearer interna |
| `POST` | `/oauth/consent` | Salvar Consentimento de Scopes | ✅ sessão Bearer interna |
| `POST` | `/oauth/token` | Token Endpoint (`authorization_code` ou `client_credentials`) | ❌ (Client Auth) |
| `GET/POST`| `/oauth/userinfo` | OIDC UserInfo Endpoint | ✅ access token OAuth |

#### Grant `client_credentials` (clientes de serviço)

Serviço-a-serviço, sem usuário: o token tem `tokenUse: "service"`, a audiência cadastrada no cliente (`billing-api`), escopos explícitos, nunca `org_id`, e não é aceito nas rotas de usuário. Sem refresh token nem `id_token`; a resposta traz `Cache-Control: no-store`.

```bash
curl -X POST https://<auth-host>/oauth/token \
  -u "$CLIENT_ID:$CLIENT_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"grant_type":"client_credentials","scope":"billing:read:vetorthoplan"}'
```

O corpo é JSON (`grant_type=client_credentials`, `scope=billing:read:vetorthoplan`); `client_id`/`client_secret` no corpo só valem se o cliente foi cadastrado com `client_secret_post`. Sem `scope`, vale todo o conjunto cadastrado. O endpoint tem rate limit de 30 req/min por IP.

Clientes de serviço são cadastrados por um `ADMIN` global com `grantTypes: ["client_credentials"]`, `serviceAudience: "billing-api"` e `scopes: ["billing:read:vetorthoplan"]`; o cliente da API clínica se chama `orthovetia_backend`.

### Outros

| Método | Endpoint | Descrição |
|:---|:---|:---|
| `GET` | `/health/authentication_api` | Readiness de PostgreSQL e Redis |
| `GET` | `/docs/authentication_api` | Swagger UI (desabilitado por padrão em produção) |

---

## 🌐 Social Login (Google)

### Como funciona

1. O **Frontend** exibe o botão "Login com Google"
2. O Google autentica o usuário e devolve um **ID Token**
3. O Frontend envia esse ID Token para `POST /api/v1/auth/login/social`
4. O serviço **valida** o token com o Google, **descarta** o token do Google
5. O serviço **encontra ou cria** o usuário e emite o **seu próprio JWT**
6. O Frontend passa a usar apenas o JWT interno para todos os outros microserviços

### Configuração do Google

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/)
2. Crie um projeto e ative a API "Google+ API" ou "People API"
3. Em **Credentials**, crie um **OAuth 2.0 Client ID** (tipo: Web Application)
4. Copie o `Client ID` e `Client Secret` para o `.env`

### Request de exemplo

```bash
curl -X POST http://localhost:3000/api/v1/auth/login/social \
  -H "Content-Type: application/json" \
  -d '{
    "provider": "GOOGLE",
    "token": "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9..."
  }'
```

### Adicionando novos provedores

Para adicionar um novo provedor (ex: Apple):

1. Crie `src/infrastructure/social/apple-oauth.provider.ts` implementando `ISocialAuthProvider`
2. Registre no container (`src/container.ts`):
   ```typescript
   socialRegistry.register(new AppleOAuthProvider(env.APPLE_CLIENT_ID));
   ```
3. **Nenhuma mudança** nas camadas Domain, Application ou Adapters!

---

## 🔑 Token Strategy

### Access Token (JWT RS256)

- **Algoritmo**: RS256 (assimétrico)
- **TTL**: 15 minutos (configurável)
- **Conteúdo**: `sub` (userId), `email`, `role`, `jti` (unique ID), `iat`, `exp`, `iss`; tokens do VetOrthoPlan também incluem `org_id` e usam `aud=vetorthoplan-api`
- **Verificação**: Outros serviços verificam usando a chave pública via JWKS endpoint
- **Token clínico**: após login, o cliente chama `/api/v1/auth/organizations/:orgId/token`; o serviço confirma organização ativa e associação do usuário e emite `aud=vetorthoplan-api` com `org_id`. O refresh mantém esses dois valores e revalida a associação.

### Refresh Token

- **Formato**: UUID opaco
- **TTL**: 7 dias (configurável)
- **Armazenamento**: PostgreSQL com campo `family` para detecção de reuso
- **Rotação**: Cada uso gera um novo par (access + refresh) e invalida o anterior

### Detecção de Reuso de Refresh Token

```
Cenário: Atacante rouba o refresh token T1

Tempo 1: Usuário legítimo usa T1 → Recebe T2 (T1 é revogado)
Tempo 2: Atacante tenta usar T1 (já revogado)
         → Sistema detecta reuso
         → TODOS os tokens da família são revogados
         → Usuário legítimo é deslogado (segurança)
```

### Token Blocklist (Redis)

- Quando o usuário faz logout, o `jti` do access token é adicionado ao Redis
- O TTL no Redis é igual ao tempo restante de expiração do token
- Toda validação de token consulta o Redis antes de aceitar

---

## 🌉 Integração com API Gateway

### Opção 1: Validação via endpoint `/validate`

O API Gateway pode chamar `POST /api/v1/auth/validate` passando o token:

```bash
curl -X POST http://auth-service:3000/api/v1/auth/validate \
  -H "Content-Type: application/json" \
  -d '{"token": "eyJ..."}'
```

Resposta:
```json
{
  "valid": true,
  "payload": {
    "sub": "user-id-123",
    "email": "user@example.com",
    "role": "USER",
    "jti": "unique-token-id",
    "iat": 1720000000,
    "exp": 1720000900,
    "iss": "authentication-api"
  }
}
```

### Opção 2: Validação via JWKS (recomendado para performance)

O API Gateway busca a chave pública do endpoint JWKS e valida o JWT localmente, sem fazer chamada HTTP ao auth service:

```
GET http://auth-service:3000/api/v1/auth/.well-known/jwks.json
```

### AWS API Gateway

No AWS API Gateway, configure um **Lambda Authorizer** que:
1. Busca a chave pública do JWKS endpoint (com cache de 5 minutos)
2. Verifica a assinatura RS256 do token
3. Retorna as claims do token como contexto da requisição

---

## 🗄 Banco de Dados

### Migrações Prisma

As migrações versionadas em `prisma/migrations/` são a fonte de verdade do
schema e devem ser aplicadas em todos os ambientes:

```bash
# Criar e aplicar migration
npm run db:migrate

# Aplicar migrations em produção
npm run db:migrate:prod

# Visualizar banco no Prisma Studio
npx prisma studio
```

Os arquivos em `scripts/sql/` são legados e não devem ser usados para criar um
banco novo. Em particular, o seed histórico contém somente credenciais de
desenvolvimento e não é executado pelo Compose.

### Modelo de Dados

```
┌──────────────┐     ┌─────────────────┐     ┌───────────────┐
│    users     │     │ social_accounts  │     │ refresh_tokens│
├──────────────┤     ├─────────────────┤     ├───────────────┤
│ id       PK  │──┬──│ id          PK  │     │ id        PK  │
│ name         │  │  │ user_id     FK  │     │ token         │
│ email    UQ  │  │  │ provider        │     │ user_id   FK  │──┐
│ password_hash│  │  │ provider_acct_id│     │ family        │  │
│ role         │  │  └─────────────────┘     │ user_agent    │  │
│ status       │  │                          │ ip_address    │  │
│ created_at   │  │                          │ device_name   │  │
│ updated_at   │  │  ┌───────────────┐       │ expires_at    │  │
└──────────────┘  │  │  client_apps  │       │ revoked_at    │  │
                  │  ├───────────────┤       └───────────────┘  │
                  ├──│ id        PK  │                          │
                  │  │ name          │                          │
                  │  │ client_id  UQ │       ┌───────────────┐  │
                  │  │ client_secret │       │ login_history │  │
                  │  │ redirect_urls │       ├───────────────┤  │
                  │  │ is_active     │       │ id        PK  │  │
                  │  └───────────────┘       │ user_id   FK  │──┘
                  │                          │ status        │
                  │                          │ method        │
                  │                          │ ip_address    │
                  │                          │ device_name   │
                  └──────────────────────────│ fail_reason   │
                                             └───────────────┘
```

---

## 🐳 Docker & Deploy

### Ambiente Local

```bash
# Subir tudo (app + postgres + redis)
docker-compose up -d

# O serviço migrate aplica prisma/migrations antes de liberar a API
docker-compose logs migrate

# Subir apenas banco e redis (para dev local)
docker-compose up -d postgres redis

# Ver logs
docker-compose logs -f app

# Parar tudo
docker-compose down
```

### Build da Imagem

```bash
docker build -t authentication-api -f docker/Dockerfile .
```

O build gera duas imagens por versão: `<repo>:<tag>` (target `runner`, apenas `node dist/server.js`, sem migração no start) e `<repo>:<tag>-migrator` (target `migrator`, executa `prisma migrate deploy` como task one-off no ECS). As imagens são ARM64 (Graviton) por padrão e as tags são imutáveis (`latest` é recusada):

```bash
scripts/build-images.sh --repo <account>.dkr.ecr.<region>.amazonaws.com/plataforma/auth-api --tag <tag> --push
```

### Deploy no AWS ECS Fargate

1. **Provisionamento e imagens:** siga os passos de provisionamento em [`infra-terraform-proposta/README.md`](infra-terraform-proposta/README.md) e publique as imagens (runtime e `-migrator`, tags imutáveis) com `scripts/build-images.sh` no repositório do output `ecr_repositories["plataforma/auth-api"]`.

2. **Task Definition (gerada pelo Terraform)** — configure:
   - Image: `<ecr_repositories["plataforma/auth-api"]>:<tag>`
   - CPU: 256 (0.25 vCPU) ou 512
   - Memory: 512 MB ou 1024 MB
   - Port Mapping: 3000
   - Environment variables via AWS Secrets Manager
   - Health check: `GET /health/authentication_api`

3. **Infraestrutura AWS recomendada:**
   - **Amazon RDS** PostgreSQL 15 (Multi-AZ para produção)
   - **Amazon ElastiCache** Redis 7 (cluster mode)
   - **AWS Secrets Manager** para chaves RSA e credenciais
   - **Application Load Balancer** na frente do ECS
   - **API Gateway** para gerenciar rotas e rate limiting

---

## 📝 Scripts Disponíveis

| Script | Comando | Descrição |
|:---|:---|:---|
| Dev | `npm run dev` | Inicia em modo desenvolvimento (hot reload) |
| Build | `npm run build` | Compila TypeScript para JavaScript |
| Start | `npm start` | Inicia em modo produção |
| Type Check | `npm run typecheck` | Verifica tipos TypeScript |
| Lint | `npm run lint` | Verifica code style (Biome) |
| Lint Fix | `npm run lint:fix` | Corrige code style automaticamente |
| Test | `npm test` | Executa todos os testes |
| Test Unit | `npm run test:unit` | Testes unitários (domain + application) |
| Test Integration | `npm run test:integration` | Testes de integração |
| DB Generate | `npm run db:generate` | Gera Prisma Client |
| DB Migrate | `npm run db:migrate` | Cria/aplica migrações (dev) |
| DB Migrate Prod | `npm run db:migrate:prod` | Aplica migrações (produção) |
| DB Studio | `npm run db:studio` | Abre Prisma Studio |
| Keys Generate | `npm run keys:generate` | Gera par de chaves RSA |
| Docker Up | `npm run docker:up` | Sobe ambiente Docker |
| Docker Down | `npm run docker:down` | Para ambiente Docker |

---

## 📁 Estrutura do Projeto

```
authentication_api/
├── src/
│   ├── domain/                          # 🟢 Camada 1: Entidades
│   │   ├── entities/                    # Objetos de domínio puros
│   │   │   ├── user.entity.ts           # User + ProviderInfo (value object)
│   │   │   ├── role.entity.ts           # Enums: Role, UserStatus, SocialProvider
│   │   │   ├── client-app.entity.ts     # ClientApp (apps terceiras)
│   │   │   ├── refresh-token.entity.ts  # RefreshToken com rotação
│   │   │   └── index.ts
│   │   ├── errors/                      # Erros de domínio tipados
│   │   │   ├── domain-errors.ts         # Hierarquia de erros
│   │   │   └── index.ts
│   │   └── repositories/               # Contratos (interfaces)
│   │       ├── user.repository.ts       # IUserRepository
│   │       ├── refresh-token.repository.ts
│   │       ├── client-app.repository.ts
│   │       └── index.ts
│   │
│   ├── application/                     # 🔵 Camada 2: Casos de Uso
│   │   ├── use-cases/
│   │   │   ├── auth/                    # Autenticação
│   │   │   │   ├── authenticate-user.use-case.ts
│   │   │   │   ├── authenticate-social.use-case.ts
│   │   │   │   ├── validate-token.use-case.ts
│   │   │   │   ├── refresh-token.use-case.ts
│   │   │   │   └── revoke-token.use-case.ts
│   │   │   ├── user/                    # CRUD Usuários
│   │   │   │   ├── register-user.use-case.ts
│   │   │   │   ├── get-user.use-case.ts
│   │   │   │   ├── update-user.use-case.ts
│   │   │   │   ├── delete-user.use-case.ts
│   │   │   │   └── list-users.use-case.ts
│   │   │   ├── client-app/              # Apps Clientes
│   │   │   │   ├── register-client-app.use-case.ts
│   │   │   │   └── list-client-apps.use-case.ts
│   │   │   ├── rbac/                    # RBAC Avançado
│   │   │   ├── webhook/                 # Disparo de Webhooks
│   │   │   └── oauth/                   # OAuth PKCE / OIDC
│   │   └── ports/                       # Interfaces para infraestrutura
│   │       ├── hasher.port.ts           # IHasher
│   │       ├── token-manager.port.ts    # ITokenManager
│   │       ├── social-auth.port.ts      # ISocialAuthProvider
│   │       ├── cache.port.ts            # ICacheProvider
│   │       └── index.ts
│   │
│   ├── adapters/                        # 🟡 Camada 3: Adaptadores
│   │   └── http/
│   │       ├── controllers/             # Recebem HTTP, chamam Use Cases
│   │       │   ├── auth.controller.ts
│   │       │   ├── user.controller.ts
│   │       │   ├── client-app.controller.ts
│   │       │   ├── rbac.controller.ts
│   │       │   ├── webhook.controller.ts
│   │       │   └── oauth.controller.ts
│   │       ├── routes/                  # Definição de endpoints + schemas
│   │       │   ├── auth.routes.ts
│   │       │   ├── user.routes.ts
│   │       │   ├── client-app.routes.ts
│   │       │   ├── rbac.routes.ts
│   │       │   ├── webhook.routes.ts
│   │       │   └── oauth.routes.ts
│   │       ├── schemas/                 # TypeBox (validação + Swagger)
│   │       │   ├── auth.schema.ts
│   │       │   ├── user.schema.ts
│   │       │   └── client-app.schema.ts
│   │       └── middlewares/             # Hooks de autenticação/autorização
│   │           ├── auth.middleware.ts
│   │           └── role.middleware.ts
│   │
│   ├── infrastructure/                  # 🔴 Camada 4: Frameworks & Drivers
│   │   ├── database/
│   │   │   └── repositories/           # Implementações Prisma
│   │   │       ├── prisma-user.repository.ts
│   │   │       ├── prisma-refresh-token.repository.ts
│   │   │       └── prisma-client-app.repository.ts
│   │   ├── cache/
│   │   │   └── redis-cache.provider.ts  # Redis (ioredis)
│   │   ├── security/
│   │   │   ├── bcrypt-hasher.ts         # bcrypt
│   │   │   └── jose-token-manager.ts    # JWT RS256 + JWKS
│   │   ├── social/
│   │   │   ├── google-oauth.provider.ts # Google OAuth
│   │   │   └── social-auth-registry.ts  # Registry de providers
│   │   └── config/
│   │       └── env.ts                   # Validação de env vars (Zod)
│   │
│   ├── container.ts                     # 🔧 Composição de dependências (DI)
│   ├── app.ts                           # Fastify setup + plugins + error handler
│   └── server.ts                        # Entry point + graceful shutdown
│
├── prisma/
│   └── schema.prisma                    # Schema do Prisma ORM
│
├── scripts/
│   ├── generate-keys.sh                 # Gerar chaves RSA
│   └── sql/                             # Scripts SQL
│       ├── 001_create_tables.sql        # Criação das tabelas
│       ├── 002_seed_data.sql            # Dados iniciais
│       └── 003_cleanup_expired_tokens.sql
│
├── docker/
│   └── Dockerfile                       # Multi-stage build
├── docker-compose.yml                   # Dev environment
├── .env.example                         # Template de variáveis
├── .gitignore
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── README.md                            # Este arquivo
```

---

## 📄 Licença

ISC
