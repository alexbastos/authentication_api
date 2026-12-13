# Runbook do piloto (E7)

Plano: [Etapa 7](../../docs/superpowers/plans/2026-12-13-etapa-7-piloto.md). Spec: [Plano de implantação do checkout](../PLANO_IMPLANTACAO_CHECKOUT.md) (seção "Operação, piloto e reversão"). Roadmap: [E7](ROADMAP_ONBOARDING_CHECKOUT.md#e7-piloto).

Procedimentos de pagamento ficam no runbook do billing: `billing_api/docs/runbook.md` (seções "Localizar uma tentativa de pagamento", "Conciliação (a cada 15 minutos)", "Troca de plano e cancelamento (assistidos)", "Reprocessar a DLQ", "Pausar vendas", "Alarmes sugeridos"). Aqui só se referencia por título.

## 1. Responsáveis

Preencher antes do piloto (decisão pendente do plano geral).

| Atribuição | Responsável | Substituto |
| --- | --- | --- |
| Publicar configuração (variáveis dos três serviços) | | |
| Conciliar pagamentos | | |
| Atender cancelamentos e estornos | | |
| Decidir pausa e retomada das vendas | | |

## 2. Matriz de controles

Os três controles são independentes. **Toda variável só muda com reinício/redeploy do serviço.** Lista de ids: separada por vírgula, até 200 ids, cada um `^[A-Za-z0-9_-]{1,64}$`, comparação exata (maiúsculas importam), mesmo `org_id` do token nos três serviços. Configuração inválida impede o boot. Lista vazia com `pilot` significa ninguém.

| Serviço | Variável | Valores (default) | Efeito | Reverter |
| --- | --- | --- | --- | --- |
| authentication_api | `ONBOARDING_ENABLED` | `true` (default) \| `false` | `false`: `POST /authentication_api/api/v1/onboarding` responde `503 ONBOARDING_PAUSED` e `onboarding.available=false` em `GET /authentication_api/api/v1/users/me` (enquanto o onboarding estiver pendente). Sem grupo piloto: a organização ainda não existe no onboarding | `ONBOARDING_ENABLED=true` + redeploy |
| billing_api | `CHECKOUT_ENABLED` | `true` (default) \| `false` | `false`: `POST /billing_api/api/v1/checkouts` responde `503 SALES_PAUSED` para todos e vence o grupo piloto | `true` + redeploy |
| billing_api | `SALES_SCOPE` | `all` (default) \| `pilot` | `pilot`: organizações fora de `SALES_PILOT_ORGANIZATION_IDS` recebem `403 SALES_NOT_AVAILABLE` em `POST /checkouts`, antes de qualquer escrita ou chamada ao Asaas. Com o default `all`, **todas** as organizações podem comprar | Remover a organização da lista (ou esvaziá-la) + redeploy. **Nunca** voltar a `all`: amplia as vendas a todos. Parada de emergência: `CHECKOUT_ENABLED=false` |
| billing_api | `SALES_PILOT_ORGANIZATION_IDS` | lista de ids | Organizações liberadas quando `SALES_SCOPE=pilot` | editar lista + redeploy (lista vazia com `pilot`: ninguém compra) |
| orthovetia_backend | `COMMERCIAL_ACCESS_MODE` | `off` (default) \| `observe` \| `enforce` | `off`: não consulta; `observe`: consulta e registra `would_block`, nunca bloqueia; `enforce`: bloqueia (`403 COMMERCIAL_ACCESS_REQUIRED`; organização ausente no token: `503 COMMERCIAL_ACCESS_UNAVAILABLE`) | `observe` + reinício |
| orthovetia_backend | `COMMERCIAL_ENFORCE_SCOPE` | `all` (default) \| `pilot` | `pilot` com `enforce`: só as organizações da lista são bloqueadas; as demais ficam em `observe` | `COMMERCIAL_ACCESS_MODE=observe` + reinício. **Nunca** definir `COMMERCIAL_ENFORCE_SCOPE=all` com `enforce` ativo: o bloqueio passa a valer para todas as organizações |
| orthovetia_backend | `COMMERCIAL_PILOT_ORGANIZATION_IDS` | lista de ids | Organizações bloqueadas quando `enforce` + `pilot` | editar lista + reinício |

Consulta de disponibilidade para o front: `GET /billing_api/api/v1/sales/availability` responde `{available, reason}` com `reason` em `paused`, `not_in_pilot` ou `null`.

Detalhes: `billing_api/docs/runbook.md` ("Pausar vendas" e "Grupo piloto"); `orthovetia_backend/docs/ACESSO_COMERCIAL.md` ("Modos" e "Grupo piloto").

## 3. Pré-requisitos

- [ ] Deploy dos três serviços no ambiente alvo. O Terraform de homologação está escrito e **nunca foi aplicado** (E0 pausada): sem ele, nenhum passo abaixo pode ser executado.
- [ ] Webhook do Asaas configurado e autenticado (ver "Alarmes sugeridos" no runbook do billing para o sintoma de token errado).
- [ ] Cliente de serviço do `orthovetia_backend` cadastrado na auth e variáveis `BILLING_*`/`AUTH_TOKEN_URL` definidas (`orthovetia_backend/docs/ACESSO_COMERCIAL.md`, "Cadastro do cliente de serviço na auth").
- [ ] Alarmes da spec com responsável e destino de notificação: falha de webhook, atraso de processamento, reconciliação pendente, pagamento confirmado sem acesso, falha de provisionamento (base: "Alarmes sugeridos" do runbook do billing).
- [ ] Decisão sobre a base existente, carência e comportamento sem informação confiável aprovada **antes de `enforce`**.
- [ ] **Passo 0 (fechar as vendas):** o primeiro deploy do billing_api sai com `SALES_SCOPE=pilot` e `SALES_PILOT_ORGANIZATION_IDS` vazia (ninguém compra, `403 SALES_NOT_AVAILABLE`) ou com `CHECKOUT_ENABLED=false`. O default do serviço é `CHECKOUT_ENABLED=true` e `SALES_SCOPE=all`, ou seja, vendas abertas a todos desde o primeiro deploy. O passo 3 apenas acrescenta o id da organização piloto.
- [ ] Organização piloto escolhida e seu `org_id` conferido no token (exato, maiúsculas incluídas).

## 4. Sequência de ativação

Só avançar ao passo seguinte com o anterior registrado na seção 9.

| # | Passo | Configuração | Conferir |
| --- | --- | --- | --- |
| 1 | Onboarding ligado | `ONBOARDING_ENABLED=true` | `GET /users/me` traz `onboarding.available=true`; onboarding de teste conclui |
| 2 | Observação para todos | `COMMERCIAL_ACCESS_MODE=observe`, `COMMERCIAL_ENFORCE_SCOPE=all` | Log `commercial_access_decision` e métrica `vetorthoplan.commercial_access.decisions`: taxa de `would_block=true` e de `outcome=UNKNOWN` baixas e explicáveis. Como ainda não existe compra piloto, comparar as decisões com o estado real da base existente (assinaturas reais); taxas de `would_block` e `UNKNOWN` precisam ser explicáveis antes de seguir |
| 3 | Vendas só para o piloto | Já em `SALES_SCOPE=pilot` desde o passo 0; acrescentar `SALES_PILOT_ORGANIZATION_IDS=<org piloto>` (`CHECKOUT_ENABLED=true`) | Organização piloto: `GET /billing_api/api/v1/sales/availability` com `available=true`. Outra organização: `available=false`, `reason=not_in_pilot`, e `POST /checkouts` responde `403 SALES_NOT_AVAILABLE` |
| 4 | Compra real controlada | (sem mudança) | Ver 4.1 |
| 5 | Bloqueio só no piloto | `COMMERCIAL_ACCESS_MODE=enforce`, `COMMERCIAL_ENFORCE_SCOPE=pilot`, `COMMERCIAL_PILOT_ORGANIZATION_IDS=<org piloto>`. `COMMERCIAL_ENFORCE_SCOPE=pilot` e a lista vão no mesmo deploy de `enforce` (ou antes); nunca `enforce` sozinho | Piloto sem assinatura paga: `403 COMMERCIAL_ACCESS_REQUIRED`; piloto com assinatura: acesso liberado; organização fora da lista: nunca bloqueada |

### 4.1 Compra real controlada

- [ ] Compra feita pela organização piloto, com o plano e o meio de pagamento escolhidos.
- [ ] Localizar a tentativa e confirmar status e correlação com o Asaas: "Localizar uma tentativa de pagamento" (billing).
- [ ] Rodar/aguardar a conciliação e confirmar que não há pendência: "Conciliação (a cada 15 minutos)" (billing).
- [ ] Sem cobrança duplicada; pagamento e acesso concordam (assinatura com período de acesso; API clínica libera a organização).
- [ ] DLQ vazia; se não estiver, "Reprocessar a DLQ" (billing).

## 5. Ensaio de pausa de vendas

- [ ] Definir `CHECKOUT_ENABLED=false` no billing_api e fazer redeploy.
- [ ] `POST /billing_api/api/v1/checkouts` responde `503 SALES_PAUSED` (inclusive para a organização piloto); `GET /billing_api/api/v1/sales/availability` responde `reason=paused`.
- [ ] Webhook, consulta de assinatura, worker e conciliação continuam ativos: quem já pagou segue sendo processado.
- [ ] Retomar (`CHECKOUT_ENABLED=true`, redeploy) somente depois de reconciliar as tentativas pendentes. Checkouts já criados valem até expirar.

## 6. Ensaio de retorno do bloqueio ao modo observação

- [ ] Com `enforce` ativo no piloto, definir `COMMERCIAL_ACCESS_MODE=observe` e reiniciar a API clínica.
- [ ] Organização piloto sem assinatura deixa de receber `403 COMMERCIAL_ACCESS_REQUIRED`; decisões continuam registradas com `would_block`.
- [ ] Voltar a `enforce` somente após a causa ser entendida.

## 7. Primeira renovação real acompanhada

Executar depois do deploy, no ciclo seguinte da compra de 4.1.

- [ ] Antes da data: assinatura ativa e recorrência viva no Asaas; alarmes ativos.
- [ ] Na data: cobrança de renovação pelo preço integral (sem cupom de primeira cobrança) e confirmação por webhook.
- [ ] Período de acesso estendido uma única vez (evento duplicado não estende duas vezes).
- [ ] Conciliação sem pendência; sem divergência entre pagamento e acesso; sem acesso bloqueado indevidamente na API clínica.
- [ ] Em falha de pagamento: acompanhar inadimplência e recuperação (spec) e registrar o resultado.

## 8. Expansão e incidente

**Critérios para ampliar o piloto** (spec): uma compra de produção conciliada de ponta a ponta, sem cobrança duplicada nem divergência pendente entre pagamento e acesso; renovação e recuperação de falhas confirmadas em homologação; primeiro ciclo real acompanhado. Ampliar = incluir ids nas listas (ou `all`), com redeploy/reinício, registrando na seção 9.

**Incidente:**

1. Pausar novas contratações (`CHECKOUT_ENABLED=false`) e, conforme o impacto, retornar o bloqueio a `observe` (`COMMERCIAL_ACCESS_MODE=observe`). Se o problema for o cadastro, `ONBOARDING_ENABLED=false`.
2. Manter webhook, conciliação e histórico ativos para pagamentos em andamento.
3. Localizar e reprocessar: "Localizar uma tentativa de pagamento" e "Reprocessar a DLQ" (billing).
4. **As flags não suspendem cobranças já agendadas no Asaas.** Se for preciso suspendê-las, identificar as assinaturas afetadas e executar o cancelamento ou suspensão no provedor, conforme o procedimento aprovado ("Troca de plano e cancelamento (assistidos)", billing).
5. Retomar vendas após reconciliar as tentativas pendentes.

## 9. Registro de evidência

| Data | Passo | Responsável | Evidência (link, log, print) |
| --- | --- | --- | --- |
| | | | |
