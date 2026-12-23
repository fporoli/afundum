#!/usr/bin/env bash
# Runs ON the VPS. Shipped from the repo by .github/workflows/vps.yml, which also supplies
# the secrets and variables of the chosen GitHub Environment as environment variables.
# Nothing on the server is edited by hand and there is no git checkout there.
#
#   remote.sh deploy        edge stack (Caddy), then this instance
#                           (own Postgres and Mailpit, migrate, api, web, single sign-on if any), then reload Caddy
#   remote.sh seed          loads the demo data into the running instance, adding only what is
#                           missing (seed.sql is additive; nothing is dropped or overwritten)
#   remote.sh reset-seed    backs up and drops the public schema, migrates, loads the demo data
#   remote.sh deploy-reset  deploy and reset-seed in one: the new images start on the emptied database
#                           (migrations once), then the demo data
#   remote.sh drop-seed-demo  removes the demo seed's organizations (Acme, Globx, Social, Acme DE, Social DE, Assess, Vendo) with their
#                           people and the demo accounts (production), after a backup
#   remote.sh showcase      loads the product's showcase organizations (infra/postgres/seeds/showcase/*.sql, from its
#                           folder seeds/): additive, with no known passwords and no deliverable addresses, so also on prod
#   remote.sh scheduled-reset  reset-seed from the files and images already on the server (the demo's timer, below)
#   remote.sh portainer     (re)deploys Portainer, one per server, in its own stack
#   remote.sh routing       (re)deploys the routing server (OSRM), one per server, its instances' ROUTING_URL
#                           http://osrm:5000; OSRM_REGION (default europe/switzerland), OSRM_REFRESH=1 prepares anew
#   remote.sh destroy       removes this instance entirely (a final dump is kept in $HOME)
#
# One GitHub Environment = one instance. Everything instance-specific derives from its name
# (ENVIRONMENT), its hostnames (DOMAIN + WEB_SUB/API_SUB/AUTH_SUB) and its Postgres port
# (PG_PORT), so several instances (production, preprod, test, ...) can share a server: each
# gets its own containers (<product>-<env>-*, PRODUCT_SLUG from vps.yml), Compose project, /opt/<product>-<env>,
# Postgres and Caddy site.
#
# Single sign-on: SSO_PROVIDER (GitHub Environment variable) is none (default), dex or keycloak. Only the chosen
# one runs (a Compose profile), at AUTH_SUB.DOMAIN; the other's container is removed. Dex gets its config from
# here (dex_config: the instance's issuer and web host, the connectors of the secret DEX_CONNECTORS, else Dex's
# test login); Keycloak its realm file and KEYCLOAK_ADMIN(_PASSWORD).
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"   # the files just shipped
EDGE=/opt/edge

slug="$(printf '%s' "${ENVIRONMENT:?required}" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9\n' '-' | sed 's/-*$//')"
PREFIX="${PRODUCT_SLUG:?PRODUCT_SLUG not set (vps.yml sets it)}-$slug"
LEGACY_DB="worktime_${slug//-/_}"   # only used by `destroy`, for databases on the removed shared edge-pg
ROOT="/opt/$PREFIX"
PG="$PREFIX-pg"
WEB_HOST="${WEB_SUB:?required}.${DOMAIN:?required}"
API_HOST="${API_SUB:?required}.$DOMAIN"
AUTH_HOST="${AUTH_SUB:?required}.$DOMAIN"
: "${PG_PORT:?required}"
SSO_PROVIDER="$(printf '%s' "${SSO_PROVIDER:-none}" | tr 'A-Z' 'a-z')"
case "$SSO_PROVIDER" in
  ''|none) SSO_PROVIDER=none; SSO_ISSUER=""; SSO_JWKS_URL="" ;;
  dex) SSO_ISSUER="https://$AUTH_HOST"; SSO_JWKS_URL="http://$PREFIX-dex:5556/keys" ;;
  keycloak)
    SSO_ISSUER="https://$AUTH_HOST/realms/worktime"
    SSO_JWKS_URL="http://$PREFIX-keycloak:8080/realms/worktime/protocol/openid-connect/certs"
    : "${KEYCLOAK_ADMIN:?required with SSO_PROVIDER=keycloak}" "${KEYCLOAK_ADMIN_PASSWORD:?required with SSO_PROVIDER=keycloak}" ;;
  *) echo "SSO_PROVIDER must be none, dex or keycloak, not '$SSO_PROVIDER'" >&2; exit 2 ;;
esac
COMPOSE_PROFILES="$([ "$SSO_PROVIDER" = none ] || echo "$SSO_PROVIDER")"
COMPOSE=(docker compose -p "$PREFIX" -f "$ROOT/compose/docker-compose.vps.yml")

# Creates a directory owned by the deploy user. /opt belongs to root, so a new instance's
# directory needs sudo once (passwordless, as for `ubuntu` on cloud images); else say what to run.
own_dir() {
  [ -d "$1" ] && return 0
  mkdir -p "$1" 2>/dev/null && return 0
  if sudo -n install -d -o "$(id -un)" -g "$(id -gn)" "$1" 2>/dev/null; then return 0; fi
  echo "Cannot create $1: run once on the server: sudo install -d -o $(id -un) $1" >&2
  exit 1
}

# Copies the shipped files into this instance's directory. compose/.env is left alone.
install_files() {
  own_dir "$ROOT"
  mkdir -p "$ROOT/compose" "$ROOT/rendered"
  rm -rf "$ROOT/infra"
  cp -a "$SRC/infra" "$ROOT/infra"
  cp "$SRC/compose/docker-compose.vps.yml" "$ROOT/compose/docker-compose.vps.yml"
  # Keycloak redirect URIs follow this instance's web host.
  sed "s#https://wt\.turbotapir\.com#https://$WEB_HOST#g" \
    "$ROOT/infra/keycloak/realm-worktime.json" > "$ROOT/rendered/realm-worktime.json"
  dex_config
}

# Dex's config for this instance (rendered even when Dex is not chosen: the compose file names it). Its clients'
# tokens are exchanged once by the API, so its state is small (sqlite in the dex_data volume). Connectors: the
# secret DEX_CONNECTORS (a YAML list, e.g. Microsoft Entra ID through Dex's `oidc` connector), else Dex's test
# login (mockCallback: no password, a new account kilgore@kilgore.trout without organizations).
dex_config() {
  local file="$ROOT/rendered/dex.yaml" connectors
  connectors="$(printf '%s' "${DEX_CONNECTORS_B64:-}" | base64 -d 2>/dev/null || true)"
  if [ -z "$connectors" ]; then
    connectors="- type: mockCallback
  id: mock
  name: Test login"
    if [ "$SSO_PROVIDER" = dex ]; then echo "WARNING: SSO_PROVIDER=dex without DEX_CONNECTORS: Dex offers only its test login."; fi
  fi
  # One secret for every instance (a repository secret): __AUTH_HOST__ becomes this instance's Dex host, e.g. in
  # `redirectURI: https://__AUTH_HOST__/callback`.
  connectors="$(printf '%s\n' "$connectors" | sed "s/__AUTH_HOST__/$AUTH_HOST/g")"
  (
    umask 022
    {
      printf 'issuer: https://%s\n' "$AUTH_HOST"
      printf 'storage:\n  type: sqlite3\n  config:\n    file: /var/dex/dex.db\n'
      printf "web:\n  http: 0.0.0.0:5556\n  allowedOrigins: ['https://%s']\n" "$WEB_HOST"
      printf 'oauth2:\n  skipApprovalScreen: true\n'
      printf "staticClients:\n  - id: worktime-web\n    name: %s\n    public: true\n    redirectURIs: ['https://%s/']\n" "${PRODUCT_NAME:-$PRODUCT_SLUG}" "$WEB_HOST"
      printf 'connectors:\n'
      printf '%s\n' "$connectors" | sed 's/^/  /'
    } > "$file"
  )
}

# Removes the single sign-on containers this instance does not use (Compose leaves a service of an inactive
# profile running). Keycloak's auth schema stays in the database.
sso_prune() {
  [ "$SSO_PROVIDER" = dex ] || docker rm -f "$PREFIX-dex" >/dev/null 2>&1 || true
  [ "$SSO_PROVIDER" = keycloak ] || docker rm -f "$PREFIX-keycloak" >/dev/null 2>&1 || true
}

# Values are single-quoted so compose does not interpolate `$`; they must not contain a
# single quote. SMTP_* may be empty: the compose file falls back to the instance's Mailpit.
# When this instance was last deployed (health `instance.deployedAt`, the app bar's box): now for a deploy; a
# reset by hand keeps the last deploy's (a scheduled reset does not write the env file at all).
# Old images go after a deploy: each one pulls a new tag and keeps the old ones, which filled the disk (400 images,
# 90 GB). The host is shared, so only images no container (running or stopped) uses, and only those older than a
# day, so a deploy of another instance pulling at the same moment keeps its own; `up` pulls again what is missing.
# Best effort: a failed clean-up never fails the deploy.
prune_images() {
  docker image prune -a -f --filter "until=24h" >/dev/null 2>&1 || echo "WARNING: docker image prune failed"
  docker builder prune -f --filter "until=24h" >/dev/null 2>&1 || true
}

deployed_now() { export DEPLOYED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"; }
deployed_before() { export DEPLOYED_AT="$(sed -n "s/^DEPLOYED_AT='\(.*\)'$/\1/p" "$ROOT/compose/.env" 2>/dev/null || true)"; }

write_app_env() {
  # The app bar names the instance (all but prod show a box): the GitHub Environment's name.
  export INSTANCE="$ENVIRONMENT"
  export REALM_FILE="$ROOT/rendered/realm-worktime.json" DEX_CONFIG="$ROOT/rendered/dex.yaml" CONTAINER_PREFIX="$PREFIX" \
    PG_PORT WEB_HOST API_HOST AUTH_HOST SSO_PROVIDER SSO_ISSUER SSO_JWKS_URL COMPOSE_PROFILES
  (
    umask 077
    for name in POSTGRES_PASSWORD KEYCLOAK_ADMIN KEYCLOAK_ADMIN_PASSWORD API_JWT_SECRET DOCUMENTS_KEY DOCUMENTS_KEY_PREVIOUS \
      KEY_VAULT_URL KEY_VAULT_TENANT_ID KEY_VAULT_CLIENT_ID KEY_VAULT_CLIENT_SECRET \
      SMTP_HOST SMTP_PORT SMTP_FROM SMTP_USER SMTP_PASSWORD SMTP_SECURE SHOW_DEMO_ACCOUNTS DEMO_RESET_EVERY_HOURS DEMO_INSTANCE_WEB DEMO_INSTANCE_API WORKFLOW_RECALL_DAYS TWO_FACTOR ORG_SCOPE EMAIL_VERIFY DEMO_POOL HOSTED_SEAT_LIMIT TERMS_URL MAIL_REDIRECT \
      CONTACT_SITE_ORIGINS CONTACT_EMAIL NTFY_TOPIC_URL INSTANCE DEPLOYED_AT ROUTING_URL \
      COPY_API_URL COPY_WEB_URL COPY_LOGIN_KEY COPY_LOGIN_PUBLIC_KEY \
      GOOGLE_SIGNIN_CLIENT_ID GOOGLE_SIGNIN_CLIENT_SECRET MICROSOFT_SIGNIN_CLIENT_ID MICROSOFT_SIGNIN_CLIENT_SECRET \
      EVENTS_MAILBOX EVENTS_INBOX IMAP_HOST IMAP_PORT IMAP_SECURE IMAP_USER IMAP_PASSWORD IMAP_FOLDER IMAP_DONE_FOLDER \
      BULK_SMTP_HOST BULK_SMTP_PORT BULK_SMTP_FROM BULK_SMTP_USER BULK_SMTP_PASSWORD BULK_SMTP_SECURE MAIL_BULK_PER_DAY_ORG MAIL_BULK_PER_DAY MAIL_BULK_PER_RUN MAIL_OUTBOX MAIL_PRIVATE_HOSTS \
      REALM_FILE DEX_CONFIG CONTAINER_PREFIX PG_PORT WEB_HOST API_HOST AUTH_HOST SITES_DOMAIN SITES_OWN_DOMAINS SSO_PROVIDER SSO_ISSUER SSO_JWKS_URL COMPOSE_PROFILES; do
      printf "%s='%s'\n" "$name" "$(printenv "$name" || true)"
    done > "$ROOT/compose/.env"
  )
  export API_IMAGE="ghcr.io/$REPO/api:$IMAGE_TAG" WEB_IMAGE="ghcr.io/$REPO/web:$IMAGE_TAG"
}

edge_up() {
  # The websites' wildcard must not cover the instances' own hosts: *.DOMAIN on the shared edge
  # takes the TLS of app., api. and every other instance's host on this server (prod, 2026-12-09).
  if [ -n "${SITES_DOMAIN:-}" ]; then
    local h
    for h in "$DOMAIN" "$WEB_HOST" "$API_HOST" "${AUTH_HOST:-}"; do
      [ -n "$h" ] || continue
      if [ "$SITES_DOMAIN" = "$h" ] || [ "${h#*.}" = "$SITES_DOMAIN" ]; then
        echo "SITES_DOMAIN=$SITES_DOMAIN would cover $h (the edge's hosts); give it a subdomain of its own, e.g. sites.$DOMAIN. Not deployed." >&2
        exit 1
      fi
    done
  fi
  docker network inspect edge >/dev/null 2>&1 || docker network create edge
  own_dir "$EDGE"; mkdir -p "$EDGE/sites"
  cp "$ROOT/infra/caddy/edge/docker-compose.yml" "$ROOT/infra/caddy/edge/Caddyfile" "$EDGE/"
  # This instance's site file is rendered from its three hostnames. Only files this run owns
  # are replaced, so other instances' sites (and portainer.caddy) stay.
  # Tools that moved into each instance (Adminer, Mailpit): drop what older deploys left.
  rm -f "$EDGE/sites/db.caddy" "$EDGE/sites/mail.caddy"
  docker rm -f edge-adminer mailpit >/dev/null 2>&1 || true
  # The CSP names the sign-on host; without single sign-on the app's own host stands in (allowed anyway).
  local auth_host="$WEB_HOST"
  case "$SSO_PROVIDER" in dex|keycloak) auth_host="$AUTH_HOST" ;; esac
  sed -e "s/__WEB_HOST__/$WEB_HOST/g" -e "s/__API_HOST__/$API_HOST/g" -e "s/__AUTH_HOST__/$auth_host/g" -e "s/__PREFIX__/$PREFIX/g" \
    "$ROOT/infra/caddy/edge/sites/worktime3.caddy.tpl" > "$EDGE/sites/$PREFIX.caddy"
  # The single sign-on host only when the instance has one.
  case "$SSO_PROVIDER" in
    dex) printf '%s {\n  reverse_proxy %s-dex:5556\n}\n' "$AUTH_HOST" "$PREFIX" >> "$EDGE/sites/$PREFIX.caddy" ;;
    keycloak) printf '%s {\n  reverse_proxy %s-keycloak:8080\n}\n' "$AUTH_HOST" "$PREFIX" >> "$EDGE/sites/$PREFIX.caddy" ;;
  esac
  # The organizations' websites (module "website") at <name>.SITES_DOMAIN (a wildcard DNS record to this server):
  # certificates on demand, for the hosts this instance's API knows (the .ask file, read by the edge's ask server).
  rm -f "$EDGE/sites/$PREFIX.ask"
  if [ -n "${SITES_DOMAIN:-}" ]; then
    local sites_re
    # The domain as a pattern without backslashes (dots as [.]), so the two sed passes leave it as it is.
    sites_re="$(printf '%s' "$SITES_DOMAIN" | sed 's/[.]/[.]/g')"
    sed -e "s/__SITES_DOMAIN__/$SITES_DOMAIN/g" -e "s/__API_HOST__/$API_HOST/g" -e "s/__PREFIX__/$PREFIX/g" \
      "$ROOT/infra/caddy/edge/sites/worktime3-sites.caddy.tpl" >> "$EDGE/sites/$PREFIX.caddy"
    sed -e "s/__SITES_RE__/$sites_re/g" -e "s/__PREFIX__/$PREFIX/g" -e "s/__PREFIX_ID__/$(printf '%s' "$PREFIX" | tr -c 'a-zA-Z0-9\n' '_')/g" \
      "$ROOT/infra/caddy/edge/sites/worktime3-sites.ask.tpl" > "$EDGE/sites/$PREFIX.ask"
    # Own domains (www.<a club's domain>): every host the edge does not know goes to this instance. Only one
    # instance per server may take them: Caddy refuses two catch-all site blocks.
    if [ "${SITES_OWN_DOMAINS:-}" = "on" ]; then
      local file
      for file in "$EDGE"/sites/*.caddy; do
        [ -f "$file" ] && [ "$file" != "$EDGE/sites/$PREFIX.caddy" ] || continue
        if grep -q '^https:// {' "$file"; then
          echo "SITES_OWN_DOMAINS=on: $file already takes the own domains on this server; only one instance may. Not deployed." >&2
          exit 1
        fi
      done
      sed -e "s/__API_HOST__/$API_HOST/g" -e "s/__PREFIX__/$PREFIX/g" "$ROOT/infra/caddy/edge/sites/worktime3-own-domains.caddy.tpl" >> "$EDGE/sites/$PREFIX.caddy"
      sed -e "s/__PREFIX__/$PREFIX/g" "$ROOT/infra/caddy/edge/sites/worktime3-own-domains.ask.tpl" >> "$EDGE/sites/$PREFIX.ask"
    fi
  fi
  # Optional inbox UI of this instance's Mailpit, at MAIL_SUB.DOMAIN (needs a DNS record).
  if [ -n "${MAIL_SUB:-}" ]; then
    local mail_pw="${MAILPIT_ADMIN_PASSWORD:-${ADMIN_PASSWORD:-admin}}"
    local mail_hash=""
    if docker inspect edge-caddy >/dev/null 2>&1; then
      mail_hash="$(docker exec edge-caddy caddy hash-password --plaintext "$mail_pw" 2>/dev/null || true)"
    fi
    if [ -z "$mail_hash" ]; then
      mail_hash="$(docker run --rm caddy:2 caddy hash-password --plaintext "$mail_pw" 2>/dev/null || true)"
    fi
    if [ -z "$mail_hash" ]; then
      # Fallback bcrypt hash of plaintext "admin"
      mail_hash='$2y$10$bBtIOHcG3m.vS7pgWPrQNuxpDQiIPA28JEp0d7ebT8X2iP0k1RhPe'
    fi
    sed -e "s/__MAIL_HOST__/$MAIL_SUB.$DOMAIN/g" -e "s/__PREFIX__/$PREFIX/g" \
        -e "s#__MAIL_HASH__#$mail_hash#g" \
      "$ROOT/infra/caddy/edge/sites/worktime3-mail.caddy.tpl" >> "$EDGE/sites/$PREFIX.caddy"
  fi
  # No --remove-orphans: a leftover legacy `edge-pg` (the old shared Postgres) is not part of
  # this stack any more; remove it yourself with `docker rm -f edge-pg` when nothing needs it.
  (cd "$EDGE" && docker compose up -d)
}

# Portainer: one per server, its own stack in $EDGE/portainer, independent of every instance.
portainer_up() {
  local dir="$EDGE/portainer" owner
  docker network inspect edge >/dev/null 2>&1 || docker network create edge
  mkdir -p "$dir" "$EDGE/sites"
  cp "$SRC/infra/portainer/docker-compose.yml" "$dir/docker-compose.yml"
  # Hostname is PORTAINER_SUB.DOMAIN (PORTAINER_SUB defaults to "portainer"): servers sharing a
  # DOMAIN need different names, since each name's DNS record points at one server.
  local host="${PORTAINER_SUB:-portainer}.$DOMAIN"
  sed "s/__PORTAINER_HOST__/$host/g" "$SRC/infra/portainer/portainer.caddy" > "$EDGE/sites/portainer.caddy"
  ( umask 077; printf "PORTAINER_HOST='%s'\n" "$host" > "$dir/.env" )
  # Adopt the container the old edge stack ran: same name, its data volume is reused.
  owner="$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' portainer 2>/dev/null || true)"
  if [ -n "$owner" ] && [ "$owner" != portainer ]; then docker rm -f portainer >/dev/null; fi
  (cd "$dir" && docker compose up -d)
  if docker inspect edge-caddy >/dev/null 2>&1; then caddy_reload; fi
}

portainer_remove() {
  local dir="$EDGE/portainer"
  if [ -f "$dir/docker-compose.yml" ]; then (cd "$dir" && docker compose down); fi
  docker rm -f portainer >/dev/null 2>&1 || true
  rm -f "$EDGE/sites/portainer.caddy"
  rm -rf "$dir"
  if docker inspect edge-caddy >/dev/null 2>&1; then caddy_reload; fi
  echo "Portainer removed (its data volume edge_portainer_data is kept)."
}

# Routing: one OSRM server per server, its own stack in $EDGE/osrm (infra/osrm/docker-compose.yml), on the edge
# network as `osrm`. The first run downloads and prepares OSRM_REGION (some minutes; `prepare` stays in the logs);
# later runs find it prepared and only (re)start the server. Instances use it by their ROUTING_URL.
osrm_up() {
  local dir="$EDGE/osrm"
  docker network inspect edge >/dev/null 2>&1 || docker network create edge
  mkdir -p "$dir"
  cp "$SRC/infra/osrm/docker-compose.yml" "$dir/docker-compose.yml"
  ( umask 077; printf "OSRM_REGION='%s'\nOSRM_REFRESH='%s'\n" "${OSRM_REGION:-europe/switzerland}" "${OSRM_REFRESH:-}" > "$dir/.env" )
  (cd "$dir" && docker compose up -d --force-recreate)
  (cd "$dir" && docker compose logs --no-color --tail 5 prepare) || true
  # The server answers once it has loaded the data.
  for _ in $(seq 1 60); do
    if docker exec osrm sh -c 'wget -q -O /dev/null "http://127.0.0.1:5000/route/v1/driving/8.5417,47.3769;8.6895,47.3926"' 2>/dev/null; then
      echo "Routing server up (http://osrm:5000 on the edge network)."; return 0
    fi
    sleep 5
  done
  echo "Routing server did not answer; see: cd $dir && docker compose logs" >&2
  return 1
}

osrm_remove() {
  local dir="$EDGE/osrm"
  if [ -f "$dir/docker-compose.yml" ]; then (cd "$dir" && docker compose down); fi
  rm -rf "$EDGE/osrm"
  echo "Routing server removed (its data volume osrm_data is kept)."
}

# Starts this instance's Postgres and waits until it accepts connections.
pg_up() {
  "${COMPOSE[@]}" up -d pg
  local i
  for i in $(seq 1 60); do
    docker exec "$PG" pg_isready -U worktime -d worktime >/dev/null 2>&1 && return 0
    sleep 2
  done
  echo "$PG did not become ready" >&2
  exit 1
}

# Before anything is created: no other instance on this server may already serve one of this instance's
# hostnames (Caddy then refuses every reload: "ambiguous site definition") or hold its Postgres port. An
# Environment without its own variables inherits the repository's, i.e. another instance's, and would collide.
check_unique() {
  local hosts=("$WEB_HOST" "$API_HOST") host file name taken=""
  case "$SSO_PROVIDER" in dex|keycloak) hosts+=("$AUTH_HOST") ;; esac
  [ -n "${MAIL_SUB:-}" ] && hosts+=("$MAIL_SUB.$DOMAIN")
  for file in "$EDGE"/sites/*.caddy; do
    [ -f "$file" ] && [ "$file" != "$EDGE/sites/$PREFIX.caddy" ] || continue
    # Site addresses: unindented lines that open a block, e.g. `a.example.com, b.example.com {`.
    for host in "${hosts[@]}"; do
      if awk -v h="$host" '/^[^ \t#}].*\{[ \t]*$/ { sub(/\{[ \t]*$/, ""); n = split($0, a, /[ ,]+/); for (i = 1; i <= n; i++) if (a[i] == h) found = 1 } END { exit !found }' "$file"; then
        taken="$taken\n  $host is served by $file"
      fi
    done
  done
  for name in $(docker ps --filter "publish=$PG_PORT" --format '{{.Names}}'); do
    [ "$name" = "$PG" ] || taken="$taken\n  port $PG_PORT is held by $name"
  done
  if [ -n "$taken" ]; then
    printf "Not deployed: %s collides with another instance on this server:%b\nGive the Environment %s its own WEB_SUB, API_SUB, AUTH_SUB, MAIL_SUB and PG_PORT (docs/OPERATIONS.md).\n" \
      "$PREFIX" "$taken" "$ENVIRONMENT" >&2
    exit 1
  fi
}

ghcr_login() {
  [ -z "${GHCR_TOKEN:-}" ] && return 0
  printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u "${GHCR_USERNAME:?GHCR_USERNAME is required with GHCR_TOKEN}" --password-stdin
}

caddy_reload() {
  docker exec edge-caddy caddy validate --config /etc/caddy/Caddyfile
  docker exec edge-caddy caddy reload --config /etc/caddy/Caddyfile
}

deploy() {
  check_unique
  install_files
  deployed_now
  write_app_env
  ghcr_login
  edge_up
  pg_up
  # api/web are pre-built images (no `build:` context), so `--build` below only rebuilds
  # migrate's local Dockerfile; it never re-pulls api/web from GHCR. Without this explicit
  # pull, `up` reuses whatever is cached under the same tag and runs stale code.
  "${COMPOSE[@]}" pull api web
  carry_documents_out
  # The migrations first, while the running API still serves: a plain `up` stops the old API, then runs
  # migrate, then starts the new one, so people waited through Liquibase too. A failed migration now stops the
  # deploy with the old version still up. A changeset the running version can't live with for those seconds (a
  # dropped or renamed column) goes over two deploys (docs/dev/ENVIRONMENTS.md).
  "${COMPOSE[@]}" up --build --no-deps --exit-code-from migrate migrate
  # Then everything else, without migrate: `up` would start its container once more and hold the new API back.
  local services
  services="$("${COMPOSE[@]}" config --services | grep -vx migrate | tr '\n' ' ')"
  # shellcheck disable=SC2086 # one word per service
  "${COMPOSE[@]}" up -d --remove-orphans --no-deps $services
  sso_prune
  carry_documents_in
  caddy_reload
  ensure_operator
  demo_reset_timer
  prune_images
}

# Documents used to live inside the API container (no volume), so each deploy lost them. The first deploy
# with the documents_data volume copies what the running container still holds into it; once the volume is
# in place this does nothing.
DOCS_PATH=/app/apps/api/data/documents
carry_documents_out() {
  rm -rf "$ROOT/documents-carry"
  docker inspect "$PREFIX-api" >/dev/null 2>&1 || return 0
  if docker inspect -f '{{range .Mounts}}{{.Destination}} {{end}}' "$PREFIX-api" | grep -q "$DOCS_PATH"; then return 0; fi
  if docker cp "$PREFIX-api:$DOCS_PATH" "$ROOT/documents-carry" 2>/dev/null; then
    echo "Carrying $(find "$ROOT/documents-carry" -type f | wc -l | tr -d ' ') document file(s) into the new documents volume"
  fi
}
carry_documents_in() {
  [ -d "$ROOT/documents-carry" ] || return 0
  docker cp "$ROOT/documents-carry/." "$PREFIX-api:$DOCS_PATH/"
  rm -rf "$ROOT/documents-carry"
}


# Loads seed.sql, then each plugin's seed (infra/postgres/seeds/plugins/<id>.sql, staged by the
# workflow), in one transaction. It is additive (fixed keys, ON CONFLICT DO NOTHING), so running it
# on a populated database only adds the demo rows that are missing.
load_seed() {
  local stamp; stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  local files=("$ROOT/infra/postgres/seeds/seed.sql")
  local plugin
  # In the plugins' order (ORDER, written by `plugins.mjs stage-seeds`: a plugin after those it requires), else by name.
  if [ -f "$ROOT/infra/postgres/seeds/plugins/ORDER" ]; then
    local id
    while IFS= read -r id; do
      [ -n "$id" ] && [ -f "$ROOT/infra/postgres/seeds/plugins/$id.sql" ] && files+=("$ROOT/infra/postgres/seeds/plugins/$id.sql")
    done < "$ROOT/infra/postgres/seeds/plugins/ORDER"
  else
    for plugin in "$ROOT"/infra/postgres/seeds/plugins/*.sql; do
      [ -f "$plugin" ] && files+=("$plugin")
    done
  fi
  local args=() copied=() f target
  for f in "${files[@]}"; do
    target="/tmp/$PREFIX-seed-$stamp-$(basename "$f")"
    docker cp "$f" "$PG:$target"
    copied+=("$target")
    args+=(-f "$target")
  done
  docker exec "$PG" psql -U worktime -d worktime --no-psqlrc --set=ON_ERROR_STOP=1 --single-transaction "${args[@]}"
  docker exec "$PG" rm -f "${copied[@]}"
}

# The instance's own operator account (OPERATOR_EMAIL, default admin@admin.local) with the password of
# the GitHub Environment secret OPERATOR_PASSWORD: created when missing, its password set, a member of the
# Admin organization (apps/api/src/cli/operator.ts `operators ensure`). After every deploy and reset, the
# public demo included (its published demo logins are no operators), and not without the secret.
# The password reaches the container's environment only (`-e NAME` copies it from here), never a command
# line or the log.
ensure_operator() {
  [ -n "${OPERATOR_PASSWORD:-}" ] || { echo "OPERATOR_PASSWORD is not set: no operator account ensured"; return 0; }
  OPERATOR_PASSWORD="$OPERATOR_PASSWORD" docker exec -e OPERATOR_PASSWORD "$PREFIX-api" \
    node apps/api/dist/cli/operator.js operators ensure "${OPERATOR_EMAIL:-admin@admin.local}"
}

# The roles' grants, the static data lists and the exchange rates of the seed's organizations, from the templates
# (apps/api/src/cli/sync-templates.ts; the API does the same at its start, so a failure here heals with the next one).
sync_templates() {
  docker exec "$PREFIX-api" node apps/api/dist/cli/sync-templates.js || echo "WARNING: syncing the templates failed (the API repeats it at its next start)" >&2
}

# Closes last year for the demo people (Time balances -> Year-end closing), with the API's balance logic,
# which SQL alone can't repeat (apps/api/src/cli/close-demo-years.ts). Needs the API container running.
# Best effort: the demo works without it.
close_demo_years() {
  docker exec "$PREFIX-api" node apps/api/dist/cli/close-demo-years.js || echo "WARNING: closing the demo years failed" >&2
}

# Non-destructive: needs a deployed (migrated) instance; no backup, no restart.
seed() {
  install_files
  docker inspect "$PG" >/dev/null
  load_seed
  sync_templates
  close_demo_years
  echo "Demo data present: $(docker exec "$PG" psql -U worktime -d worktime -Atqc "SELECT count(*) FROM public.users") users."
}

# The product's showcase organizations (docs/dev/PRODUCT.md "Showcase seeds"): only the files of
# infra/postgres/seeds/showcase/, in one transaction, then the templates (the roles' grants). Additive
# like the seed; unlike it, written for production: no known passwords, no deliverable addresses.
showcase() {
  install_files
  docker inspect "$PG" >/dev/null
  local dir="$ROOT/infra/postgres/seeds/showcase" stamp f target args=() copied=()
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  for f in "$dir"/*.sql; do
    [ -f "$f" ] || continue
    target="/tmp/$PREFIX-showcase-$stamp-$(basename "$f")"
    docker cp "$f" "$PG:$target"
    copied+=("$target"); args+=(-f "$target")
  done
  [ "${#args[@]}" -gt 0 ] || { echo "The product has no showcase seeds (seeds/*.sql): nothing loaded." >&2; exit 1; }
  docker exec "$PG" psql -U worktime -d worktime --no-psqlrc --set=ON_ERROR_STOP=1 --single-transaction "${args[@]}"
  docker exec "$PG" rm -f "${copied[@]}"
  sync_templates
  echo "Showcase loaded: ${#args[@]} file(s)."
}

# The steps of a reset, shared by reset-seed and deploy-reset.

# Keycloak creates its auth schema on first start, which takes a while right after a deploy. Sets
# AUTH_TABLES_BEFORE (a reset never touches that schema; verify_reset checks it). Without Keycloak it only counts.
AUTH_TABLES_BEFORE=""
wait_auth_schema() {
  local i
  for i in $(seq 1 60); do
    AUTH_TABLES_BEFORE="$(docker exec "$PG" psql -U worktime -d worktime -Atqc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'auth'")"
    [ "$SSO_PROVIDER" != keycloak ] && return 0
    [ "$AUTH_TABLES_BEFORE" -gt 0 ] && return 0
    [ "$i" = 1 ] && echo "Waiting for Keycloak to create its auth schema..."
    sleep 5
  done
  echo "Keycloak has not created its auth schema after 5 minutes: see docker logs $PREFIX-keycloak" >&2
  exit 1
}

# Only prod is backed up: RESET_BACKUP=false (GitHub Environment variable, set on demo, preprod and test)
# skips it. Unset means a backup, so a new instance is safe until decided; the newest 10 are kept.
backup_before_reset() {
  if [ "${RESET_BACKUP:-true}" = "false" ]; then
    echo "RESET_BACKUP=false: no backup before this reset"
    return 0
  fi
  local backup_dir backup_file
  backup_dir="$HOME/$PREFIX-db-backups"
  mkdir -p "$backup_dir"
  backup_file="$backup_dir/public-before-reset-$(date -u +%Y%m%dT%H%M%SZ).dump"
  # The schemas a reset drops: everything but Keycloak's `auth` (public and the plugins' own, e.g. cases, hr).
  docker exec "$PG" pg_dump -U worktime -d worktime --exclude-schema=auth --format=custom > "$backup_file"
  test -s "$backup_file"
  echo "Public-schema backup saved to $backup_file"
  ls -1t "$backup_dir"/public-before-reset-*.dump 2>/dev/null | tail -n +11 | xargs -r rm -f --
}

# Stops the API and drops every schema but Keycloak's `auth` and the system ones: public and the plugins' own
# schemas (apensum.dbSchema, e.g. cases, hr), whose changesets run again (Liquibase's history is in public).
# scripts/reset-db.mjs drops the same. Without a backup the documents go as well: their rows are dropped.
drop_schemas() {
  if [ "${RESET_BACKUP:-true}" = "false" ]; then
    docker exec "$PREFIX-api" sh -c "find '$DOCS_PATH' -mindepth 1 -delete" 2>/dev/null || true
  fi
  docker stop "$PREFIX-api" >/dev/null
  docker exec "$PG" psql -U worktime -d worktime -v ON_ERROR_STOP=1 -c "DO \$\$ DECLARE s text; BEGIN FOR s IN SELECT nspname FROM pg_namespace WHERE nspname NOT IN ('public', 'auth', 'information_schema') AND nspname NOT LIKE 'pg\_%' LOOP EXECUTE format('DROP SCHEMA %I CASCADE', s); END LOOP; END \$\$; DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION worktime; GRANT ALL ON SCHEMA public TO public;"
}

# Sanity check, not exact counts (those change whenever seed.sql or the changelog grows): demo users, orgs and
# logins exist, and Keycloak's auth schema was left untouched.
verify_reset() {
  local counts n_users n_orgs n_logins n_changesets n_auth
  counts="$(docker exec "$PG" psql -U worktime -d worktime -Atqc "SELECT (SELECT count(*) FROM public.users), (SELECT count(*) FROM public.organizations), (SELECT count(*) FROM public.users WHERE login ? 'password'), (SELECT count(*) FROM public.databasechangelog), (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'auth')")"
  echo "users|organizations|password logins|changesets|auth tables: $counts"
  IFS='|' read -r n_users n_orgs n_logins n_changesets n_auth <<<"$counts"
  if [ "$n_users" -eq 0 ] || [ "$n_orgs" -eq 0 ] || [ "$n_logins" -eq 0 ] || [ "$n_changesets" -eq 0 ] || [ "$n_auth" != "$AUTH_TABLES_BEFORE" ]; then
    echo "reset verification failed" >&2
    exit 1
  fi
}

reset_seed() {
  install_files
  deployed_before
  write_app_env
  ghcr_login
  reset_steps
}

# The reset itself, on an instance whose files, compose/.env and images are in place.
reset_steps() {
  docker inspect "$PG" >/dev/null
  docker inspect "$PREFIX-api" >/dev/null
  wait_auth_schema
  backup_before_reset
  # Bring the API back even if a later step fails (set -e), so a failed reset never leaves it down.
  trap 'docker start "$PREFIX-api" >/dev/null || true' EXIT
  drop_schemas
  "${COMPOSE[@]}" run --rm --build --no-deps migrate
  load_seed
  verify_reset
  trap - EXIT
  docker start "$PREFIX-api"
  mark_reset
  ensure_operator
  sync_templates
  close_demo_years
}

# When the instance last started over (any reset: by hand, on deploy, on the timer), for the timer to skip one
# that would come right after another.
mark_reset() { date -u +%s > "$ROOT/last-reset"; }

# The demo starts over on a schedule (GitHub Environment variable DEMO_RESET_EVERY_HOURS): an entry in the deploy
# user's crontab (no sudo needed) runs `scheduled-reset` at minute 7 of every hour, which goes on only when the hour in
# UTC is a multiple of DEMO_RESET_EVERY_HOURS (apps/web/src/demoReset.ts warns ahead of the same times), so the
# server's time zone doesn't matter. It uses the files and images the last deploy left, and skips a reset when the
# last one (also one by hand or a deploy-reset) is less than an hour old. What it needs that compose/.env lacks (the
# instance's names, the image tag, the operator's password) is kept in demo-reset.env, readable by the deploy user
# only, like compose/.env. Without the variable a deploy removes the entry; output goes to demo-reset.log.
DEMO_RESET_MINUTE=7
demo_reset_timer() {
  local tag="# $PREFIX-reset" current
  if ! command -v crontab >/dev/null 2>&1; then
    [ -n "${DEMO_RESET_EVERY_HOURS:-}" ] && echo "WARNING: no crontab on this server: the demo reset timer is not installed" >&2
    return 0
  fi
  current="$(crontab -l 2>/dev/null | grep -vF "$tag" || true)"
  # With a pool of demo companies (DEMO_POOL) the instance never starts over as a whole (that would remove the
  # visitors' companies): the timer starts over only the shared demo organizations (scheduled_reset).
  if [ -z "${DEMO_RESET_EVERY_HOURS:-}" ]; then
    if crontab -l 2>/dev/null | grep -qF "$tag"; then printf "%s\n" "$current" | crontab -; fi
    rm -f "$ROOT/demo-reset.env"
    return 0
  fi
  case "$DEMO_RESET_EVERY_HOURS" in 1|2|3|4|6|8|12) ;; *) echo "DEMO_RESET_EVERY_HOURS must divide 24 (1, 2, 3, 4, 6, 8, 12)" >&2; exit 2 ;; esac
  (
    umask 077
    for name in ENVIRONMENT DOMAIN WEB_SUB API_SUB AUTH_SUB PG_PORT SSO_PROVIDER RESET_BACKUP OPERATOR_EMAIL OPERATOR_PASSWORD \
      KEYCLOAK_ADMIN KEYCLOAK_ADMIN_PASSWORD IMAGE_TAG REPO DEMO_RESET_EVERY_HOURS DEMO_POOL; do
      printf "%s=%q\n" "$name" "$(printenv "$name" || true)"
    done > "$ROOT/demo-reset.env"
  )
  { [ -n "$current" ] && printf "%s\n" "$current"
    echo "$DEMO_RESET_MINUTE * * * * /bin/bash -c 'set -a; . $ROOT/demo-reset.env; set +a; exec bash $ROOT/infra/vps/remote.sh scheduled-reset' >> $ROOT/demo-reset.log 2>&1 $tag"
  } | crontab -
  echo "Demo reset timer: every $DEMO_RESET_EVERY_HOURS hours at minute $DEMO_RESET_MINUTE UTC (crontab of $(id -un))"
}

# The timer's reset: the images and files already here (no shipped files, no pull), then the demo data.
scheduled_reset() {
  # Every hour at minute 7: only the hours (UTC) that are a multiple of DEMO_RESET_EVERY_HOURS reset.
  [ $(( 10#$(date -u +%H) % ${DEMO_RESET_EVERY_HOURS:-2} )) -eq 0 ] || return 0
  # The log keeps the last runs only.
  [ -f "$ROOT/demo-reset.log" ] && [ "$(wc -c < "$ROOT/demo-reset.log")" -gt 1000000 ] && tail -c 200000 "$ROOT/demo-reset.log" > "$ROOT/demo-reset.log.tmp" && mv "$ROOT/demo-reset.log.tmp" "$ROOT/demo-reset.log"
  local last=0
  [ -f "$ROOT/last-reset" ] && last="$(cat "$ROOT/last-reset" 2>/dev/null || echo 0)"
  if [ $(( $(date -u +%s) - ${last:-0} )) -lt 3600 ]; then
    echo "Scheduled reset of $ENVIRONMENT skipped: the last reset was less than an hour ago ($(date -u -d "@${last}" +%H:%M 2>/dev/null || echo "$last") UTC)"
    return 0
  fi
  export API_IMAGE="ghcr.io/$REPO/api:$IMAGE_TAG" WEB_IMAGE="ghcr.io/$REPO/web:$IMAGE_TAG"
  if [ -n "${DEMO_POOL:-}" ] && [ "${DEMO_POOL:-0}" != "0" ]; then
    echo "Scheduled reset of the shared demo organizations of $ENVIRONMENT ($IMAGE_TAG) at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    reset_shared
    echo "Scheduled reset of the shared demo organizations of $ENVIRONMENT done at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    return 0
  fi
  echo "Scheduled reset of $ENVIRONMENT ($IMAGE_TAG) at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  reset_steps
  echo "Scheduled reset of $ENVIRONMENT done at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
}

# The shared demo organizations (Acme, Social, the modules' own) start over while the API runs: dropped with their
# people (apps/api/src/cli/demo-company.ts `reset-shared`), then the seed makes them again; the visitors' own demo
# companies stay. The files and images already here, as the timer's full reset.
reset_shared() {
  docker exec "$PREFIX-api" node apps/api/dist/cli/demo-company.js reset-shared
  load_seed
  mark_reset
  sync_templates
  close_demo_years
}

# Removes the demo seed's organizations (Acme, Globx, Social, Assess, Vendo) with their people and the demo accounts
# from an instance that should not have them (production,
# seeded once by mistake: published passwords), after a backup of the database that is always made here; refuses when
# one of their people is in another organization (apps/api/src/cli/demo-company.ts `drop-seed-demo`).
drop_seed_demo() {
  docker inspect "$PREFIX-api" >/dev/null
  local backup_dir backup_file
  backup_dir="$HOME/$PREFIX-db-backups"
  mkdir -p "$backup_dir"
  backup_file="$backup_dir/before-drop-seed-demo-$(date -u +%Y%m%dT%H%M%SZ).dump"
  docker exec "$PG" pg_dump -U worktime -d worktime --exclude-schema=auth --format=custom > "$backup_file"
  test -s "$backup_file"
  echo "Backup saved to $backup_file"
  docker exec "$PREFIX-api" node apps/api/dist/cli/demo-company.js drop-seed-demo --dry-run
  docker exec "$PREFIX-api" node apps/api/dist/cli/demo-company.js drop-seed-demo
}

# Deploy and reset in one go (the demo's way): the new images are pulled while the old instance still runs,
# then the schemas are dropped and the new containers start, so the migrations run once, on the empty
# database, before the API; then the seed. An instance deployed for the first time has nothing to drop.
deploy_reset() {
  check_unique
  install_files
  deployed_now
  write_app_env
  ghcr_login
  edge_up
  pg_up
  "${COMPOSE[@]}" pull api web
  if docker inspect "$PREFIX-api" >/dev/null 2>&1; then
    wait_auth_schema
    backup_before_reset
    drop_schemas
  fi
  "${COMPOSE[@]}" up -d --build --remove-orphans
  sso_prune
  [ -n "$AUTH_TABLES_BEFORE" ] || wait_auth_schema
  load_seed
  verify_reset
  mark_reset
  caddy_reload
  ensure_operator
  sync_templates
  close_demo_years
  demo_reset_timer
  prune_images
}

# Removes this instance: containers, its Postgres and volume, /opt/<prefix>, its Caddy site,
# and its legacy database/role on the old shared edge-pg if that still has them (otherwise the
# next deploy would copy the old data back). A final dump of whatever existed is left in $HOME.
# The shared edge stack (Caddy, Mailpit, Portainer) and other instances are not touched.
destroy() {
  local ts n legacy=0
  ts="$(date -u +%Y%m%dT%H%M%SZ)"
  if docker inspect "$PG" >/dev/null 2>&1; then
    docker exec "$PG" pg_dump -U worktime -d worktime --format=custom > "$HOME/$PREFIX-final-$ts.dump"
    test -s "$HOME/$PREFIX-final-$ts.dump"
    echo "Final dump saved to $HOME/$PREFIX-final-$ts.dump"
  fi
  if docker inspect edge-pg >/dev/null 2>&1 &&
     [ "$(docker exec edge-pg psql -U postgres -Atqc "SELECT 1 FROM pg_database WHERE datname = '$LEGACY_DB'")" = 1 ]; then
    legacy=1
    docker exec edge-pg pg_dump -U postgres -d "$LEGACY_DB" --format=custom > "$HOME/$PREFIX-legacy-final-$ts.dump"
    test -s "$HOME/$PREFIX-legacy-final-$ts.dump"
    echo "Legacy dump saved to $HOME/$PREFIX-legacy-final-$ts.dump"
  fi

  # The site goes first, so whatever fails below leaves no route to a removed instance.
  rm -f "$EDGE/sites/$PREFIX.caddy" "$EDGE/sites/$PREFIX.ask"
  if docker inspect edge-caddy >/dev/null 2>&1; then caddy_reload; fi
  # A demo's reset timer (demo_reset_timer) would otherwise go on starting a script that is gone.
  if command -v crontab >/dev/null 2>&1 && crontab -l 2>/dev/null | grep -qF "# $PREFIX-reset"; then
    { crontab -l 2>/dev/null | grep -vF "# $PREFIX-reset" || true; } | crontab -
  fi

  # By the Compose project's label (an exact match), not `compose down`: that needs the compose file and
  # every variable in it (API_IMAGE, ...), which destroy has no use for and a half-removed instance lacks.
  local project="label=com.docker.compose.project=$PREFIX"
  docker ps -aq --filter "$project" | xargs -r docker rm -f -v >/dev/null
  for n in web api dex keycloak mailpit pg; do docker rm -f "$PREFIX-$n" >/dev/null 2>&1 || true; done
  docker volume ls -q --filter "$project" | xargs -r docker volume rm >/dev/null
  docker volume rm "${PREFIX}_pg_data" "${PREFIX}_mailpit_data" "${PREFIX}_documents_data" "${PREFIX}_dex_data" >/dev/null 2>&1 || true
  docker network ls -q --filter "$project" | xargs -r docker network rm >/dev/null
  if [ "$legacy" = 1 ]; then
    docker exec edge-pg psql -U postgres -v ON_ERROR_STOP=1 \
      -c "DROP DATABASE IF EXISTS \"$LEGACY_DB\" WITH (FORCE)" -c "DROP ROLE IF EXISTS \"$LEGACY_DB\""
  fi
  # /opt is root's: the deploy user can empty its directory there, removing it takes sudo (as own_dir).
  if ! rm -rf "$ROOT" 2>/dev/null; then
    if [ -n "$(ls -A "$ROOT")" ]; then
      echo "Cannot empty $ROOT: run on the server: sudo rm -rf $ROOT" >&2
      exit 1
    fi
    sudo -n rmdir "$ROOT" 2>/dev/null || echo "Left the empty $ROOT (no sudo); a deploy reuses it."
  fi
  echo "Instance $PREFIX removed."
}

# One job at a time on this server: every instance's deploys and resets, the website and the demo's scheduled reset
# share the edge Caddy and /opt/edge. GitHub no longer queues them in one group (a newer waiting run there cancels
# an older one), so the server does: the next waits for the lock, at most 20 minutes.
if command -v flock >/dev/null 2>&1; then
  exec 9>>/tmp/apensum-server.lock
  if ! flock -w 1200 9; then echo "Another job on this server held the lock for 20 minutes; not run." >&2; exit 1; fi
else
  echo "flock not found: running without the server lock." >&2
fi

case "${1:-}" in
  destroy) destroy ;;
  portainer) portainer_up ;;
  portainer-remove) portainer_remove ;;
  routing) osrm_up ;;
  routing-remove) osrm_remove ;;
  deploy) deploy ;;
  seed) seed ;;
  showcase) showcase ;;
  drop-seed-demo) drop_seed_demo ;;
  reset-seed) reset_seed ;;
  scheduled-reset) scheduled_reset ;;
  deploy-reset) deploy_reset ;;
  *) echo "usage: remote.sh deploy|seed|showcase|drop-seed-demo|reset-seed|deploy-reset|scheduled-reset|destroy|portainer|portainer-remove|routing|routing-remove" >&2; exit 2 ;;
esac
