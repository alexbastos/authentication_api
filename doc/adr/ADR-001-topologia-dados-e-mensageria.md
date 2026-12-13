# ADR-001: Topologia de dados e mensageria (identidade × cobrança)

- **Status:** Aceito
- **Data:** 2026-12-12
- **Decisores:** a definir (engenharia, responsável de infraestrutura, responsável financeiro/produto)

## Contexto

A plataforma atende vários softwares (`application_id`) e o checkout (Asaas) será um serviço próprio, a `billing-api`, descrito no [plano geral](../PLANO_GERAL_ONBOARDING_E_CHECKOUT.md) e na etapa E0 do [roadmap](../implementacao/ROADMAP_ONBOARDING_CHECKOUT.md). O ambiente é AWS (ECS Fargate, RDS Postgres, ElastiCache Redis, ALB + WAF, SQS, EventBridge, SES). Três perguntas precisam de resposta antes do primeiro `apply`:

1. Onde ficam os dados de identidade e os de cobrança?
2. Como receber os webhooks do Asaas sem perder pagamento confirmado?
3. Como as APIs dos produtos ficam sabendo que uma assinatura mudou?

Restrições: o webhook do provedor tem prazo curto de resposta e reenvia em caso de falha; o registro financeiro não pode se perder; credenciais de identidade (hashes, chaves JWT) não devem ser alcançáveis pelo código de cobrança, e vice-versa.

## Decisão

1. **Um RDS Postgres por serviço** (auth e cobrança), cada um com KMS, segredo e security group próprios. O banco de auth aceita só a `auth-api`; o de cobrança aceita só `billing-api` e `billing-worker`. Implementação: [`modules/rds-postgres`](../../infra-terraform-proposta/modules/rds-postgres/main.tf), instanciado para a identidade em `stack/main.tf` e para a cobrança em [`stack/billing.tf`](../../infra-terraform-proposta/stack/billing.tf). O isolamento é verificado por `stack/tests/stack.tftest.hcl` e, em homologação, pelo portão E0.
2. **Webhook do Asaas grava o evento e enfileira no SQS, com DLQ.** A `billing-api` valida o token, persiste o evento, responde rápido e publica na fila; o `billing-worker` processa. Após `max_receive_count = 5` falhas, a mensagem vai para a DLQ (retenção de 14 dias, reprocessamento manual) e o alarme de DLQ dispara. Implementação: [`modules/billing-messaging`](../../infra-terraform-proposta/modules/billing-messaging/main.tf).
3. **Eventos `subscription.*` publicados no EventBridge** (barramento `commerce`, com arquivo de 30 dias para replay). As APIs dos produtos assinam o barramento para invalidar cache de acesso comercial. Elas continuam podendo consultar a `billing-api` diretamente, que segue como fonte de verdade.

A cobrança fica desligada até a E4 (`enable_billing = false`).

## Opções consideradas

### Banco

| Opção | Complexidade | Custo | Escalabilidade | Familiaridade |
| --- | --- | --- | --- | --- |
| **A. RDS separado por serviço** (escolhida) | Média: duas instâncias, dois segredos, duas migrações | Maior: instância mínima por banco (mitigável em homologação com `t4g.micro`) | Alta: dimensiona, faz backup e restaura cada domínio de forma independente | Alta: mesma tecnologia, só repetida |
| B. Mesmo cluster, schemas separados | Baixa a média: um cluster, papéis por schema | Menor | Média: carga e janela de manutenção compartilhadas; restaurar um domínio sem o outro é difícil | Alta |
| C. Mesmo banco e mesmo schema | Baixa | Menor | Baixa: acoplamento total de migrações e de carga | Alta |

### Webhook

| Opção | Complexidade | Custo | Escalabilidade | Familiaridade |
| --- | --- | --- | --- | --- |
| **A. SQS + DLQ + worker** (escolhida) | Média: fila, worker, alarmes e rotina de reprocesso | Baixo: SQS cobra por requisição | Alta: o worker escala pela fila e absorve rajadas e reenvios | Média: exige idempotência e tratamento de eventos fora de ordem |
| B. Processamento síncrono no handler | Baixa | Nenhum extra | Baixa: um timeout ou falha do banco devolve erro ao Asaas e depende do reenvio dele | Alta |

### Eventos de assinatura

| Opção | Complexidade | Custo | Escalabilidade | Familiaridade |
| --- | --- | --- | --- | --- |
| **A. EventBridge** (escolhida) | Média: barramento, regras e contrato de eventos | Baixo | Alta: novos produtos assinam sem alterar a cobrança; arquivo permite replay | Média |
| B. Chamadas diretas da cobrança a cada produto | Baixa no início | Baixo | Baixa: a cobrança passa a conhecer cada produto e a tratar a indisponibilidade deles | Alta |

## Trade-offs

- Mais custo fixo e operacional (duas instâncias, duas migrações, dois conjuntos de backup) em troca de isolamento de dados financeiros e de blast radius menor.
- Processamento assíncrono: o pagamento só reflete no acesso depois do worker. Por isso é preciso monitorar atraso e DLQ, e o worker deve ser idempotente (deduplicação por id de evento do provedor).
- EventBridge entrega pelo menos uma vez e sem garantia de ordem: consumidores devem tolerar duplicatas e eventos fora de ordem, e tratar o evento como dica de invalidação, não como fonte de verdade.

## Consequências

- Não há junção SQL entre identidade e cobrança. As referências usam `organization_id`/`product_id` como identificadores opacos, e a consistência é por contrato de API e eventos.
- Os alarmes do módulo [`alarms`](../../infra-terraform-proposta/modules/alarms/main.tf) cobrem a DLQ (`ApproximateNumberOfMessagesVisible > 0`) e a idade da fila (`ApproximateAgeOfOldestMessage > 300 s`).
- A retenção de backup do banco de cobrança é configurável separadamente (`billing_db.backup_days`: 35 dias em produção).
- Mover para o formulário próprio de cartão (decisão do spike Asaas) não altera esta topologia, mas muda o escopo de PCI DSS.

## Pendências

| Pendência | Quem decide |
| --- | --- |
| Lista oficial de IPs do Asaas em `payment_webhook_allowed_cidrs` (sem ela, o webhook depende só do token) | Infraestrutura, com a documentação do Asaas |
| Rotina e responsável pelo reprocessamento da DLQ | Engenharia de cobrança e operação |
| Backup entre regiões e DR (hoje só snapshots na região) | Decisores do ADR-002 |
| Contrato dos eventos `subscription.*` (esquema, versionamento) | Engenharia de cobrança e API clínica; contrato inicial em `billing_api/docs/events.md` (E4), a validar com a API clínica na E5 |

## Ações

- [x] Módulos e stack codificam a decisão (`rds-postgres`, `billing-messaging`, `stack/billing.tf`).
- [ ] Rodar o portão E0 na homologação (isolamento entre bancos, evidência no roadmap).
- [x] Definir o contrato de eventos na E4: `billing_api/docs/events.md`.
