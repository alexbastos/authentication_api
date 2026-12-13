# Plano geral de onboarding e checkout para softwares clientes

O projeto `authentication_api` será a base de identidade e onboarding compartilhados. O checkout será oferecido a partir da mesma plataforma por um serviço de cobrança com deploy, banco e credenciais próprios. O VetOrthoPlan será o primeiro software integrado. Um segundo software em homologação demonstrará que marca, jornadas, catálogo e acessos podem ser configurados sem duplicar o backend. Para o piloto, o plano assume uma única empresa recebedora e uma conta Asaas por ambiente.

## Avaliação dos quatro planos

| Documento | Contribuição para a entrega | Decisão de integração |
| --- | --- | --- |
| [E-mail multicliente e onboarding](PLANO_EMAIL_MULTICLIENTE_E_ONBOARDING.md) | Marca por aplicação, confirmação e recuperação no frontend de origem, contrato de onboarding, perfil e aceites. | Usar o contrato de onboarding como base. A conclusão permanece global por usuário. A entrada em cada produto tem estado próprio. |
| [Implantação do checkout](PLANO_IMPLANTACAO_CHECKOUT.md) | Catálogo, cupons, cartão, Pix, recorrência, conciliação, piloto e reversão. | Cobrança e acesso comercial por organização e produto. A API do produto aplica o acesso às suas rotas. |
| [Painel administrativo de clientes](PLANO_PAINEL_ADMIN_CLIENTES.md) | Cadastro OAuth, configuração de e-mails, validação de destinos e auditoria. | Usar configuração operacional versionada para iniciar o piloto. Migrar para configuração publicada em banco e painel interno, com compatibilidade para os clientes legados. |
| [Onboarding de organizações](ONBOARDING_ORGANIZACOES.md) | Diagnóstico de organizações, vínculos, convites e contexto clínico. | Reutilizar o modelo existente. Verificar as migrações em cada ambiente e usar o contrato detalhado do plano de e-mail e onboarding como referência das mudanças. |

## Identificadores e responsabilidades

| Identificador | Responsabilidade |
| --- | --- |
| `application_id` | Identifica o software que iniciou a jornada. Resolve frontend, marca, remetente, templates e habilitação das funcionalidades por ambiente. Pode existir para integração direta. |
| `client_id` | Identifica o cliente OAuth. Cadastro OAuth e destinos de e-mail têm campos próprios. Vincular os clientes OAuth autorizados ao cadastro da aplicação quando aplicável. |
| `organization_id` | Identifica a conta com membros e papéis, inclusive a conta de um autônomo. A associação do usuário à organização é administrada pela API de autenticação. |
| `product_id` | Identifica a oferta comercial. Aplicações autorizadas podem servir ao mesmo produto. Catálogo, cupons, assinatura e acesso comercial são vinculados ao produto. |

A configuração de cada software inclui os produtos permitidos. A API resolve esse vínculo pelo contexto autenticado da integração e valida a organização e as permissões a cada operação. O identificador vindo do navegador pode orientar a seleção, sujeito a essa validação. Para integrações diretas, definir uma credencial ou contexto verificável da BFF. A aplicação e o produto precisam ser identificáveis também nas chamadas internas, sem depender de um cabeçalho livre.

- **Identidade e onboarding.** A API de autenticação mantém usuários, sessão, organizações, vínculos, convites, aceites e registro dos softwares. Os frontends mantêm a interface de cada jornada.
- **Entrada em um produto.** Associar uma organização já existente ao produto de forma explícita e autorizada quando a jornada do software exigir. Reutilizar o vínculo do usuário, sujeito à autorização do produto. Definir o formato do cadastro dessa associação no desenho do contrato, incluindo quem pode criá-la e consultar seus estados. Para usuários sem organização elegível naquele software, oferecer convite, seleção de organização elegível ou criação autorizada, de acordo com a jornada configurada. A rota de criação de organizações atende aos casos posteriores à conclusão global do onboarding.
- **Cobrança.** O serviço publica ofertas, inicia o checkout, processa pagamentos e mantém assinatura e acesso comercial por `(organization_id, product_id)`. Um produto pode ter várias ofertas, inclusive mensal e anual, com preço contratado preservado.
- **Acesso ao produto.** A API de cada software combina organização ativa, papel e acesso comercial. O campo `organizations.plan` exigido pelo onboarding começa em `STARTER`; decisões comerciais por produto usam a informação da cobrança. Se o frontend precisar exibir o plano pago, consulta a assinatura do produto. Qualquer evolução de `organizations.plan` após pagamento requer um contrato que preserve o significado do campo quando a organização contrata vários produtos.

## Jornada integrada

1. A BFF identifica a aplicação no cadastro, reenvio e recuperação de senha. A configuração de e-mail resolve marca e destino em fonte controlada pelo servidor. A confirmação atualiza a identidade compartilhada, preserva o contexto de origem dos novos tokens e mantém compatibilidade com links legados durante a transição.
2. Depois do login, inclusive com Google, o frontend consulta `GET /users/me`. Para um usuário pendente, oferece primeiro o aceite de um convite aplicável ao software. O aceite conclui o onboarding na mesma transação que grava o vínculo. A consulta de convites deve permitir que o frontend obtenha o contexto necessário para encaminhar o usuário, preservando o contrato de `pendingInvitations`.
3. Quando aplicável, `POST /onboarding` cria `INDIVIDUAL` ou `ORGANIZATION` em `STARTER`, cria o vínculo `OWNER` e registra perfil, aceites e conclusão em uma transação. Uma repetição recebe `409 ONBOARDING_ALREADY_COMPLETED`. A conta individual tem um único proprietário e membro, com unicidade por proprietário garantida no banco. A API recusa convites, mudanças de papel e remoção do proprietário por qualquer caminho aplicável.
4. O software seleciona uma organização elegível e obtém o contexto para suas APIs. `GET /organizations` devolve `type` e `plan`. Para um usuário já concluído que chega a outro software, a aplicação resolve a entrada no produto e seus aceites específicos, se exigidos, sem reabrir a conclusão global. O histórico de consentimento guarda versão definida pelo servidor, data, IP e user agent, com revogação de marketing em novo registro. Quando um documento for específico de uma aplicação ou produto, guardar também esse escopo.
5. O usuário com permissão de cobrança escolhe uma oferta. A BFF consulta planos, valida cupom, inicia o checkout e acompanha a assinatura. O servidor calcula o preço e reserva o cupom. O cartão hospedado é a primeira opção a validar no sandbox. O Pix mostra QR Code, código e validade quando o fluxo próprio for usado.
6. O serviço de cobrança confirma pagamento por informação do provedor, registra o período pago e provisiona a recorrência. A API do produto consulta a situação comercial com credencial restrita ao produto. Se o provedor confirmar o pagamento e a recorrência falhar, preservar o período pago e retomar o provisionamento sem cobrar novamente. Inadimplência, carência, cancelamento e estorno seguem a política do produto.

## Sequência de entregas

| Fase | Responsável sugerido | Entrega e condição de saída |
| --- | --- | --- |
| 0. Contratos e validação | Autenticação, cobrança, produto e infraestrutura | Inventariar clientes, OpenAPIs e migrações aplicadas. Definir relação aplicação, produto e organização, elegibilidade da base existente e permissões. Em paralelo, testar no sandbox do Asaas cartão hospedado, Pix, cupom inicial, renovação, eventos e timeout. Fechar o contrato da BFF após o teste. |
| 1. Cadastro técnico e e-mails | Autenticação e infraestrutura | Configurar duas aplicações em homologação, validar URLs e remetentes e incluir o contexto em cadastro, reenvio e recuperação. Preservar clientes, URLs e tokens legados. Verificar marca e destino em cada jornada. |
| 2. Organizações e onboarding | Autenticação, QA e frontend | Publicar migrações aditivas, restrições de conta individual, aceites, transações de onboarding e convite e OpenAPI. Preencher conclusão de usuários vinculados a organizações ativas e validar separadamente o acesso aos produtos já utilizado. Integrar a tela do VetOrthoPlan e testar troca de token no fluxo clínico. |
| 3. Cobrança e acesso comercial | Backend de cobrança, BFF e API clínica | Entregar catálogo, cupons, checkout, assinatura e consulta de acesso por produto. Provisionar webhook com registro persistente antes de responder, deduplicação, conciliação, reprocessamento e tratamento de eventos fora de ordem. Implantar consulta comercial clínica em modo de observação. |
| 4. Painel e segundo software | Autenticação, operação e QA | Reutilizar listagem e cadastro OAuth. Entregar configuração de e-mail e vínculos com aplicações e produtos, histórico e controle de concorrência. Exigir `ADMIN` global, MFA, proteção contra CSRF e sessão via BFF. Migrar configuração com precedência do banco e fallback temporário para o ambiente. Validar um segundo software com marca, catálogo e acesso próprios. Rotação de segredo e desativação seguem após definir seus efeitos sobre tokens e sessões. |
| 5. Piloto e expansão | Produto, operação, infraestrutura e QA | Ativar onboarding, compras e bloqueio comercial por controles independentes. Validar compra real controlada, conciliação e acesso. Expandir após o aceite do piloto e acompanhar a primeira renovação real. |

O painel pode começar em paralelo com o onboarding e seguir seu próprio deploy. A implementação da cobrança pode começar após a definição do vínculo entre aplicação, produto e organização. O piloto integrado depende dos contratos de identidade, onboarding e cobrança, da política comercial aprovada e da validação operacional.

## Critérios de aceite integrados

- **Isolamento.** Duas aplicações recebem e-mails distintos. Uma identidade pode acessar ambas conforme os vínculos autorizados. Permissões, elegibilidade, rastreamento de convites por software e acesso comercial são verificados no contexto correto. Um produto não recebe acesso por assinatura de outro, mesmo para a mesma organização.
- **Onboarding.** Autônomo, clínica, Google e aceite de convite funcionam de ponta a ponta. Validar payloads, erros, slug em colisão, concorrência, rollback, unicidade no banco, convites individuais e histórico de consentimentos. Usuários existentes mantêm acesso conforme a política de migração.
- **Checkout.** Cartão mensal, anual com desconto inicial, cartão recusado, Pix pago e Pix expirado. Testar reenvio após timeout, webhook inválido, eventos repetidos ou fora de ordem, renovação, inadimplência, estorno e recuperação após pagamento já confirmado. Confirmar que preços e cupons pertencem ao produto.
- **Operação.** Monitorar webhook atrasado, conciliação pendente, pagamento confirmado sem acesso, falha de provisionamento e entregas de e-mail. Ensaiar pausa de vendas com processamento de pagamentos em andamento ativo. Demonstrar restauração da configuração anterior de e-mail e retorno do bloqueio ao modo de observação.
- **Contratos.** Publicar OpenAPIs de identidade e cobrança, ambiente, versões e exemplos de integração. O segundo software deve completar a jornada pela mesma API, com configuração própria e sem alteração de código para marca, catálogo ou destinos. Auditar configurações e excluir segredos do histórico.

## Decisões antes da produção

| Decisão | Marco |
| --- | --- |
| Cartão hospedado ou formulário próprio, incluindo suporte a cupom e recorrência | Antes de publicar o contrato de checkout. Se o formulário próprio for escolhido, validar o enquadramento PCI DSS e o tratamento do tráfego e dos logs antes do piloto. |
| Migração de elegibilidade e acesso comercial para a base antiga, carência e comportamento em indisponibilidade | Antes de ativar o bloqueio. Preservar o último período pago confirmado até seu vencimento e definir o comportamento quando não houver informação confiável. |
| Conversão de autônomo em clínica e elegibilidade de `PRO` e `ENTERPRISE` | Registrar a decisão de conversão antes do lançamento da jornada. Implantar regras de planos pagos quando as ofertas estiverem definidas. |
| Recebedores distintos | Antes de oferecer cobrança a empresas com contas Asaas próprias. Rever credenciais, identificação de webhooks, clientes, pagamentos e conciliação por conta recebedora. |
| Responsáveis operacionais | Antes do piloto. Designar quem publica configurações, concilia pagamentos, atende cancelamentos e estornos e decide pela pausa ou retomada das vendas. |
