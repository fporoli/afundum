#!/usr/bin/env bash
# Azure resources for the Cases module's optional paid AI (transcription + summaries + assessment drafts),
# shared by every environment (dev, local, test, preprod, demo, prod, azure). Kept apart from the app's
# own resources (provision.sh) in their own resource group, so their cost is visible on its own and the
# group's budget alert covers exactly them.
#
#   infra/azure/ai-provision.sh resources   resource group, Azure OpenAI + chat deployment, Speech + upload storage, budget alert
#   infra/azure/ai-provision.sh github      keys/endpoint/prices as repository secrets/variables, budgets per environment
#   infra/azure/ai-provision.sh local       the same into .env.dev and .env.local (gitignored)
#   infra/azure/ai-provision.sh all         the three above
#   infra/azure/ai-provision.sh rotate      new key (the manual kill switch), then github + local
#
# Everything runs in Switzerland North with "Standard" (regional) deployments, so the data is
# processed in Switzerland; "Global" deployments are refused. Transcription is Azure AI Speech batch transcription
# (de-CH): Azure OpenAI Whisper retired on 2026-12-15 and Speech has no fast transcription in Switzerland North. A batch
# job reads its audio from a URL, so the API puts it as a blob into a container of its own storage account (Switzerland
# North, no public access, a lifecycle rule deletes what is left after a day) and gives the job that blob's URL; the
# API reaches the container with a SAS of the container's stored access policy (AZURE_SPEECH_UPLOAD_URL; deleting
# the policy takes it back). Pay-as-you-go: nothing costs while idle.
# The hard spending limits are in the API (ai-budget.service.ts): AI_MONTHLY_BUDGET_CHF per environment
# and each organization's monthly limit. The Azure budget here only e-mails; it never stops anything.
# Re-runnable: existing resources are kept.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SUBSCRIPTION="${AI_SUBSCRIPTION:-$(az account show --query id -o tsv)}"
SLUG="$(bash "$(dirname "$0")/../../scripts/product.sh" | sed -n 's/^PRODUCT_SLUG=//p')"
RG="${AI_RESOURCE_GROUP:-$SLUG-ai}"
LOCATION="${AI_LOCATION:-switzerlandnorth}"
OPENAI="${AI_OPENAI_NAME:-$SLUG-openai-ch}"         # also its custom subdomain: globally unique
DEPLOYMENT="${AI_DEPLOYMENT:-gpt-4.1-mini}"
MODEL="${AI_MODEL:-gpt-4.1-mini}"
MODEL_VERSION="${AI_MODEL_VERSION:-2025-04-14}"
SPEECH="${AI_SPEECH_NAME:-$SLUG-speech-ch}"          # also its custom subdomain: globally unique
STORAGE="${AI_STORAGE_NAME:-${SLUG//-/}aiaudio}"      # 3-24 lowercase letters and digits, globally unique
CONTAINER=audio
POLICY=transcribe
TPM_THOUSANDS="${AI_TPM_THOUSANDS:-100}"              # tokens-per-minute quota in thousands (of 200 in the region): the assistant's tool rounds need room; spending is capped by the budgets
AZURE_BUDGET="${AI_AZURE_BUDGET:-50}"                 # monthly alert amount for the group, billing currency
ALERT_EMAIL="${AI_ALERT_EMAIL:-$(az account show --query user.name -o tsv)}"
# Prices in CHF, rounded up from the Azure price sheet; the API estimates and accounts with them.
TRANSCRIBE_CHF_PER_HOUR="${AZURE_TRANSCRIBE_CHF_PER_HOUR:-1.00}"
OPENAI_CHF_PER_1M_INPUT="${AZURE_OPENAI_CHF_PER_1M_INPUT:-0.50}"
OPENAI_CHF_PER_1M_OUTPUT="${AZURE_OPENAI_CHF_PER_1M_OUTPUT:-2.00}"
# AI_MONTHLY_BUDGET_CHF per environment: GitHub Environment name or dev/local -> CHF.
BUDGETS="${AI_BUDGETS:-dev=5 local=5 test=5 preprod=5 demo=10 prod=10 azure=5}"

az account set --subscription "$SUBSCRIPTION"

resources() {
  # A subscription that never used AI services has to register the provider once (free).
  local ns
  for ns in Microsoft.CognitiveServices Microsoft.Storage Microsoft.Consumption; do
    [ "$(az provider show -n "$ns" --query registrationState -o tsv 2>/dev/null)" = Registered ] || az provider register -n "$ns" --wait -o none
  done
  az group create -n "$RG" -l "$LOCATION" --tags app=$SLUG purpose=cases-ai -o none
  echo "  resource group $RG ($LOCATION)"

  if ! az cognitiveservices account show -g "$RG" -n "$OPENAI" -o none 2>/dev/null; then
    az cognitiveservices account create -g "$RG" -n "$OPENAI" -l "$LOCATION" --kind OpenAI --sku S0 --custom-domain "$OPENAI" --yes -o none
  fi
  echo "  Azure OpenAI $OPENAI (S0)"

  # Created, or brought to TPM_THOUSANDS when its capacity differs (the same call updates it in place).
  local capacity
  capacity="$(az cognitiveservices account deployment show -g "$RG" -n "$OPENAI" --deployment-name "$DEPLOYMENT" --query sku.capacity -o tsv 2>/dev/null || true)"
  if [ "$capacity" != "$TPM_THOUSANDS" ]; then
    az cognitiveservices account deployment create -g "$RG" -n "$OPENAI" --deployment-name "$DEPLOYMENT" \
      --model-name "$MODEL" --model-version "$MODEL_VERSION" --model-format OpenAI \
      --sku-name Standard --sku-capacity "$TPM_THOUSANDS" -o none
  fi
  local sku
  sku="$(az cognitiveservices account deployment show -g "$RG" -n "$OPENAI" --deployment-name "$DEPLOYMENT" --query sku.name -o tsv)"
  [ "$sku" = Standard ] || { echo "Deployment $DEPLOYMENT is $sku, not Standard (regional): data would leave Switzerland" >&2; exit 1; }
  echo "  deployment $DEPLOYMENT ($MODEL $MODEL_VERSION, Standard, ${TPM_THOUSANDS}k TPM)"

  # Transcription: Azure AI Speech (S0, pay-as-you-go per audio hour) and the container its jobs read the audio from.
  if ! az cognitiveservices account show -g "$RG" -n "$SPEECH" -o none 2>/dev/null; then
    az cognitiveservices account create -g "$RG" -n "$SPEECH" -l "$LOCATION" --kind SpeechServices --sku S0 --custom-domain "$SPEECH" --yes -o none
  fi
  echo "  Azure AI Speech $SPEECH (S0)"
  if ! az storage account show -g "$RG" -n "$STORAGE" -o none 2>/dev/null; then
    az storage account create -g "$RG" -n "$STORAGE" -l "$LOCATION" --sku Standard_LRS --kind StorageV2 \
      --https-only true --min-tls-version TLS1_2 --allow-blob-public-access false -o none
  fi
  local account_key
  account_key="$(storage_key)"
  az storage container create --account-name "$STORAGE" --account-key "$account_key" -n "$CONTAINER" -o none
  # Whatever a failed cleanup left: gone after a day.
  az storage account management-policy create -g "$RG" --account-name "$STORAGE" -o none --policy '{"rules": [{"enabled": true, "name": "delete-audio", "type": "Lifecycle",
    "definition": {"filters": {"blobTypes": ["blockBlob"], "prefixMatch": ["'"$CONTAINER"'/"]}, "actions": {"baseBlob": {"delete": {"daysAfterModificationGreaterThan": 1}}}}}]}'
  # (`policy show` does not fail for a missing policy: hence the list)
  if ! az storage container policy list --account-name "$STORAGE" --account-key "$account_key" -c "$CONTAINER" -o json | grep -q "\"$POLICY\""; then
    upload_policy
  fi
  echo "  storage $STORAGE, container $CONTAINER (blobs deleted after a day; access policy $POLICY)"

  local start body
  start="$(date -u +%Y-%m-01T00:00:00Z)"
  body="$(cat <<EOF
{"properties": {"category": "Cost", "amount": $AZURE_BUDGET, "timeGrain": "Monthly",
  "timePeriod": {"startDate": "$start", "endDate": "2035-12-31T00:00:00Z"},
  "notifications": {
    "actual50":  {"enabled": true, "operator": "GreaterThanOrEqualTo", "threshold": 50,  "thresholdType": "Actual", "contactEmails": ["$ALERT_EMAIL"]},
    "actual80":  {"enabled": true, "operator": "GreaterThanOrEqualTo", "threshold": 80,  "thresholdType": "Actual", "contactEmails": ["$ALERT_EMAIL"]},
    "actual100": {"enabled": true, "operator": "GreaterThanOrEqualTo", "threshold": 100, "thresholdType": "Actual", "contactEmails": ["$ALERT_EMAIL"]}
  }}}
EOF
)"
  # Azure refuses to change an existing budget's start date: an existing one is kept.
  local url="https://management.azure.com/subscriptions/$SUBSCRIPTION/resourceGroups/$RG/providers/Microsoft.Consumption/budgets/$SLUG-ai?api-version=2023-05-01"
  az rest --method get --url "$url" -o none 2>/dev/null || az rest --method put -o none --url "$url" --body "$body"
  echo "  budget alert $AZURE_BUDGET/month on $RG -> $ALERT_EMAIL (50/80/100 %)"
}

openai_key() { az cognitiveservices account keys list -g "$RG" -n "$OPENAI" --query key1 -o tsv; }
speech_key() { az cognitiveservices account keys list -g "$RG" -n "$SPEECH" --query key1 -o tsv; }
speech_endpoint() { az cognitiveservices account show -g "$RG" -n "$SPEECH" --query properties.endpoint -o tsv | sed 's:/*$::'; }
storage_key() { az storage account keys list -g "$RG" -n "$STORAGE" --query '[0].value' -o tsv; }
# The container's stored access policy: create, write, read, delete for two years. A SAS names it, so deleting the
# policy takes back every URL given out with it (then `resources` and `github`/`local` give new ones).
upload_policy() {
  az storage container policy create --account-name "$STORAGE" --account-key "$(storage_key)" -c "$CONTAINER" -n "$POLICY" \
    --permissions rcwd --expiry "$(date -u -d '+2 years' +%Y-%m-%dT%H:%MZ 2>/dev/null || date -u -v+2y +%Y-%m-%dT%H:%MZ)" -o none
}
# The container's URL with a SAS of that policy: what the API uploads to (AZURE_SPEECH_UPLOAD_URL).
upload_url() {
  local sas
  sas="$(az storage container generate-sas --account-name "$STORAGE" --account-key "$(storage_key)" -n "$CONTAINER" --policy-name "$POLICY" --https-only -o tsv)"
  echo "https://$STORAGE.blob.core.windows.net/$CONTAINER?$sas"
}
openai_endpoint() { az cognitiveservices account show -g "$RG" -n "$OPENAI" --query properties.endpoint -o tsv | sed 's:/*$::'; }

budget_for() {
  local env="$1" pair
  for pair in $BUDGETS; do [ "${pair%%=*}" = "$env" ] && { echo "${pair#*=}"; return; }; done
  echo 5
}

github() {
  local repo
  # A product's repository (its core checked out in .core) names itself: AI_REPO=owner/name.
  repo="${AI_REPO:-$(cd "$ROOT" && gh repo view --json nameWithOwner -q .nameWithOwner)}"
  openai_key | gh secret set AZURE_OPENAI_KEY --repo "$repo"
  gh variable set AZURE_OPENAI_ENDPOINT --repo "$repo" --body "$(openai_endpoint)"
  gh variable set AZURE_OPENAI_DEPLOYMENT --repo "$repo" --body "$DEPLOYMENT"
  speech_key | gh secret set AZURE_SPEECH_KEY --repo "$repo"
  upload_url | gh secret set AZURE_SPEECH_UPLOAD_URL --repo "$repo"
  gh variable set AZURE_SPEECH_ENDPOINT --repo "$repo" --body "$(speech_endpoint)"
  gh variable delete AZURE_OPENAI_TRANSCRIBE_DEPLOYMENT --repo "$repo" 2>/dev/null || true
  gh variable set AZURE_TRANSCRIBE_CHF_PER_HOUR --repo "$repo" --body "$TRANSCRIBE_CHF_PER_HOUR"
  gh variable set AZURE_OPENAI_CHF_PER_1M_INPUT --repo "$repo" --body "$OPENAI_CHF_PER_1M_INPUT"
  gh variable set AZURE_OPENAI_CHF_PER_1M_OUTPUT --repo "$repo" --body "$OPENAI_CHF_PER_1M_OUTPUT"
  echo "  repository $repo: AZURE_OPENAI_KEY, AZURE_SPEECH_KEY, AZURE_SPEECH_UPLOAD_URL (secrets); endpoints, deployment, prices (variables)"
  local env
  for env in $(gh api "repos/$repo/environments" --jq '.environments[].name'); do
    gh variable set AI_MONTHLY_BUDGET_CHF --repo "$repo" --env "$env" --body "$(budget_for "$env")"
    echo "  environment $env: AI_MONTHLY_BUDGET_CHF=$(budget_for "$env")"
  done
  echo "  Takes effect with each environment's next deploy."
}

# Removes KEY=... from an env file.
unset_env() { local tmp; tmp="$(mktemp)"; grep -v "^$2=" "$1" > "$tmp" || true; cat "$tmp" > "$1"; rm -f "$tmp"; }

# Sets KEY=value in an env file: replaces an existing (or commented-out) line, else appends.
set_env() {
  local file="$1" key="$2" value="$3" tmp
  tmp="$(mktemp)"
  awk -v k="$key" -v v="$value" '
    BEGIN { done = 0 }
    $0 ~ "^#? *" k "=" { if (!done) { print k "=" v; done = 1 }; next }
    { print }
    END { if (!done) print k "=" v }
  ' "$file" > "$tmp"
  cat "$tmp" > "$file"
  rm -f "$tmp"
}

local_env() {
  local env file openai endpoint speech speech_url upload
  openai="$(openai_key)"; endpoint="$(openai_endpoint)"
  speech="$(speech_key)"; speech_url="$(speech_endpoint)"; upload="$(upload_url)"
  for env in dev local; do
    file="$ROOT/.env.$env"
    [ -f "$file" ] || { echo "  $file missing, skipped"; continue; }
    set_env "$file" AZURE_OPENAI_ENDPOINT "$endpoint"
    set_env "$file" AZURE_OPENAI_KEY "$openai"
    set_env "$file" AZURE_OPENAI_DEPLOYMENT "$DEPLOYMENT"
    unset_env "$file" AZURE_OPENAI_TRANSCRIBE_DEPLOYMENT
    set_env "$file" AZURE_SPEECH_ENDPOINT "$speech_url"
    set_env "$file" AZURE_SPEECH_KEY "$speech"
    set_env "$file" AZURE_SPEECH_UPLOAD_URL "$upload"
    set_env "$file" AI_MONTHLY_BUDGET_CHF "$(budget_for "$env")"
    set_env "$file" AZURE_TRANSCRIBE_CHF_PER_HOUR "$TRANSCRIBE_CHF_PER_HOUR"
    set_env "$file" AZURE_OPENAI_CHF_PER_1M_INPUT "$OPENAI_CHF_PER_1M_INPUT"
    set_env "$file" AZURE_OPENAI_CHF_PER_1M_OUTPUT "$OPENAI_CHF_PER_1M_OUTPUT"
    echo "  $file: Azure keys and AI_MONTHLY_BUDGET_CHF=$(budget_for "$env") (restart the API)"
  done
}

rotate() {
  az cognitiveservices account keys regenerate -g "$RG" -n "$OPENAI" --key-name key1 -o none
  az cognitiveservices account keys regenerate -g "$RG" -n "$SPEECH" --key-name key1 -o none
  echo "  key1 of $OPENAI and $SPEECH regenerated: every running API now gets ai-provider-unavailable"
}

case "${1:-}" in
  resources) resources ;;
  github) github ;;
  local) local_env ;;
  all) resources; github; local_env ;;
  rotate) rotate; github; local_env ;;
  *) echo "usage: $0 resources|github|local|all|rotate" >&2; exit 2 ;;
esac
