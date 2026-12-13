# ADR-002: Requisitos não funcionais (latência, RPO e RTO)

- **Status:** Proposto. Os números aguardam aprovação dos decisores.
- **Data:** 2026-12-12
- **Decisores:** a definir (engenharia, produto, responsável de infraestrutura)

## Contexto

A [E0](../implementacao/ROADMAP_ONBOARDING_CHECKOUT.md) precisa de metas mensuráveis para dimensionar ECS, RDS e Redis, configurar alarmes e decidir o nível de resiliência (Multi-AZ, backups, DR). Sem metas aprovadas, alarmes e capacidade são arbitrários. Os valores abaixo são propostas iniciais, a validar com teste de carga na homologação.

## Decisão (proposta)

| Requisito | Meta proposta | Observação |
| --- | --- | --- |
| Login (`POST` de autenticação) | p95 < 300 ms | Inclui hash de senha e acesso ao banco |
| `GET /users/me` | p95 < 150 ms | Rota quente, chamada a cada abertura de sessão |
| Início de checkout | p95 < 1,5 s | **Inclui a chamada ao Asaas**, fora do nosso controle |
| RPO (perda máxima de dados) | 5 min | Banco de auth e de cobrança |
| RTO (tempo para restabelecer) | 1 h | Falha de instância/AZ; ver limite abaixo |

Medida no ALB/aplicação, no percentil 95, em janela de 5 minutos, em tráfego normal (excluídos picos de teste de carga declarados).

## Como medir

| Meta | Fonte | Como |
| --- | --- | --- |
| Login e `/users/me` | Métricas da aplicação (latência por rota, em formato EMF no CloudWatch) | O `TargetResponseTime` do ALB não tem dimensão de rota: só é separado por target group, ou seja, por serviço. Por rota é preciso emitir a métrica na aplicação (tarefa de E1/E2) ou usar um teste sintético |
| Teto por serviço | `TargetResponseTime` p95 do ALB, alarme `*-latency-p95` do módulo [`alarms`](../../infra-terraform-proposta/modules/alarms/main.tf) | Hoje o limite padrão é 1 s por serviço (`latency_p95_seconds`). Ajustar por serviço depois da aprovação; não substitui as metas por rota |
| Início de checkout | Métrica da `billing-api` separando o tempo da chamada ao Asaas do tempo interno | Permite saber se a violação é nossa ou do provedor |
| RPO | Restauração PITR do RDS (`backup_retention_days`, 14 dias em prod para auth e 35 para cobrança) | O PITR restaura até cerca de 5 minutos atrás, compatível com a meta, mas sem folga. Verificar com um exercício de restauração e registrar a evidência |
| RTO | Exercício cronometrado | Multi-AZ (produção) cobre falha de instância/AZ em minutos. Restauração a partir de snapshot/PITR deve caber em 1 h para o volume esperado, a confirmar medindo |
| Falhas e filas | Alarmes `5xx`, `unhealthy`, RDS (CPU, espaço), DLQ e idade da fila | Já definidos no módulo `alarms`, com notificação por SNS |

## Opções consideradas

| Opção | Complexidade | Custo | Escalabilidade | Familiaridade |
| --- | --- | --- | --- | --- |
| **A. Metas de p95 + PITR/Multi-AZ na região** (proposta) | Baixa: usa o que a stack já provisiona | Moderado (Multi-AZ em produção) | Atende o piloto; revisar com dados reais | Alta |
| B. Metas mais rígidas (p99, RPO próximo de zero com réplica entre regiões) | Alta | Alto | Alta | Baixa |
| C. Sem metas formais, só alarmes genéricos | Mínima | Mínimo | Indefinida | Alta, mas sem critério de aceite |

## Trade-offs

- p95 esconde a cauda: usuários no p99 podem ter experiência pior. Reavaliar com dados do piloto.
- A meta de checkout depende de um terceiro. Se o Asaas ficar lento, a meta é violada sem falha nossa. A decisão é medir separadamente e, se necessário, mudar a meta para "nosso tempo + timeout acordado".
- RPO 5 min via PITR só vale dentro da região. Perda de região inteira não está coberta (ver Pendências).

## Consequências

- Alarmes e testes de carga passam a ter critério de aceite objetivo.
- As métricas por rota viram requisito da aplicação (EMF ou equivalente), a registrar nas tarefas de E1/E2.
- O dimensionamento (`auth_min_count`, classe do RDS) é revisto após o teste de carga contra estas metas.

## Pendências

| Pendência | Quem decide |
| --- | --- |
| Aprovar ou ajustar os cinco números | Decisores acima |
| Janela de medição e critério de violação dos alarmes (hoje 3 períodos de 5 min) | Engenharia e operação |
| DR entre regiões: o RPO/RTO acima o exige? Se sim, replicar snapshots/réplica entre regiões e rever custo | Decisores do negócio e infraestrutura |
| Meta do checkout: incluir ou excluir o tempo do Asaas | Produto e engenharia de cobrança |
| Teste de carga e exercício de restauração em homologação, com evidência no roadmap | Engenharia e QA |

## Ações

- [ ] Aprovar as metas (alterar o status para Aceito, ou registrar os valores revistos).
- [ ] Emitir latência por rota na aplicação e ajustar `latency_p95_seconds`.
- [ ] Exercício de restauração PITR cronometrado em homologação.
