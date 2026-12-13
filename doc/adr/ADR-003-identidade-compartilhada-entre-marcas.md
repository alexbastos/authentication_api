# ADR-003: Identidade compartilhada entre marcas (softwares)

- **Status:** Proposto. O texto jurídico (LGPD) está em rascunho e precisa de validação.
- **Data:** 2026-12-12
- **Decisores:** a definir (produto, engenharia, jurídico/encarregado de dados)

## Contexto

Vários softwares (`application_id`, cada um com marca própria) usam a mesma API de identidade. O [plano geral](../PLANO_GERAL_ONBOARDING_E_CHECKOUT.md) prevê que o usuário concluído em um software acesse outro "sem reabrir a conclusão global", com aceites específicos por aplicação quando necessário, e que o histórico de consentimento guarde versão, data, IP, user agent e escopo. Falta decidir: uma identidade por pessoa ou uma por marca? Como tratar o consentimento? O que acontece quando alguém tenta se cadastrar em um software com um e-mail que já existe em outro?

## Decisão (proposta)

1. **Uma identidade por e-mail**, compartilhada entre os softwares. Credenciais, verificação de e-mail e MFA pertencem à identidade; o acesso a cada produto é decidido por vínculos (organização, papel, entrada no produto).
2. **Consentimento por aplicação.** Cada aceite é registrado com `scope` (global, ou o `application_id`/`product_id` ao qual o documento se aplica), versão do documento definida pelo servidor, data, IP e user agent. Entrar em um novo software exige o aceite dos documentos daquele escopo, sem repetir os globais já aceitos. Revogação de marketing é um novo registro, nunca edição do anterior.
3. **E-mail já existente em outra marca: resposta que não enumera.** Cadastro, reenvio e recuperação de senha devolvem **a mesma resposta genérica** (mensagem e código HTTP idênticos, tempo de resposta equivalente) exista ou não conta, e em qual aplicação. A informação real só chega ao dono do e-mail, na caixa de entrada: se a conta existe, o e-mail enviado, com a marca do software de origem, diz que já há uma conta e oferece login ou recuperação de senha; não cria uma segunda conta nem altera a existente. A API não revela em quais aplicações a conta já existe. Isso mitiga enumeração de contas (OWASP A07, falhas de identificação e autenticação). O login mantém mensagem única para credencial inválida e deve ter limites de taxa por IP e por e-mail.

## Opções consideradas

| Opção | Complexidade | Custo | Escalabilidade | Familiaridade |
| --- | --- | --- | --- | --- |
| **A. Identidade única + consentimento por escopo** (proposta) | Média: modelo de aceites por escopo e entrada em produto | Médio | Alta: um novo software é só configuração | Média |
| B. Uma conta por marca (e-mail repetido entre softwares) | Baixa no início | Médio: duplicação de usuários, MFA e suporte | Baixa: sem acesso entre marcas, difícil unificar depois | Alta |
| C. Identidade única, com consentimento global único | Baixa | Baixo | Média | Alta, mas não atende documentos específicos de aplicação nem a finalidade por marca |

Comportamento do "e-mail já cadastrado":

| Opção | Complexidade | Custo | Escalabilidade | Familiaridade |
| --- | --- | --- | --- | --- |
| **A. Resposta genérica + e-mail explicativo** (proposta) | Média: fluxo assíncrono de e-mail, latência uniforme | Baixo (e-mails extras) | Alta | Média |
| B. Erro explícito "e-mail já cadastrado" | Baixa | Nenhum | Alta | Alta, porém permite enumerar contas e saber em quais marcas há cadastro |
| C. Revelar em quais aplicações a conta existe | Baixa | Nenhum | Alta | Alta, e a exposição de dados é a maior |

## Trade-offs

- A resposta genérica piora a experiência de quem errou o e-mail (só descobre pela caixa de entrada). Mitigação: texto claro na tela ("se o e-mail for válido, enviamos instruções").
- Identidade única amplia o impacto de uma credencial comprometida: o MFA e os limites de taxa ganham importância.
- Consentimento por escopo aumenta a complexidade do modelo e das telas, mas evita aceite genérico demais para finalidades diferentes.
- Aviso na entrada em novo software: o usuário deve saber que usa uma conta já existente, sem que isso vaze para terceiros (exibido só depois da autenticação).

## Consequências

- Os endpoints de cadastro, reenvio e recuperação precisam de resposta e tempo uniformes (E1/E2); testes de contrato verificam que existente e inexistente são indistinguíveis.
- O modelo de aceites ganha `scope`; consultas de conformidade filtram por aplicação.
- O e-mail para "conta já existente" é um template por marca, com a marca do software que iniciou a jornada.
- Exclusão e portabilidade de dados passam a considerar dados compartilhados entre softwares: o jurídico precisa definir controlador e operador por software.

## Rascunho do aviso LGPD (a validar)

> **Rascunho. Sem validade jurídica até a revisão do jurídico/encarregado de dados.**
>
> "Sua conta é única e pode ser usada em outros softwares da [Empresa], mesmo com marcas diferentes. Seu e-mail e sua senha são compartilhados entre eles para que você entre sem repetir o cadastro. Os dados de uso de cada software ficam separados, e você aceita os termos de cada um separadamente. Você pode revogar o consentimento de comunicações de marketing a qualquer momento. Para exercer seus direitos de titular, contate [canal do encarregado]."

Pontos que o jurídico deve confirmar: base legal de cada tratamento, identificação do controlador (única empresa ou uma por software), prazos de retenção e redação do aviso.

## Pendências

| Pendência | Quem decide |
| --- | --- |
| Validar texto, bases legais e controlador de dados | Jurídico / encarregado de dados |
| Aprovar identidade única entre marcas (impacto contratual com clientes) | Produto e jurídico |
| Política de conversão de e-mail existente que chega a um software novo (entrada no produto) | Produto, no desenho da E3 |
| Limites de taxa por e-mail e por IP nas rotas de cadastro e recuperação | Engenharia (a WAF já limita as rotas de autenticação) |
| Encerramento de conta: apaga a identidade ou só a entrada em uma marca | Produto e jurídico |

## Ações

- [ ] Jurídico revisa o rascunho e as bases legais.
- [ ] Implementar resposta genérica e tempo uniforme em cadastro, reenvio e recuperação, com teste de contrato (E1/E2).
- [ ] Adicionar `scope` ao registro de aceites (E2).
- [ ] Aprovar a decisão (status para Aceito) depois da revisão.
