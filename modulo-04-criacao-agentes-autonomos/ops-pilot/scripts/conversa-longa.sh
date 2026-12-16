#!/usr/bin/env bash
#
# Conduz uma conversa de múltiplos turnos no POST /chat e imprime o promptTokens
# real de cada turno. Não lê .env, não imprime segredos e depende apenas de
# bash, curl e jq.
#
# Uso:
#   BASE_URL=http://localhost:3000 TURNS=8 bash scripts/conversa-longa.sh

set -euo pipefail

BASE_URL="${BASE_URL:-http://localhost:3000}"
BASE_URL="${BASE_URL%/}"
TURNS="${TURNS:-9}"
USER_ID="u-longa"

MESSAGES=(
  "Liste os alertas em disparo."
  "Qual é o mais crítico?"
  "Abra um incidente para ele."
  "Resuma a situação do plantão."
  "Quais incidentes estão abertos?"
  "Resolva o incidente mais antigo."
  "Como está o checkout agora?"
  "O que ficou pendente?"
  "Quem deve assumir o próximo turno?"
  "Encerre o plantão com um resumo."
  "Depois só devem acontecer após o final do freezing no dia 15."
)

fail() {
  printf 'erro: %s\n' "$*" >&2
  exit 1
}

command -v curl >/dev/null 2>&1 || fail "curl não encontrado no PATH"
command -v jq >/dev/null 2>&1 || fail "jq não encontrado no PATH"

case "$TURNS" in
  '' | *[!0-9]*) fail "TURNS deve ser um inteiro maior ou igual a 1" ;;
esac

[ "$TURNS" -ge 1 ] || fail "TURNS deve ser um inteiro maior ou igual a 1"

conversation_id=""

for ((turn = 1; turn <= TURNS; turn += 1)); do
  message="${MESSAGES[$(((turn - 1) % ${#MESSAGES[@]}))]}"

  payload=$(jq -n --arg message "$message" --arg userId "$USER_ID" \
    '{message: $message, userId: $userId}')

  if [ -n "$conversation_id" ]; then
    payload=$(jq -n --argjson base "$payload" --arg conversationId "$conversation_id" \
      '$base + {conversationId: $conversationId}')
  fi

  raw=$(curl -sS -X POST "$BASE_URL/chat" \
    -H 'Content-Type: application/json' \
    -d "$payload" \
    -w $'\n%{http_code}') || fail "servidor inacessível em $BASE_URL"

  status="${raw##*$'\n'}"
  body="${raw%$'\n'*}"

  [ "$status" = "200" ] || fail "resposta HTTP $status no turno $turn"

  if ! printf '%s' "$body" | jq -e . >/dev/null 2>&1; then
    fail "JSON inválido na resposta do turno $turn"
  fi

  if [ -z "$conversation_id" ]; then
    conversation_id=$(printf '%s' "$body" | jq -r '.conversationId // empty')

    [ -n "$conversation_id" ] || fail "conversationId ausente na resposta do turno $turn"

    printf 'conversa=%s\n' "$conversation_id" >&2
  fi

  tokens=$(printf '%s' "$body" | jq -r '
    (.metrics? // null) as $metrics
    | if ($metrics | type) != "object" then "missing"
      elif ($metrics | has("promptTokens") | not) then "missing"
      elif $metrics.promptTokens == null then "null"
      elif ($metrics.promptTokens | type) == "number"
           and ($metrics.promptTokens | floor) == $metrics.promptTokens
           and $metrics.promptTokens >= 0 then "number"
      else "invalid" end
  ')

  case "$tokens" in
    number)
      printf 'turno %d: promptTokens=%s\n' "$turn" \
        "$(printf '%s' "$body" | jq -r '.metrics.promptTokens')"
      ;;
    null)
      printf 'turno %d: promptTokens=n/a\n' "$turn"
      ;;
    *)
      fail "metrics.promptTokens ausente ou inválido no turno $turn"
      ;;
  esac
done
