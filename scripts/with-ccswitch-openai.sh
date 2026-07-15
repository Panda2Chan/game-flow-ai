#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: with-ccswitch-openai.sh <command> [args...]" >&2
  exit 64
fi

database_path="${CCSWITCH_DB_PATH:-$HOME/.cc-switch/cc-switch.db}"
if [ ! -f "$database_path" ]; then
  echo "ccSwitch database was not found" >&2
  exit 1
fi

settings=$(sqlite3 "$database_path" \
  "select settings_config from providers where app_type='codex' and is_current=1 limit 1;")
api_key=$(jq -er '.auth.OPENAI_API_KEY' <<<"$settings")
provider_config=$(jq -er '.config' <<<"$settings")
responses_model=$(awk -F'"' '/^model = / {print $2; exit}' <<<"$provider_config")
base_url=$(awk -F'"' '/^base_url = / {print $2; exit}' <<<"$provider_config")

if [ -z "$api_key" ] || [ -z "$responses_model" ] || [ -z "$base_url" ]; then
  echo "ccSwitch current Codex provider is missing key, model, or base URL" >&2
  exit 1
fi

export AI_PROVIDER=openai
export OPENAI_API_KEY="$api_key"
export OPENAI_BASE_URL="$base_url"
export OPENAI_RESPONSES_MODEL="$responses_model"

exec "$@"
