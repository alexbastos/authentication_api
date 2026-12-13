# Plano de implementação de e-mails por cliente e onboarding

O `authentication_api` deve enviar a confirmação com a identidade visual e o endereço do software em que o cadastro começou. Após confirmar o e-mail, o usuário deve continuar no mesmo software. No VetOrthoPlan, o primeiro acesso consulta a situação do onboarding e oferece o aceite de convite ou a escolha entre **Autônomo** e **Clínica**.

## Ponto de partida

O controller aceita `applicationId` e seleciona a URL em `AUTH_APP_URLS`, mas o serviço SES monta o link usando a `APP_URL` global. O remetente e o template também são globais. O endpoint de confirmação recebe apenas o token, confirma o e-mail da identidade compartilhada e responde com HTTP 200. No VetOrthoPlan, a página de verificação encaminha o usuário para `/login?verified=1`.

[Controller de autenticação](../src/adapters/http/controllers/auth.controller.ts) · [Envio da confirmação](../src/application/use-cases/auth/send-verification-email.use-case.ts) · [Serviço SES](../src/infrastructure/email/aws-ses-email.service.ts) · [Análise de organizações](ONBOARDING_ORGANIZACOES.md)

## 1. Configurar os clientes de e-mail

- Definir uma configuração por `applicationId` com URL base do frontend, nome do produto, remetente e template de verificação. Começar com um template compartilhado que aceite nome e identidade visual do produto, com logo opcional. Usar remetentes autorizados no SES.
- Resolver a configuração no servidor e repassar o contexto ao caso de uso e ao serviço de e-mail. O cliente informa somente o identificador. Validar no startup as URLs e os campos obrigatórios. Preservar o HTTP 400 para identificadores desconhecidos.
- Preservar `APP_URL` e `EMAIL_FROM_ADDRESS` como padrão para clientes legados que omitem o identificador. Durante a migração, manter os mapeamentos existentes de `AUTH_APP_URLS` válidos e fazer a configuração por cliente prevalecer quando definida.
- Atualizar o Terraform e a configuração de cada ambiente. Configurar o BFF do VetOrthoPlan para enviar `vetorthoplan` em cadastro e reenvio. Aplicar o mesmo contexto à recuperação de senha, que já aceita `applicationId`.

## 2. Confirmar o e-mail no frontend correto

1. O cadastro no VetOrthoPlan envia `applicationId: "vetorthoplan"`. O serviço gera o token e monta o link usando a URL cadastrada para esse identificador, com destino à rota `/verify-email` do próprio frontend.
2. Guardar `application_id` opcional em `verification_tokens` para associar novos tokens ao software que iniciou o fluxo. Os frontends migrados enviam o identificador ao confirmar. Para tokens com origem registrada, a API valida a correspondência entre o token e o identificador recebido. Tokens legados sem origem continuam válidos até expirar.
3. Manter a confirmação como atualização da identidade compartilhada, com a resposta de sucesso existente. O frontend usa suas próprias rotas para abrir o login e, depois da autenticação, resolver o destino do usuário. A associação ao cliente preserva o contexto do fluxo. O acesso à aplicação continua sujeito às regras de autorização próprias.
4. Tratar reenvio no contexto do cliente para evitar que um novo token invalide inadvertidamente a confirmação de outro software enquanto o e-mail estiver pendente. Depois da primeira confirmação válida, tratar o e-mail como verificado em toda a identidade compartilhada. Consumir o token e atualizar a verificação de forma atômica.

## 3. Implementar o onboarding no VetOrthoPlan

O onboarding é uma extensão proposta. As rotas e os campos desta seção estavam ausentes do OpenAPI verificado em 11/12/2026. Antes de implementar, confirmar nos ambientes de destino a aplicação das migrações de organizações e convites. O frontend mantém o fluxo visual até a publicação do contrato.

### Modelo e migração

| Campo ou registro | Regra |
| --- | --- |
| `organizations.type` | Obrigatório, `INDIVIDUAL` ou `ORGANIZATION`. Preencher organizações existentes com `ORGANIZATION`, salvo indicação contrária. O endpoint de onboarding exige escolha explícita no corpo. |
| `organizations.plan` | `STARTER`, `PRO` ou `ENTERPRISE`, com padrão `STARTER`. Aplicar esse padrão na migração, salvo indicação contrária. O onboarding cria em `STARTER`. Alterações via cobrança ficam fora desta entrega. |
| `users.onboarding_completed_at` | Timestamp anulável. A conclusão pertence ao usuário. No piloto, preencher para quem já tem vínculo com qualquer organização ativa e deixar pendente quem não tem. |
| Perfil do usuário | Usar `users.name` e `profile.locale` existentes. Adicionar `occupation` e `referral_source` ao perfil do autônomo. |
| Organização e vínculo | Usar `organizations.name` e adicionar `organizations.team_size` e `organization_members.job_title`. Cargo profissional é um campo separado do papel `OWNER`. |
| Aceites | Criar um histórico, por exemplo `user_consents`, para Termos, Política de Privacidade e preferência de marketing. |

Uma conta `INDIVIDUAL` fornece o contexto de organização exigido pelo fluxo clínico e é apresentada como conta de autônomo. Ela tem um único membro, o `OWNER`. Garantir no banco no máximo uma conta `INDIVIDUAL` por proprietário. Uma opção é registrar o proprietário na organização e aplicar um índice único parcial sobre seu ID para organizações desse tipo. Garantir que o proprietário indicado corresponda ao vínculo `OWNER` e que a restrição de unicidade cubra todos os caminhos de criação.

### Consulta de situação e jornada do frontend

Acrescentar a `GET /users/me` o campo `onboarding`, com `status` igual a `pending` ou `completed` e `completedAt` igual a `null` ou a um timestamp. Para usuários pendentes, incluir `pendingInvitations` com a quantidade de convites válidos para o e-mail da conta.

A cada sessão autenticada, o frontend consulta `GET /users/me`. Se houver convite válido para um usuário pendente, oferece o aceite antes da criação de uma conta. Nos demais casos pendentes, encaminha a `/onboarding`. Aplicar a regra também ao login social com e-mail verificado, como Google, independentemente da rota de confirmação de e-mail.

Acrescentar `type` e `plan` a cada item de `GET /organizations`. O frontend usa essa lista para reconhecer a modalidade e escolher a organização ativa para os casos.

### Concluir o onboarding

Publicar `POST /authentication_api/api/v1/onboarding` para sessões autenticadas com e-mail verificado. Definir no OpenAPI uma união discriminada por `accountType`.

| Conta | Corpo |
| --- | --- |
| Ambas | `accountType` obrigatório, `locale` opcional, `acceptedTerms` obrigatório com valor literal `true` e `marketingOptIn` booleano obrigatório. |
| `INDIVIDUAL` | `name` obrigatório de 2 a 100 caracteres, `occupation` opcional e `referralSource` opcional de até 200 caracteres. O nome atualiza `users.name`. O nome da organização e seu slug são gerados no servidor. |
| `ORGANIZATION` | `organizationName` obrigatório de 2 a 100 caracteres, `memberJobTitle` e `teamSize` opcionais. |

Enums usados pelo frontend:

- `occupation` aceita `orthopedic-surgeon`, `general-surgeon`, `general-practitioner`, `resident`, `student`, `educator` ou `other`.
- `memberJobTitle` aceita `owner`, `clinical-director`, `veterinarian`, `manager` ou `other`.
- `teamSize` aceita `solo`, `small`, `medium` ou `large`, correspondentes a 1, 2–5, 6–15 e mais de 15 pessoas.

Campos opcionais ausentes ficam nulos. Rejeitar strings vazias e validar o corpo antes de gravar. O onboarding usa o endpoint dedicado. A rota `POST /organizations` atende à criação de organizações fora desse fluxo.

Em uma única transação, bloquear a linha do usuário, verificar que a conclusão está nula, criar a organização em `STARTER` e o vínculo `OWNER`, salvar perfil e aceites e preencher `onboarding_completed_at`. Gerar o slug no servidor e resolver colisões usando a restrição de unicidade e nova tentativa segura, sem expor a colisão ao usuário. Se qualquer etapa falhar, reverter a transação inteira.

A resposta `201` inclui `organization` com `id`, `name`, `type` e `plan`, e `onboarding` com `status: "completed"` e `completedAt`. Usar o envelope de erro existente.

| Situação | Resposta |
| --- | --- |
| Corpo inválido ou `acceptedTerms` diferente de `true` | `400`, sem gravações |
| Onboarding já concluído, inclusive em operação concorrente ou reenvio | `409 ONBOARDING_ALREADY_COMPLETED`, sem segunda organização |
| E-mail não verificado | `403` com o código existente para essa condição |
| Sem sessão | `401` |

### Aceites, restrições e convites

- Registrar o aceite dos Termos e da Política de Privacidade e a escolha de marketing. Cada registro guarda tipo, versão definida pelo servidor, data, IP e user agent. Registrar eventual revogação de marketing como novo evento e preservar o histórico.
- Recusar criação de convite em `POST /organizations/{orgId}/invitations` e aceite em `POST /organizations/invitations/accept` para `INDIVIDUAL`, incluindo convites antigos. Recusar ingresso por qualquer outro caminho, alteração do papel do `OWNER` e sua remoção. Usar `409 INDIVIDUAL_ACCOUNT_RESTRICTED`.
- Para `ORGANIZATION`, manter a gestão de convites pelos papéis autorizados. O convidado se cadastra pelo link, confirma o e-mail quando necessário, entra e aceita o convite sem passar pela escolha de modalidade. Criar o vínculo e preencher `onboarding_completed_at`, se ainda nulo, na mesma transação. Serializar o aceite e o onboarding direto pela mesma linha de usuário para que um aceite já concluído impeça a criação posterior pelo onboarding.

### Decisões de produto

- Definir se `PRO` e `ENTERPRISE` ficam restritos a determinadas modalidades. O MVP cria ambas em `STARTER`.
- Antes do lançamento, decidir como cumprir a promessa de cadastrar uma clínica depois. A opção recomendada no anexo é converter a conta `INDIVIDUAL` em `ORGANIZATION` no mesmo registro, preservando os casos, em uma única direção. A alternativa é criar outra organização e manter os casos na conta de autônomo. A implementação fica fora da primeira entrega. Registrar como a decisão afeta a regra de unicidade por proprietário.

## Ordem de entrega e verificação

1. Confirmar migrações de organizações e convites, preparar configuração de e-mail por cliente e publicar mudanças compatíveis da API. Testar dois clientes com domínios, remetentes e marcas próprios, identificador desconhecido com `400` e destino padrão para clientes legados.
2. Atualizar os frontends para informar o identificador nos fluxos de confirmação e reenvio. Ativar a vinculação obrigatória para novos tokens quando cada frontend estiver pronto. Validar domínio correto, consumo único, rejeição de identificador divergente, expiração, reenvio e links legados.
3. Implantar a migração e a API de onboarding em homologação. Publicar o OpenAPI com `POST /onboarding`, `onboarding` em `GET /users/me` e `type` e `plan` em `GET /organizations`.
4. Informar ao frontend o ambiente, a versão do contrato e a disponibilidade das rotas. Regenerar o cliente, integrar a tela e habilitar o fluxo após homologação e verificação da continuidade dos acessos existentes. Alinhar previamente com o frontend qualquer divergência de contrato.

| Cenário | Critério de aceite |
| --- | --- |
| Autônomo e clínica | Cada modalidade cria organização do tipo correto em `STARTER`, vínculo `OWNER`, dados de perfil, aceites e conclusão. Para clínica, persistir nome, cargo e tamanho informados. Para autônomo, gerar nome e slug da organização e resolver colisões. |
| Concorrência e validação | Chamadas repetidas ou paralelas criam uma única organização e as seguintes recebem `409`. Corpo inválido não grava dados. Testar `401` sem sessão, `403` sem e-mail verificado e a rejeição no banco de uma segunda `INDIVIDUAL` para o proprietário. |
| Convites | Recusar criação e aceite de convite para conta individual e impedir alteração ou remoção do proprietário. Convite válido de clínica aparece na consulta e, após o aceite, conclui o onboarding junto com o vínculo. |
| Sessão e acesso clínico | Usuário do Google sem conclusão recebe `pending` e conclui pela mesma rota. Ambas as modalidades aparecem com tipo e plano em `GET /organizations`. A troca de token permite acessar casos em uma organização `INDIVIDUAL`. |
| Aceites e migração | Verificar versão, data, IP e user agent e preservar o histórico após revogação de marketing. Conferir conclusão dos usuários vinculados a organizações ativas, estado pendente dos demais e continuidade dos acessos existentes. |
