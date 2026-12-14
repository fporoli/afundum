#!/usr/bin/env bash
# Starts a workflow of a product's repository from outside GitHub, whose own schedules drop most runs
# (docs/OPERATIONS.md "Schedules from outside GitHub"). Runs from cron on a server other than the instances',
# as the product's GitHub App (the scheduler): the caller workflows skip its runs except backups, their monthly
# verify and the monitor (scripts/product.mjs SCHEDULER_MAY), so its key can start nothing else.
#
#   dispatch.sh <workflow.yml> [input=value ...]      e.g. dispatch.sh backup.yml action=backup environment=prod
#
# Configuration in ~/.config/scheduler/env (chmod 600): REPO (owner/name), APP_ID, INSTALLATION_ID, and the
# app's private key in ~/.config/scheduler/key.pem (chmod 600). Needs openssl and curl. Logs one line per run.
set -euo pipefail

dir="$HOME/.config/scheduler"
# shellcheck disable=SC1091
. "$dir/env"
: "${REPO:?REPO missing in $dir/env}" "${APP_ID:?APP_ID missing}" "${INSTALLATION_ID:?INSTALLATION_ID missing}"
workflow="${1:?usage: dispatch.sh <workflow.yml> [input=value ...]}"
shift
[[ "$workflow" =~ ^[a-z0-9-]+\.yml$ ]] || { echo "not a workflow file name: $workflow" >&2; exit 2; }

b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

# The app's JWT (RS256, ten minutes; real time: GitHub checks it against its clock), then an installation token.
now=$(date +%s)
header=$(printf '{"alg":"RS256","typ":"JWT"}' | b64url)
payload=$(printf '{"iat":%d,"exp":%d,"iss":"%s"}' $((now - 60)) $((now + 540)) "$APP_ID" | b64url)
signature=$(printf '%s.%s' "$header" "$payload" | openssl dgst -sha256 -sign "$dir/key.pem" -binary | b64url)
jwt="$header.$payload.$signature"

api() { curl -sS --max-time 30 -H 'Accept: application/vnd.github+json' -H 'X-GitHub-Api-Version: 2022-11-28' "$@"; }
token=$(api -X POST -H "Authorization: Bearer $jwt" "https://api.github.com/app/installations/$INSTALLATION_ID/access_tokens" \
  | sed -n 's/^ *"token": *"\([^"]*\)".*/\1/p')
[ -n "$token" ] || { echo "$(date -Is) $workflow: no installation token (APP_ID, INSTALLATION_ID, key?)" >&2; exit 1; }

# The inputs as JSON; values are plain words (actions, environment names).
inputs=""
for pair in "$@"; do
  [[ "$pair" =~ ^[a-z_]+=[A-Za-z0-9._-]*$ ]] || { echo "not an input=value: $pair" >&2; exit 2; }
  inputs="$inputs${inputs:+,}\"${pair%%=*}\":\"${pair#*=}\""
done

code=$(api -o /dev/null -w '%{http_code}' -X POST -H "Authorization: Bearer $token" \
  "https://api.github.com/repos/$REPO/actions/workflows/$workflow/dispatches" -d "{\"ref\":\"main\",\"inputs\":{$inputs}}")
echo "$(date -Is) $workflow $* -> $code"
[ "$code" = 204 ]
