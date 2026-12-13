# Guia de preparação de novos microserviços — CaptaGov

## Objetivo

Este guia define o padrão para criar serviços que compartilham a autenticação existente (`authentication_api`) e são consumidos pelo frontend (`captagov_frontend`). O usuário deve perceber uma única aplicação, embora as funcionalidades sejam implementadas por APIs independentes.

## Arquitetura recomendada

```text
Navegador → captagov_frontend/BFF → API Gateway → microserviços privados
                         ↘ authentication_api (emissor/validador de identidade)
```

O frontend deve chamar o BFF do próprio domínio. O BFF encaminha as requisições para os serviços, acrescenta o token de acesso no lado servidor e normaliza erros. Evite expor diretamente cada microserviço ao navegador.

## Contrato de autenticação

Todo serviço deve validar localmente o JWT recebido no cabeçalho `Authorization: Bearer <token>`:

- validar assinatura, algoritmo permitido, `iss`, `aud`, `exp`, `nbf` (quando presente) e `jti`;
- obter chaves por JWKS/discovery e manter cache com rotação de chaves;
- rejeitar tokens expirados, com emissor ou audiência incorretos;
- usar `sub` como identificador estável do usuário; nunca confiar em nome ou e-mail para autorização;
- autorizar por escopos (`service:resource:read`, `service:resource:write`) e, quando aplicável, por `tenant_id`;
- não aceitar o token de refresh como token de API e não registrar tokens em logs.

O contrato mínimo esperado do token é: `iss`, `aud`, `sub`, `exp`, `iat`, `jti`, `scope` (ou `scopes`) e `tenant_id` quando houver multi-tenancy. Padronize os nomes antes de integrar um novo serviço.

### Fluxo recomendado

1. O usuário autentica no `authentication_api`.
2. O frontend mantém a sessão em cookie `HttpOnly`, `Secure`, `SameSite` adequado; o access token não fica em `localStorage`.
3. O BFF renova a sessão quando necessário e envia o access token ao microserviço.
4. O microserviço valida o token e aplica autorização própria.
5. Respostas e erros retornam pelo BFF no contrato público do frontend.

## Padrão de API

- Versione rotas (`/api/v1/...`) e mantenha compatibilidade durante uma janela definida.
- Publique `openapi.yaml` no repositório do serviço; gere cliente TypeScript para o frontend.
- Use paginação, filtros e ordenação explícitos; defina limites de tamanho e timeout.
- Retorne erros com formato único: `code`, `message`, `details`, `trace_id`.
- Use `201` para criação, `202` para processamento assíncrono, `204` para sucesso sem corpo e `409` para conflito.
- Suporte `Idempotency-Key` em operações de escrita que possam ser repetidas.
- Propague `traceparent`/`x-request-id` e devolva `trace_id` na resposta.

Exemplo de resposta de erro:

```json
{"code":"RESOURCE_NOT_FOUND","message":"Recurso não encontrado","details":{},"trace_id":"01HX..."}
```

## Limites de responsabilidade e dados

Cada microserviço deve ter domínio e banco/schema próprios. Não acesse tabelas internas de outro serviço. Compartilhe apenas contratos (OpenAPI/eventos) e identificadores (`user_id`, `tenant_id`). Para consistência entre serviços, prefira eventos, outbox transacional e consumidores idempotentes; evite transações distribuídas.

## Segurança operacional

- TLS em todo tráfego; serviços sem exposição pública, quando possível.
- Segredos no gerenciador da nuvem/secret manager, nunca no Git ou em imagens.
- Validação de entrada, limites de payload, CORS restrito ao domínio do frontend e proteção contra SSRF.
- Banco com menor privilégio; migrations versionadas e reversíveis.
- Dependências atualizadas, análise SAST/dependências e imagens sem usuário root.
- Logs estruturados sem PII ou credenciais; retenção e mascaramento definidos.

## Observabilidade e confiabilidade

Implemente desde o primeiro commit:

- `GET /health/live` (processo ativo) e `GET /health/ready` (dependências prontas);
- métricas de latência, taxa de erro, throughput e chamadas externas;
- logs JSON com `service`, `environment`, `trace_id`, `user_id`/`tenant_id` pseudonimizados;
- tracing distribuído via OpenTelemetry;
- timeout, retry com backoff e jitter apenas para falhas transitórias, circuit breaker e rate limit;
- alarmes para 5xx, latência, fila, banco e expiração de certificados.

## Preparação do microserviço Python

Estruture o projeto separando `api` (rotas), `application` (casos de uso), `domain` (regras), `infrastructure` (banco/integrações) e `config`. Centralize a dependência de autenticação em middleware/dependency reutilizável. Use `pyproject.toml`, lockfile, lint/format (Ruff), type checking (mypy/pyright), testes pytest e migrações (Alembic quando aplicável). Configure por variáveis de ambiente validadas na inicialização.

## Integração com `captagov_frontend`

O frontend deve consumir somente o cliente gerado a partir do OpenAPI ou uma camada de serviço tipada. Centralize base URL, credenciais de sessão, tratamento de `401/403`, retries e mensagens amigáveis no BFF. Mantenha feature flags para ativar a funcionalidade gradualmente e não acople componentes à URL interna do microserviço.

## Deploy e infraestrutura (`captagov_terraform`)

Para cada novo serviço, crie módulo/variáveis de infraestrutura, security groups mínimos, secrets referenciados por ARN, health checks, autoscaling e logs. O pipeline deve executar validação, testes, build da imagem, scan, `terraform plan` e aprovação antes do apply. Use tags com versão imutável, rollback documentado e migração de banco separada do start da aplicação.

## Testes e Definition of Done

Antes da integração, o serviço deve possuir testes unitários, contrato OpenAPI validado, testes de integração com um servidor JWKS de teste, casos de token inválido/expirado/audiência incorreta, autorização por escopo e tenant, idempotência e health checks. No ambiente de homologação, execute contrato consumidor-produtor com o BFF/frontend, carga básica e teste de rollback.

Checklist de aceite:

- [ ] domínio, proprietário e dependências documentados;
- [ ] OpenAPI versionado e cliente do frontend gerado;
- [ ] JWT/JWKS, audiência, escopos e tenant validados;
- [ ] banco/schema isolado e migrations automatizadas;
- [ ] `/health/live`, `/health/ready`, métricas, logs e trace ID;
- [ ] timeout, retry, rate limit e idempotência definidos;
- [ ] CI/CD, scan, IaC e rollback prontos;
- [ ] documentação de operação, LGPD e suporte publicada.

## Evolução sugerida

Comece com o BFF e o contrato de autenticação padronizados. Em seguida, integre um serviço-piloto atrás de uma rota `/api/v1`, valide observabilidade e contrato no ambiente de homologação, e só então extraia novas funcionalidades. Revise mensalmente escopos, custos, dependências e indicadores de confiabilidade.

## Referências

- RFC 7519 — JSON Web Token: https://www.rfc-editor.org/rfc/rfc7519
- OpenID Connect Discovery: https://openid.net/specs/openid-connect-discovery-1_0.html
- OpenAPI Specification: https://spec.openapis.org/oas/latest.html
- OWASP API Security Top 10: https://owasp.org/API-Security/
- OpenTelemetry: https://opentelemetry.io/docs/
