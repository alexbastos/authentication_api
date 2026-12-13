#!/usr/bin/env bash
# Verificação do portão E0 na AWS (rodar depois do `terraform apply`).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STACK_DIR="${SCRIPT_DIR}/../stack"
ENVS_DIR="${SCRIPT_DIR}/../envs"

ENV_NAME="homolog"
API_DOMAIN=""
CLUSTER=""
BILLING_DB=""
AUTH_DB=""
SKIP_WAF=0
SERVICE="auth-api"
CONTAINER="auth-api"
WAF_REQUESTS=600
WAF_CONCURRENCY=20
LOGIN_PATH="/authentication_api/api/v1/auth/login"
# Corpo obviamente inválido: nenhuma credencial real é usada.
DUMMY_BODY='{"email":"e0-gate@invalid.example","password":"invalid"}'

FAILS=0

usage() {
  cat <<USAGE
Uso: $(basename "$0") --api-domain <host> [opções]

Verifica o portão E0: sem drift no plan, health 200, isolamento de rede
(auth-api não alcança o banco da cobrança) e rate limit do WAF.

Opções:
  --env homolog|prod           Ambiente (padrão: homolog)
  --api-domain <host>          Domínio público da API (obrigatório)
  --cluster <nome>             Cluster ECS (padrão: plataforma-<env>)
  --billing-db-endpoint <host> Endpoint do banco da cobrança (padrão: output billing_db_endpoint;
                               sem valor, o teste de isolamento é pulado com aviso)
  --auth-db-endpoint <host>    Banco da auth-api, controle positivo do isolamento (padrão: output auth_db_endpoint)
  --skip-waf                   Não executa o teste de rate limit (${WAF_REQUESTS} requisições)
  -h, --help                   Mostra esta ajuda

O portão é pensado para homolog: em prod o ECS Exec fica desabilitado e o
isolamento é pulado (SKIP).

Requer: terraform, aws, curl (hey é opcional; sem ele usa curl em paralelo) e
credenciais AWS válidas. O teste de isolamento também requer o session-manager-plugin.
Sai com código diferente de 0 se alguma checagem der FAIL.
USAGE
}

die() { printf 'ERRO: %s\n' "$1" >&2; exit 2; }
pass() { printf 'PASS  %s\n' "$1"; }
skip() { printf 'SKIP  %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; FAILS=$((FAILS + 1)); }

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env) [[ $# -ge 2 ]] || die "--env requer um valor"; ENV_NAME="$2"; shift 2 ;;
    --api-domain) [[ $# -ge 2 ]] || die "--api-domain requer um valor"; API_DOMAIN="$2"; shift 2 ;;
    --cluster) [[ $# -ge 2 ]] || die "--cluster requer um valor"; CLUSTER="$2"; shift 2 ;;
    --billing-db-endpoint) [[ $# -ge 2 ]] || die "--billing-db-endpoint requer um valor"; BILLING_DB="$2"; shift 2 ;;
    --auth-db-endpoint) [[ $# -ge 2 ]] || die "--auth-db-endpoint requer um valor"; AUTH_DB="$2"; shift 2 ;;
    --skip-waf) SKIP_WAF=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) usage >&2; die "opção desconhecida: $1" ;;
  esac
done

if [[ -z "${API_DOMAIN}" ]]; then
  usage >&2
  die "--api-domain é obrigatório"
fi
[[ "${ENV_NAME}" == "homolog" || "${ENV_NAME}" == "prod" ]] || die "--env deve ser homolog ou prod"
[[ "${API_DOMAIN}" =~ ^[A-Za-z0-9.-]+$ ]] || die "--api-domain inválido"
if [[ -n "${BILLING_DB}" && ! "${BILLING_DB}" =~ ^[A-Za-z0-9.-]+$ ]]; then
  die "--billing-db-endpoint inválido (use apenas o host, sem porta)"
fi
if [[ -n "${AUTH_DB}" && ! "${AUTH_DB}" =~ ^[A-Za-z0-9.-]+$ ]]; then
  die "--auth-db-endpoint inválido (use apenas o host, sem porta)"
fi

for dep in terraform aws curl; do
  command -v "${dep}" >/dev/null 2>&1 || die "dependência ausente: ${dep}"
done
HAVE_HEY=0
command -v hey >/dev/null 2>&1 && HAVE_HEY=1

TFVARS="${ENVS_DIR}/${ENV_NAME}.tfvars"
BACKEND="${ENVS_DIR}/${ENV_NAME}.backend.hcl"
[[ -f "${TFVARS}" ]] || die "arquivo não encontrado: ${TFVARS}"
[[ -f "${BACKEND}" ]] || die "arquivo não encontrado: ${BACKEND}"

TMP_FILE="$(mktemp)"
trap 'rm -f "${TMP_FILE}"' EXIT

# JS executado na task (node existe na imagem de runtime): classifica a conexão TCP.
probe_js() {
  cat <<JS
const net=require('net'),dns=require('dns').promises;
const code=e=>'ERROR:'+String(e&&e.code||'UNKNOWN').replace(/[^A-Za-z0-9_]/g,'');
function conn(ip){return new Promise(r=>{const s=net.connect({host:ip,port:${3:-5432}});s.setTimeout(3000);
s.on('connect',()=>{s.destroy();r('CONNECTED')});
s.on('timeout',()=>{s.destroy();r('TIMEOUT')});
s.on('error',e=>{s.destroy();r(e.code==='ECONNREFUSED'?'REFUSED':code(e))})})}
async function p(h){let ip,t;try{ip=(await Promise.race([dns.lookup(h),new Promise((_,j)=>{t=setTimeout(()=>j({code:'LOOKUP_TIMEOUT'}),8000)})])).address}catch(e){return code(e)}finally{clearTimeout(t)}return conn(ip)}
(async()=>{const c=await p('$1');const b=await p('$2');console.log('E0_CTRL='+c+' E0_BILL='+b)})();
JS
}

tf_output() { terraform -chdir="${STACK_DIR}" output -raw "$1" 2>/dev/null || true; }

echo "== Portão E0 (${ENV_NAME}, https://${API_DOMAIN}) =="

# 1. Plan sem drift
echo "-- 1/4 terraform plan"
plan_rc=0
if terraform -chdir="${STACK_DIR}" init -input=false -no-color -reconfigure -backend-config="${BACKEND}" >"${TMP_FILE}" 2>&1; then
  terraform -chdir="${STACK_DIR}" plan -input=false -no-color -lock=false -detailed-exitcode \
    -var-file="${TFVARS}" >"${TMP_FILE}" 2>&1 || plan_rc=$?
else
  plan_rc=1
fi
case "${plan_rc}" in
  0) pass "terraform plan sem diferenças" ;;
  2)
    fail "terraform plan tem diferenças (drift ou mudanças pendentes)"
    grep -E '^Plan:|^  # ' "${TMP_FILE}" | head -20 | sed 's/^/      /' || true ;;
  *)
    fail "terraform init/plan falhou (código ${plan_rc}); últimas linhas:"
    tail -n 20 "${TMP_FILE}" | sed 's/^/      /' ;;
esac

# 2. Health
echo "-- 2/4 health"
health_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 \
  "https://${API_DOMAIN}/health/authentication_api" || true)"
if [[ "${health_code}" == "200" ]]; then
  pass "health retornou 200"
else
  fail "health retornou '${health_code}' (esperado 200)"
fi

# 3. Isolamento de rede
echo "-- 3/4 isolamento de rede"
[[ -n "${CLUSTER}" ]] || CLUSTER="plataforma-${ENV_NAME}"
if [[ -z "${BILLING_DB}" ]]; then
  BILLING_DB="$(tf_output billing_db_endpoint)"
  BILLING_DB="${BILLING_DB%%:*}"
  [[ "${BILLING_DB}" =~ ^[A-Za-z0-9.-]+$ ]] || BILLING_DB=""
fi
if [[ -z "${AUTH_DB}" ]]; then
  AUTH_DB="$(tf_output auth_db_endpoint)"
  AUTH_DB="${AUTH_DB%%:*}"
  [[ "${AUTH_DB}" =~ ^[A-Za-z0-9.-]+$ ]] || AUTH_DB=""
fi
if [[ "${ENV_NAME}" == "prod" ]]; then
  skip "isolamento: ECS Exec desabilitado em prod; validar em homolog"
elif [[ -z "${BILLING_DB}" ]]; then
  skip "isolamento: sem --billing-db-endpoint (e sem output billing_db_endpoint)"
elif [[ -z "${AUTH_DB}" ]]; then
  fail "isolamento: sem controle positivo; informe --auth-db-endpoint"
else
  task_arn="$(aws ecs list-tasks --cluster "${CLUSTER}" --service-name "${SERVICE}" \
    --desired-status RUNNING --query 'taskArns[0]' --output text 2>/dev/null || true)"
  if [[ -z "${task_arn}" || "${task_arn}" == "None" ]]; then
    fail "isolamento: nenhuma task RUNNING do serviço ${SERVICE} no cluster ${CLUSTER}"
  else
    probe_b64="$(probe_js "${AUTH_DB}" "${BILLING_DB}" 5432 | base64 | tr -d '\n')"
    exec_out="$(aws ecs execute-command --cluster "${CLUSTER}" --task "${task_arn}" \
      --container "${CONTAINER}" --interactive \
      --command "sh -c 'node -e \"eval(Buffer.from(\\\"${probe_b64}\\\",\\\"base64\\\").toString())\"'" 2>&1 || true)"
    if [[ "${exec_out}" =~ E0_CTRL=([A-Za-z0-9_:]+)[[:space:]]+E0_BILL=([A-Za-z0-9_:]+) ]]; then
      ctrl="${BASH_REMATCH[1]}"; bill="${BASH_REMATCH[2]}"
      if [[ "${ctrl}" != "CONNECTED" ]]; then
        fail "isolamento: controle positivo falhou (auth-db=${ctrl}, billing-db=${bill})"
      elif [[ "${bill}" == "TIMEOUT" || "${bill}" == "REFUSED" ]]; then
        pass "isolamento: auth-db=${ctrl}, billing-db=${bill}"
      else
        fail "isolamento: auth-db=${ctrl}, billing-db=${bill} (esperado TIMEOUT ou REFUSED)"
      fi
    else
      fail "isolamento: inconclusivo, sem resultado da sonda (ECS Exec indisponível ou session-manager-plugin ausente)"
    fi
  fi
fi

# 4. WAF rate limit (300 req/5 min nas rotas /auth/)
echo "-- 4/4 WAF rate limit"
if [[ "${SKIP_WAF}" -eq 1 ]]; then
  skip "WAF: --skip-waf informado"
else
  url="https://${API_DOMAIN}${LOGIN_PATH}"
  codes_file="${TMP_FILE}"
  base_code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 -X POST \
    -H 'Content-Type: application/json' -d "${DUMMY_BODY}" "${url}" || true)"
  if [[ "${base_code}" == "403" ]]; then
    fail "WAF: baseline já retornou 403, não dá para atribuir ao WAF"
  else
    if [[ "${HAVE_HEY}" -eq 1 ]]; then
      hey -n "${WAF_REQUESTS}" -c "${WAF_CONCURRENCY}" -m POST \
        -T 'application/json' -d "${DUMMY_BODY}" "${url}" >"${codes_file}" 2>/dev/null || true
      n403="$(grep -c '^ *\[403\]' "${codes_file}" || true)"
    else
      seq 1 "${WAF_REQUESTS}" | xargs -P "${WAF_CONCURRENCY}" -I{} \
        curl -s -o /dev/null -w '%{http_code}\n' --max-time 15 -X POST \
        -H 'Content-Type: application/json' -d "${DUMMY_BODY}" "${url}" >"${codes_file}" 2>/dev/null || true
      n403="$(grep -c '^403$' "${codes_file}" || true)"
    fi
    if [[ "${n403}" -ge 1 ]]; then
      pass "WAF: baseline ${base_code}, rajada com ${n403} resposta(s) 403"
    else
      fail "WAF: baseline ${base_code}, nenhum 403 em ${WAF_REQUESTS} requisições"
    fi
  fi
fi

echo "== Resultado: ${FAILS} FAIL =="
[[ "${FAILS}" -eq 0 ]] || exit 1
