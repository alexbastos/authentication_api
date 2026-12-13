# Plano de implantação do checkout com Asaas

## Escopo e arquitetura

O produto clínico será o primeiro consumidor do serviço de cobrança. O MVP inclui planos mensal e anual, cupom para o primeiro período, cartão, Pix, acompanhamento da assinatura e liberação do acesso comercial por organização e produto. Cancelamento, troca de plano e troca de cartão podem começar como operações assistidas, com procedimento definido antes do piloto.

A API de autenticação fornece identidade, organização e permissões. O serviço de cobrança terá deploy, banco, credenciais e monitoramento próprios. A BFF do produto mantém a experiência de checkout. A API clínica aplica o acesso comercial, além das permissões clínicas. Como premissa do MVP, uma única empresa recebe os pagamentos em uma conta Asaas por ambiente. Antes de admitir outros recebedores, revisar a separação de credenciais, webhooks e conciliação por conta.

## Etapas de implantação

| Etapa | Responsável sugerido | Entrega e condição para avançar |
|---|---|---|
| 1. Validar o Asaas no sandbox | Backend de cobrança e produto | Testar cartão com checkout hospedado, Pix, primeira cobrança com cupom e renovação pelo preço integral. Confirmar quais eventos chegam, como correlacionar pagamento e assinatura e como recuperar uma criação com resposta perdida. Escolher o fluxo de cartão antes de fechar o contrato com a BFF. |
| 2. Preparar o serviço | Backend de cobrança e infraestrutura | Provisionar homologação, banco, migrações aditivas, credenciais e ambientes Asaas separados, endpoint de webhook e processamento persistente. Publicar catálogo por produto e integrar autenticação e autorização. |
| 3. Implementar cobrança e conciliação | Backend de cobrança | Entregar validação de cupom, início idempotente do checkout, consulta da assinatura, renovação, inadimplência e tratamento de estorno. Adicionar reprocessamento e conciliação pelo painel operacional ou por procedimento interno. |
| 4. Integrar o produto clínico | BFF, frontend e API clínica | Buscar catálogo e assinatura pela BFF, exibir retorno do cartão e acompanhamento do Pix. Implantar a consulta de acesso comercial inicialmente em modo de observação e comparar decisões antes de aplicar bloqueios. |
| 5. Homologar ponta a ponta | QA, produto e operação | Executar os cenários abaixo, simular falha parcial e indisponibilidade e ensaiar a pausa de novas vendas. Definir carência, tratamento da base existente e atendimento de cancelamentos e estornos. |
| 6. Ativar em produção | Infraestrutura, operação e produto | Subir serviço e migrações, configurar webhook e validar conectividade. Habilitar compras e bloqueio comercial em controles distintos, por organização. Fazer uma compra real controlada, conferir conciliação e liberar um grupo piloto. Ampliar após os critérios de saída do piloto. |

## Contrato e regras de processamento

- Manter catálogo e cupons por produto. Preços iniciais do produto clínico são R$ 69,90 por mês e R$ 699,90 por ano, sujeitos à confirmação comercial. Calcular valores em centavos no servidor e guardar o preço contratado.
- Disponibilizar as rotas de planos, validação de cupom, início do checkout e consulta da assinatura previstas no plano original. Para cartão hospedado, o início do checkout retorna uma URL e a consulta informa o resultado confirmado. Para Pix próprio, retorna também QR Code, código copia e cola e validade. Formalizar essas respostas antes de integrar a BFF.
- Validar assinatura, emissor e audiência do token via JWKS. Conferir organização, produto autorizado e permissão para gerir cobrança. A consulta comercial da API clínica usa credencial de serviço com acesso restrito ao produto.
- Registrar a tentativa antes de chamar o Asaas, com chave de idempotência e referência de correlação. Controlar concorrência por organização e produto e reservar o uso do cupom de forma transacional. Liberar a reserva quando a tentativa expirar ou falhar definitivamente. Se houver timeout com resultado desconhecido, conciliar antes de repetir uma operação que pode gerar cobrança.
- Autenticar o webhook e persistir o evento antes de responder com sucesso. Deduplicar por identificador do evento e aplicar transições usando o pagamento e o período correspondentes. Reprocessar falhas e reconciliar com o Asaas quando houver atraso ou divergência.
- Registrar separadamente pagamento confirmado, recorrência provisionada e período de acesso. Se a recorrência falhar após o primeiro pagamento, preservar o período pago e retomar o provisionamento. Tratar estorno e chargeback conforme a política comercial aprovada.
- Aplicar limites de tentativas por organização e IP. Se o cartão precisar passar pela BFF, validar o enquadramento PCI DSS antes da produção e verificar que número do cartão e código de segurança ficam fora de logs, rastreamento, banco e respostas. Restringir quem pode consultar dados pessoais e definir retenção dos eventos.

## Critérios de homologação

- Cartão mensal aprovado gera uma cobrança de R$ 69,90 e uma recorrência no ciclo seguinte. O anual com cupom de 10% cobra R$ 629,91 no primeiro período e agenda R$ 699,90 na renovação. Cartão recusado mantém o acesso comercial sem ativação.
- Pix exibe QR Code e validade. A confirmação libera o período pago, e a expiração sem pagamento encerra a tentativa sem criar recorrência. A BFF atualiza o estado após o retorno ao produto.
- Pedidos simultâneos, resposta perdida e reenvio após timeout produzem uma única cobrança. Testar falha após a primeira cobrança e recuperação da recorrência sem nova cobrança.
- Webhook inválido é recusado. Evento duplicado não estende o período duas vezes. Evento antigo de atraso não reverte uma renovação já conciliada como paga. Testar inadimplência, recuperação e estorno.
- A assinatura de uma organização ou produto não libera acesso em outro. Usuário sem permissão não consegue contratar. Cupom expirado, esgotado ou de outro produto é rejeitado.
- Durante uma indisponibilidade simulada, login e área de cobrança continuam acessíveis conforme suas dependências. A API clínica preserva o último período pago conhecido até seu vencimento. A política para acesso sem informação confiável, incluindo o tratamento da base existente, precisa de aprovação antes de ativar o bloqueio.
- No checkout próprio, verificar que os dados de cartão não aparecem em logs, rastreamento, banco ou respostas.

## Operação, piloto e reversão

Antes do piloto, definir responsáveis pelos alertas de falha de webhook, atraso de processamento, reconciliação pendente, pagamento confirmado sem acesso e falha de provisionamento. Acompanhar esses indicadores por ambiente e produto. Registrar o procedimento para localizar uma tentativa por referência, verificar sua situação no Asaas e reprocessar o estado local.

Ampliar o piloto após uma compra de produção conciliada de ponta a ponta, sem cobrança duplicada ou divergência pendente entre pagamento e acesso. Confirmar renovação e recuperação de falhas em homologação antes da expansão e acompanhar o primeiro ciclo real em produção.

Se houver incidente, pausar novas contratações e, conforme o impacto, retornar o bloqueio clínico ao modo de observação. Manter webhook, conciliação e histórico ativos para pagamentos em andamento. Controles de exposição e reversão do deploy não interrompem cobranças já agendadas no Asaas. Se for necessário suspendê-las, identificar as assinaturas afetadas e executar o procedimento aprovado de cancelamento ou suspensão no provedor. Retomar novas vendas após reconciliar as tentativas pendentes.

## Referências

- [Asaas Checkout](https://docs.asaas.com/docs/checkout-asaas)
- [Checkout com assinatura recorrente](https://docs.asaas.com/docs/checkout-com-assinatura-recorrente)
- [Introdução às assinaturas no Asaas](https://docs.asaas.com/docs/assinaturas)
- [PCI Security Standards Council sobre terceirização do processamento](https://www.pcisecuritystandards.org/faqs/1439/)
