# Onboarding de autônomos e organizações

O `authentication_api` já permite criar organizações, vincular usuários e gerenciar convites. A escolha entre autônomo e organização após a confirmação de e-mail ainda precisa ser implementada.

## Fluxo atual

1. O usuário cadastra sua conta e recebe um e-mail de verificação.
2. O frontend confirma o token por meio de `POST /authentication_api/api/v1/auth/verify-email`. A API verifica o e-mail e responde com HTTP 200. O frontend direciona o usuário para `/login?verified=1`.
3. Após o login, o frontend consulta as organizações do usuário para acessar os casos no modo JWT. Sem vínculo com uma organização ativa, o acesso aos casos retorna `CLINICAL_ORGANIZATION_REQUIRED`.

[Rotas de autenticação](../src/adapters/http/routes/auth.routes.ts) · [Confirmação na API](../src/adapters/http/controllers/auth.controller.ts#L162) · [Redirecionamento no frontend](../../vetorthoplan/vetorthoplan_frontend/apps/web/src/features/auth/hooks/use-verify-email.ts#L34) · [Contexto dos casos](../../vetorthoplan/vetorthoplan_frontend/apps/web/src/lib/server/cases-bff-route.ts#L46)

## Modelo PostgreSQL existente

| Tabela | Campos principais | Função |
| --- | --- | --- |
| `users` | `id`, `name`, `email`, `email_verified` | Cada pessoa tem seu próprio login. O e-mail é único. |
| `organizations` | `id`, `name`, `slug`, `description`, `logo_url`, `is_active`, `created_at`, `updated_at` | Guarda os dados da organização. O `slug` é único. |
| `organization_members` | `id`, `user_id`, `organization_id`, `role`, `joined_at` | Relaciona usuários e organizações. O par `(user_id, organization_id)` é único. |
| `org_invitations` | `id`, `organization_id`, `email`, `role`, `invited_by`, `token_hash`, `expires_at`, `accepted_at`, `created_at` | Guarda o convite, o papel a conceder, o hash do token e o estado do aceite. |

Um usuário pode pertencer a várias organizações, e cada organização pode ter vários usuários. Os papéis no vínculo são `OWNER`, `ADMIN`, `MEMBER` e `VIEWER`. O proprietário é representado pelo vínculo com papel `OWNER`.

[Schema Prisma](../prisma/schema.prisma) · [Migration de organizações e convites](../prisma/migrations/20260902080000_add_enterprise_and_mfa/migration.sql#L87)

### Como adicionar pessoas hoje

- `POST /authentication_api/api/v1/organizations` cria a organização e registra o criador como `OWNER` na mesma transação.
- `POST /authentication_api/api/v1/organizations/:orgId/invitations` permite que `OWNER` ou `ADMIN` gere um convite. A API devolve o token para que a aplicação faça o envio por e-mail.
- `POST /authentication_api/api/v1/organizations/invitations/accept` cria o vínculo após validar o convite e conferir se o e-mail do usuário autenticado corresponde ao do convite.

[Rotas de organizações](../src/adapters/http/routes/organization.routes.ts) · [Criação da organização e do proprietário](../src/infrastructure/database/repositories/prisma-organization.repository.ts#L26) · [Aceite do convite](../src/application/use-cases/organization/accept-invitation.use-case.ts#L45)

## Proposta para completar o onboarding

- Após confirmar o e-mail e autenticar o usuário, abrir a escolha entre **Autônomo** e **Organização** se o onboarding estiver pendente.
- Reusar `organizations` para as duas modalidades, com um campo `type` que aceite `INDIVIDUAL` ou `ORGANIZATION`. Assim, o autônomo também tem o contexto de organização exigido pelo fluxo de casos.
- Criar a conta escolhida com o usuário como `OWNER` e persistir a conclusão do onboarding. A persistência explícita distingue quem escolheu trabalhar como autônomo de quem ainda precisa escolher.
- Permitir novos convites apenas para contas do tipo `ORGANIZATION`, com essa regra validada na API.

O tipo de conta e a conclusão do onboarding são propostas de implementação. A análise cobre o código e as migrations locais. A aplicação das migrations em produção não foi verificada.
