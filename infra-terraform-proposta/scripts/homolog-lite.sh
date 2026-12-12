#!/usr/bin/env bash
# Ciclo de vida da homologação econômica (homolog-lite): up → smoke → down.
# Recurso pago parado por mais de 24 h é falha de processo: sempre termine com `down`.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STACK_DIR="${SCRIPT_DIR}/../stack"
ENVS_DIR="${SCRIPT_DIR}/../envs"
VAR_FILE="${ENVS_DIR}/homolog-lite.tfvars"
BACKEND_FILE="${ENVS_DIR}/homolog-lite.backend.hcl"
PLAN_FILE="lite.tfplan"

export AWS_PROFILE="${AWS_PROFILE:-plataforma}"
EXPECTED_ACCOUNT="395212577266"
CLUSTER="plataforma-homolog"
ENV_TAG="homolog"
ASSUME_YES=0

usage() {
  cat <<USAGE
Uso: $(basename "$0") <up|migrate|smoke|down|status> [--yes]

  up       terraform plan + confirmação + apply (perfil homolog-lite); recusa tfvars com valores de exemplo
  migrate  roda as tasks de migração da auth-api e da billing-api e espera terminar
  smoke    health da auth e da billing, JWKS e webhook com token inválido (espera 401)
  down     terraform destroy (com confirmação) e lista recursos que sobraram
  status   recursos com a tag Environment=${ENV_TAG} e custo do mês até agora

  --yes    não pergunta antes de apply/destroy (só para uso consciente)

Perfil AWS: \$AWS_PROFILE (padrão: plataforma). O script recusa outra conta que não ${EXPECTED_ACCOUNT}.
Requer: terraform >= 1.10, aws, jq, curl.
USAGE
}

die() { printf 'ERRO: %s\n' "$1" >&2; exit 2; }
info() { printf '==> %s\n' "$1"; }

confirm() {
  [[ "$ASSUME_YES" == 1 ]] && return 0
  local answer
  read -r -p "$1 Digite 'sim' para continuar: " answer
  [[ "$answer" == "sim" ]] || die "cancelado pelo usuário"
}

check_account() {
  local account
  account="$(aws sts get-caller-identity --query Account --output text)" || die "sem credenciais para o perfil ${AWS_PROFILE}"
  [[ "$account" == "$EXPECTED_ACCOUNT" ]] || die "perfil ${AWS_PROFILE} aponta para a conta ${account}, esperado ${EXPECTED_ACCOUNT}"
}

tf() { terraform -chdir="$STACK_DIR" "$@"; }

tf_init() {
  tf init -input=false -reconfigure -backend-config="$BACKEND_FILE" >/dev/null
}

api_domain() {
  sed -nE 's/^api_domain[[:space:]]*=[[:space:]]*"([^"]+)".*/\1/p' "$VAR_FILE"
}

check_placeholders() {
  if grep -qE 'SUBSTITUIR|exemplo\.com\.br|000000000000' "$VAR_FILE"; then
    die "envs/homolog-lite.tfvars ainda tem valores de exemplo (api_domain, certificate_arn, ses_domains, URLs). Preencha antes do up."
  fi
}

run_migration() {
  local name="$1" task_def="$2" sg="$3" subnets public_ip task_arn exit_code
  subnets="$(tf output -json task_subnet_ids | jq -r 'join(",")')"
  public_ip="$( [[ "$(tf output -raw task_assign_public_ip)" == "true" ]] && echo ENABLED || echo DISABLED )"
  info "migração ${name}"
  task_arn="$(aws ecs run-task --cluster "$CLUSTER" --launch-type FARGATE \
    --task-definition "$task_def" \
    --network-configuration "awsvpcConfiguration={subnets=[${subnets}],securityGroups=[${sg}],assignPublicIp=${public_ip}}" \
    --query 'tasks[0].taskArn' --output text)"
  [[ -n "$task_arn" && "$task_arn" != "None" ]] || die "run-task de ${name} não retornou task"
  aws ecs wait tasks-stopped --cluster "$CLUSTER" --tasks "$task_arn"
  exit_code="$(aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$task_arn" --query 'tasks[0].containers[0].exitCode' --output text)"
  [[ "$exit_code" == "0" ]] || die "migração ${name} terminou com código ${exit_code} (veja os logs no CloudWatch)"
  info "migração ${name}: ok"
}

cmd_migrate() {
  check_account; tf_init
  run_migration auth-api "$(tf output -raw auth_migration_task_definition)" "$(tf output -raw auth_api_security_group_id)"
  local billing_td
  billing_td="$(tf output -json billing_migration_task_definition | jq -r '. // empty')"
  if [[ -n "$billing_td" ]]; then
    run_migration billing-api "$billing_td" "$(tf output -raw billing_api_security_group_id)"
  fi
}

cmd_up() {
  check_account; check_placeholders; tf_init
  tf plan -input=false -var-file="$VAR_FILE" -out="$PLAN_FILE"
  confirm "Aplicar o plano acima na conta ${EXPECTED_ACCOUNT} (gera custo enquanto estiver no ar)?"
  tf apply -input=false "$PLAN_FILE"
  rm -f "${STACK_DIR}/${PLAN_FILE}"
  cat <<NEXT

Infra no ar. Antes das migrações, confira:
  - imagens no ECR com as tags de auth_image_tag/billing_image_tag (e os sufixos -migrator);
  - segredos preenchidos (README, "Provisionar um ambiente", passo 5; DATABASE_URL com sslmode=require);
  - CNAME ${API_DOMAIN:-<api_domain>} -> $(tf output -raw alb_dns_name).
Depois: $(basename "$0") migrate && $(basename "$0") smoke
NEXT
}

cmd_smoke() {
  local host fails=0 code
  host="$(api_domain)"; [[ -n "$host" ]] || die "api_domain não encontrado em ${VAR_FILE}"
  check() {
    local label="$1" expected="$2"; shift 2
    code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 "$@" || echo 000)"
    if [[ "$code" == "$expected" ]]; then printf 'PASS  %s (%s)\n' "$label" "$code"
    else printf 'FAIL  %s (esperado %s, veio %s)\n' "$label" "$expected" "$code"; fails=$((fails + 1)); fi
  }
  check "health auth-api" 200 "https://${host}/health/authentication_api"
  check "health billing-api" 200 "https://${host}/health/billing_api"
  check "JWKS" 200 "https://${host}/authentication_api/api/v1/auth/.well-known/jwks.json"
  check "webhook Asaas com token inválido" 401 -X POST -H 'Content-Type: application/json' \
    -H 'asaas-access-token: token-invalido-smoke' -d '{}' "https://${host}/billing_api/api/v1/webhooks/asaas"
  [[ "$fails" == 0 ]] || exit 1
}

cmd_down() {
  check_account; tf_init
  confirm "Destruir a homolog-lite (apaga bancos, imagens do ECR e objetos do bucket de avatares)?"
  if [[ "$ASSUME_YES" == 1 ]]; then
    tf destroy -input=false -auto-approve -var-file="$VAR_FILE"
  else
    tf destroy -input=false -var-file="$VAR_FILE"
  fi
  info "recursos que ainda têm a tag Environment=${ENV_TAG} (podem levar minutos para sumir do índice):"
  aws resourcegroupstaggingapi get-resources --tag-filters "Key=Environment,Values=${ENV_TAG}" \
    --query 'ResourceTagMappingList[].ResourceARN' --output text | tr '\t' '\n'
}

cmd_status() {
  check_account
  info "recursos com Environment=${ENV_TAG}:"
  aws resourcegroupstaggingapi get-resources --tag-filters "Key=Environment,Values=${ENV_TAG}" \
    --query 'ResourceTagMappingList[].ResourceARN' --output text | tr '\t' '\n'
  local start end
  start="$(date -u +%Y-%m-01)"; end="$(date -u -v+1d +%Y-%m-%d 2>/dev/null || date -u -d tomorrow +%Y-%m-%d)"
  info "custo não combinado de ${start} até hoje (pode estar defasado em até 24 h; créditos aparecem separados):"
  aws ce get-cost-and-usage --region us-east-1 --time-period "Start=${start},End=${end}" \
    --granularity MONTHLY --metrics UnblendedCost --group-by Type=DIMENSION,Key=SERVICE \
    --query 'ResultsByTime[0].Groups[?Metrics.UnblendedCost.Amount!=`0`].[Keys[0],Metrics.UnblendedCost.Amount]' --output text \
    || printf 'Aviso: Cost Explorer indisponível (ative em Billing → Cost Explorer).\n' >&2
}

[[ $# -ge 1 ]] || { usage; exit 2; }
COMMAND="$1"; shift
while [[ $# -gt 0 ]]; do
  case "$1" in
    --yes) ASSUME_YES=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "opção desconhecida: $1" ;;
  esac
done
API_DOMAIN="$(api_domain)"

case "$COMMAND" in
  up) cmd_up ;;
  migrate) cmd_migrate ;;
  smoke) cmd_smoke ;;
  down) cmd_down ;;
  status) cmd_status ;;
  -h|--help|help) usage ;;
  *) usage; exit 2 ;;
esac
