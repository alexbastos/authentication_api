# Plano de implantação do painel administrativo de clientes

Um painel interno do `authentication_api` permitiria cadastrar softwares, revisar seus callbacks OAuth e configurar os e-mails de cadastro em um só lugar. O painel seria usado pela equipe que opera o serviço de autenticação. O onboarding de autônomos e organizações continua no VetOrthoPlan.

## O que pode ser reaproveitado

A API já tem `GET` e `POST /authentication_api/api/v1/client-apps` para listar e registrar clientes OAuth. Ambas as rotas exigem o papel global `ADMIN`. O cadastro gera o `client_id` e, para clientes confidenciais, exibe o segredo uma única vez. A listagem omite o segredo. As configurações de destino de e-mail ainda usam `AUTH_APP_URLS` e `APP_URL`.

[Rotas existentes](../src/adapters/http/routes/client-app.routes.ts) · [Cadastro de cliente OAuth](../src/application/use-cases/client-app/register-client-app.use-case.ts) · [Plano de e-mails por cliente](PLANO_EMAIL_MULTICLIENTE_E_ONBOARDING.md)

## Escopo do painel

| Tela | Operações |
| --- | --- |
| **Clientes** | Listar aplicações por nome, identificador e status. Abrir cadastro e detalhes. |
| **Credenciais OAuth** | Cadastrar clientes, editar callbacks e parâmetros suportados e consultar o status. Mostrar o segredo uma vez quando gerado para um cliente confidencial. |
| **E-mails de autenticação** | Configurar `applicationId`, URL do frontend, nome do produto, remetente e template. Pré-visualizar a mensagem e seu destino antes de salvar. |
| **Histórico** | Consultar quem alterou a configuração, quando e quais campos mudaram. |

## Arquitetura proposta

- Implantar um frontend interno pequeno, separado do VetOrthoPlan e com release próprio. Usar um BFF para manter os tokens da sessão no servidor. O navegador recebe um cookie de sessão seguro. O backend valida o papel global `ADMIN` em toda operação administrativa. Exigir MFA para acesso ao painel e proteger mutações contra CSRF.
- Manter `client_apps` como cadastro OAuth. Criar uma tabela de configurações por `application_id` estável e único, com vínculo opcional a `client_apps.id`. Isso permite configurar mensagens de um software que usa a API diretamente e ainda não tem cadastro OAuth. Um software com os dois cadastros aparece com ambos os vínculos na mesma tela.
- Usar campos distintos para callbacks OAuth e URL base de e-mails. Validar callbacks segundo o contrato OAuth e validar destinos de e-mail na API. Em produção, exigir HTTPS, verificar a identidade do remetente no SES e limitar a escolha a templates disponibilizados pelo serviço.
- Registrar alterações administrativas com operador, alvo, data e campos alterados. Excluir segredos e tokens desse registro. Usar controle de versão do registro para impedir que duas edições simultâneas sobrescrevam mudanças silenciosamente.

## Fases de implantação

| Fase | Entrega | Critério de aceite |
| --- | --- | --- |
| **1. Painel em homologação** | Publicar o frontend interno com login administrativo e telas de listagem e cadastro. Reutilizar as duas rotas existentes. | Um administrador cadastra e consulta um cliente. Um usuário comum recebe acesso negado na interface e na API. O segredo aparece somente na criação. |
| **2. Gerenciamento e configurações de e-mail** | Adicionar endpoints de detalhe e atualização, armazenamento por aplicação, prévia e auditoria. Conectar cadastro, reenvio e recuperação ao armazenamento novo, com fallback temporário para as configurações de ambiente. | Dois clientes recebem mensagens com o remetente, marca e URL corretos. URLs inválidas são rejeitadas e alterações concorrentes são detectadas. |
| **3. Produção** | Provisionar domínio, HTTPS e sessão administrativa. Migrar os clientes existentes de forma idempotente, preservando `client_id`, callbacks, hashes de segredos e configurações efetivas. Validar o percurso completo com um cliente piloto antes dos demais. | Os clientes existentes continuam autenticando. O piloto conclui cadastro, confirmação e login no frontend correto. A equipe consegue consultar o histórico e recuperar a configuração anterior. |
| **4. Operações de credenciais** | Adicionar rotação de segredo e desativação de clientes depois de definir o efeito sobre novos logins, tokens e sessões já emitidos. Exigir confirmação explícita e registrar cada operação. | Um cliente consegue trocar a credencial durante uma janela de transição e a desativação tem o efeito documentado. |

Enquanto coexistirem banco e configuração de ambiente, a configuração publicada no banco tem prioridade por aplicação. Preservar as variáveis durante a transição e prever um modo de restaurar temporariamente a resolução pelo ambiente se a mudança afetar a entrega. As alterações já salvas no banco permanecem disponíveis para diagnóstico e reativação. Ao fim da migração, usar o painel como fonte de configuração por cliente.

[Planejamento do onboarding e dos e-mails](PLANO_EMAIL_MULTICLIENTE_E_ONBOARDING.md)
