#!/usr/bin/env bash
# Runs ON the VPS, sent over SSH by .github/workflows/backup.yml (`ssh vps "bash -s -- <args>" < backup.sh`).
# Nothing unencrypted leaves the server: the dump and the documents are encrypted with the backup's age
# public key while they are read, and only the ciphertext goes to stdout. The private key comes to the
# server only for `verify` and `restore`, as a file in the work folder, removed when the script ends.
#
#   backup.sh <env> dump <age-recipient>        the whole database (pg_dump, custom format), encrypted, to stdout
#   backup.sh <env> documents <age-recipient>   the documents volume (tar), encrypted, to stdout
#   backup.sh <env> verify <dir>                restores <dir>/db.dump.age into a scratch database, checks it,
#                                               drops it, and reads <dir>/documents.tar.age through (key: <dir>/key)
#   backup.sh <env> restore <dir>               replaces the instance's database and documents with the backup;
#                                               the database before it is kept as worktime_before_<time>, the
#                                               documents as a tar in ~/<product>-<env>-db-backups
#   backup.sh <env> orgs <age-recipient>        each organization's own backup (below), as a tar of
#                                               <organization id>/<part>.age to stdout
#   backup.sh <env> orgverify <dir>             restores the organization backup <dir>/org.tar into a scratch
#                                               database, checks it and drops it (key: <dir>/key)
#   backup.sh <env> orgload <dir>               loads it beside the instance's database as worktime_org_<id's first 8>,
#                                               migrated to the deployed version, until ORG_DAYS (default 7) from now
#   backup.sh <env> orgcopy <dir>               on a copy of an instance only: replaces its database and documents
#                                               with this one organization (migrated, its passwords and SSO links
#                                               removed, instance_settings copy.org naming it), the earlier ones
#                                               dropped; a cron entry empties it after ORG_DAYS (<dir>/backup.sh)
#   backup.sh <env> orgexpire <now|all>         drops the loaded organizations and empties the copy whose time is up
#                                               (all: every one now); hourly from the backups and the cron entry
# ORG_STAMP names the backup's stamp for orgload and orgcopy.
#
# An organization's backup holds only its rows: pg_dump runs as the role app_tenant with app.org_id set, so
# Row-Level Security (docs/dev/ACCESS.md) shows it nothing else, and a new table is in it by itself (CI fails a
# table with organization_id without RLS). Tables without RLS: Liquibase's and permissions whole (reference
# data), organizations and those with organization_id (the history until 175) only the organization's rows,
# copied apart; the others not at all. The end-to-end encrypted data comes along as ciphertext with its wrapped
# keys (docs/dev/BACKUP.md "The line"). Its parts, each encrypted on its own, so nothing plain touches the disk:
#   manifest.age            format, organization, changesets, PostgreSQL version
#   db.dump.age             pg_dump, custom format, schema and the rows RLS shows (Keycloak's auth schema left out)
#   copy.<table>.age        COPY of a table without RLS: the organization's rows
#   documents.tar.age       the documents volume's folder <organization id> (encrypted at rest as they are)
# PG_CONTAINER (the database's container) and ORG_DOCUMENTS=none (no documents volume) are for the CI and local
# tests; the instances use neither.
# Logs go to stderr (stdout is the backup); they are public in the workflow run, so they hold no data.
set -euo pipefail

slug="$(printf '%s' "${1:?environment required}" | tr 'A-Z' 'a-z' | tr -c 'a-z0-9\n' '-' | sed 's/-*$//')"
action="${2:?action required}"
arg="${3:?argument required}"
# PRODUCT_SLUG: the product's (scripts/product.sh), set by backup.yml.
PREFIX="${PRODUCT_SLUG:?PRODUCT_SLUG not set (backup.yml sets it)}-$slug"
PG="${PG_CONTAINER:-$PREFIX-pg}"
DOCS_VOLUME="${PREFIX}_documents_data"
HELPER=alpine:3.20   # reads and writes the documents volume, whether the API runs or not

log() { echo "$*" >&2; }

ensure_age() {
  command -v age >/dev/null && return 0
  log "Installing age..."
  # Not from stdin: that is this script (ssh ... "bash -s" < backup.sh).
  if ! { sudo -n apt-get update -qq && sudo -n apt-get install -y -qq age; } </dev/null >&2; then
    log "age is missing and cannot be installed without a password: run once on the server: sudo apt-get install age"
    exit 1
  fi
}

psql_admin() { docker exec -e PGOPTIONS=--client-min-messages=warning "$PG" psql -U worktime -d postgres -v ON_ERROR_STOP=1 -Atq "$@"; }

# Restores the dump into a new database $1 (dropped first if a failed run left it).
restore_into() {
  local db="$1" dir="$2"
  psql_admin -c "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" -c "CREATE DATABASE \"$db\" OWNER worktime"
  age -d -i "$dir/key" "$dir/db.dump.age" | docker exec -i "$PG" pg_restore -U worktime -d "$db" --exit-on-error
  local counts
  counts="$(docker exec "$PG" psql -U worktime -d "$db" -Atqc "SELECT (SELECT count(*) FROM public.users), (SELECT count(*) FROM public.organizations), (SELECT count(*) FROM public.databasechangelog)")"
  IFS='|' read -r users orgs changesets <<<"$counts"
  # A new instance may have no one yet: the schema (Liquibase's history) is what must be there.
  if [ "$changesets" -eq 0 ]; then
    log "The restored database has no schema."
    exit 1
  fi
  log "Database restored and readable ($changesets changesets; users: $([ "$users" -gt 0 ] && echo yes || echo none), organizations: $([ "$orgs" -gt 0 ] && echo yes || echo none))."
}

# Tables without RLS (schema.table, one a line), outside auth and the catalogs.
tables_without_rls() {
  psql_db worktime -c "SELECT n.nspname || '.' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p') AND NOT c.relrowsecurity AND n.nspname NOT IN ('auth', 'information_schema') AND n.nspname NOT LIKE 'pg\_%'
    ORDER BY 1"
}
# Kept whole in an organization's backup: reference data, no organization's.
ORG_WHOLE=" public.databasechangelog public.databasechangeloglock public.permissions "
# No -i: over SSH this script is bash's stdin, which docker exec -i would read. psql_in feeds a COPY ... FROM STDIN.
psql_db() { local db="$1"; shift; docker exec -e PGOPTIONS=--client-min-messages=warning "$PG" psql -U worktime -d "$db" -v ON_ERROR_STOP=1 -Atq "$@"; }
# The column an organization's rows of a table without RLS are found by: id for organizations, else organization_id; none = left out.
org_column() {
  [ "$1" = public.organizations ] && { echo id; return; }
  psql_db worktime -c "SELECT 'organization_id' FROM information_schema.columns WHERE table_schema || '.' || table_name = '$1' AND column_name = 'organization_id'"
}
# A table's columns for COPY, without generated ones, quoted.
copy_columns() {
  psql_db "$1" -c "SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) FROM pg_attribute
    WHERE attrelid = '$2'::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = ''"
}
psql_in() { local db="$1"; shift; docker exec -i -e PGOPTIONS=--client-min-messages=warning "$PG" psql -U worktime -d "$db" -v ON_ERROR_STOP=1 -Atq "$@"; }
is_uuid() { [[ "$1" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]]; }

# Restores the organization backup <dir>/org.tar (key <dir>/key) into a new database $1. Its rows may point at
# rows outside it (an operator who created the organization, a person of another one): those foreign keys are
# added NOT VALID, so they hold for what is written later, and RESTORED_OUTSIDE counts the ones that point out.
# Sets RESTORED_ORG. The dump goes into the database's container as a file: pg_restore stops reading a pipe
# once it has its section, which would break the pipe.
restore_org_into() {
  local db="$1" dir="$2" t f c n=0
  mkdir -p "$dir/parts"
  tar x -C "$dir/parts" -f "$dir/org.tar"
  RESTORED_ORG="$(age -d -i "$dir/key" "$dir/parts/manifest.age" | sed -n 's/^organization //p')"
  is_uuid "$RESTORED_ORG" || { log "The manifest names no organization."; exit 1; }
  psql_admin -c "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" -c "CREATE DATABASE \"$db\" OWNER worktime"
  age -d -i "$dir/key" "$dir/parts/db.dump.age" | docker exec -i "$PG" sh -c "umask 077 && cat > /tmp/$db.dump"
  docker exec "$PG" sh -c "pg_restore -l /tmp/$db.dump | grep -v ' FK CONSTRAINT ' > /tmp/$db.list; pg_restore -l /tmp/$db.dump | grep ' FK CONSTRAINT ' > /tmp/$db.fk || true"
  docker exec "$PG" pg_restore -U worktime -d "$db" --exit-on-error --section=pre-data --section=data /tmp/$db.dump
  # The organization's rows of the tables without RLS, before the constraints that need them.
  for f in "$dir"/parts/copy.*.age; do
    [ -e "$f" ] || continue
    t="$(basename "$f" .age)"; t="${t#copy.}"
    # The end marker: docker exec -i does not pass on the end of an empty input, and psql would wait for it.
    { age -d -i "$dir/key" "$f"; printf '\\.\n'; } | psql_in "$db" -c "COPY $t ($(copy_columns "$db" "$t")) FROM STDIN"
  done
  docker exec "$PG" pg_restore -U worktime -d "$db" --exit-on-error --section=post-data -L /tmp/$db.list /tmp/$db.dump
  docker exec "$PG" pg_restore -f - -L /tmp/$db.fk /tmp/$db.dump | sed -E '/FOREIGN KEY/ s/;$/ NOT VALID;/' | psql_in "$db" >/dev/null
  docker exec "$PG" rm -f /tmp/$db.dump /tmp/$db.list /tmp/$db.fk
  for c in $(psql_db "$db" -c "SELECT conrelid::regclass || '|' || quote_ident(conname) FROM pg_constraint WHERE contype = 'f' AND NOT convalidated"); do
    psql_db "$db" -c "ALTER TABLE ${c%%|*} VALIDATE CONSTRAINT ${c#*|}" >/dev/null 2>&1 || n=$((n + 1))
  done
  RESTORED_OUTSIDE=$n
}

# The instance's Compose, as remote.sh runs it, with the images of the running containers.
compose() {
  local root="/opt/$PREFIX"
  API_IMAGE="$(docker inspect -f '{{.Config.Image}}' "$PREFIX-api")" WEB_IMAGE="$(docker inspect -f '{{.Config.Image}}' "$PREFIX-web")" \
    docker compose -p "$PREFIX" -f "$root/compose/docker-compose.vps.yml" "$@"
}
# Migrates database $1 to the deployed version: the instance's migrate image (Liquibase, the core's and the plugins'
# changesets) pointed at it.
migrate_db() {
  local pw
  pw="$(docker exec "$PG" printenv POSTGRES_PASSWORD)"
  compose run --rm --no-deps -T migrate --changelog-file=db.changelog-master.xml \
    --url="jdbc:postgresql://$PG:5432/$1" --username=worktime --password="$pw" update >&2
  log "Migrated to the deployed version."
}
org_until() { date -u -d "+${ORG_DAYS:-7} days" +%Y-%m-%dT%H:%M:%SZ; }
org_stamp() { [[ "${ORG_STAMP:-}" =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || { log "ORG_STAMP is not a stamp."; exit 2; }; echo "$ORG_STAMP"; }
[[ "${ORG_DAYS:-7}" =~ ^[1-9][0-9]?$ ]] || { log "ORG_DAYS must be 1 to 99."; exit 2; }

case "$action" in
  orgs)
    [[ "$arg" =~ ^age1[0-9a-z]+$ ]] || { log "not an age public key"; exit 2; }
    ensure_age
    work="$(mktemp -d)"
    trap 'rm -rf "$work"' EXIT
    excluded=() copied=()
    while read -r t; do
      [ -n "$t" ] || continue
      case "$ORG_WHOLE" in *" $t "*) continue ;; esac
      excluded+=("--exclude-table-data=$t")
      [ -n "$(org_column "$t")" ] && copied+=("$t")
    done < <(tables_without_rls)
    changesets="$(psql_db worktime -c "SELECT count(*) || ' ' || coalesce((SELECT id FROM databasechangelog ORDER BY orderexecuted DESC LIMIT 1), '') FROM databasechangelog")"
    pgversion="$(psql_db worktime -c "SHOW server_version_num")"
    n=0
    for org in $(psql_db worktime -c "SELECT id FROM public.organizations ORDER BY id"); do
      is_uuid "$org" || { log "An organization id is not a uuid."; exit 1; }
      out="$work/$org"
      mkdir "$out"
      printf 'format org-backup 1\norganization %s\nchangesets %s\npostgres %s\n' "$org" "$changesets" "$pgversion" | age -r "$arg" > "$out/manifest.age"
      docker exec -e PGOPTIONS="-c app.org_id=$org" "$PG" pg_dump -U worktime -d worktime --format=custom \
        --role=app_tenant --enable-row-security --exclude-schema=auth "${excluded[@]}" | age -r "$arg" > "$out/db.dump.age"
      for t in "${copied[@]}"; do
        col="$(org_column "$t")"
        psql_db worktime -c "COPY (SELECT $(copy_columns worktime "$t") FROM $t WHERE $col = '$org') TO STDOUT" | age -r "$arg" > "$out/copy.$t.age"
      done
      if [ "${ORG_DOCUMENTS:-volume}" != none ]; then
        docker run --rm -v "$DOCS_VOLUME:/d:ro" "$HELPER" sh -c "mkdir -p /tmp/e; if [ -d /d/$org ]; then tar c -C /d/$org .; else tar c -C /tmp/e .; fi" | age -r "$arg" > "$out/documents.tar.age"
      fi
      n=$((n + 1))
    done
    log "Organizations backed up: $n."
    tar c -C "$work" .
    ;;
  orgload)
    ensure_age
    stamp="$(org_stamp)"
    trap 'rm -rf "$arg"; docker exec "$PG" sh -c "rm -f /tmp/worktime_org_*.dump /tmp/worktime_org_*.list /tmp/worktime_org_*.fk" || true' EXIT
    org="$(age -d -i "$arg/key" <(tar xOf "$arg/org.tar" ./manifest.age) | sed -n 's/^organization //p')"
    is_uuid "$org" || { log "The manifest names no organization."; exit 1; }
    db="worktime_org_${org:0:8}"
    restore_org_into "$db" "$arg"
    migrate_db "$db"
    until="$(org_until)"
    psql_admin -c "COMMENT ON DATABASE \"$db\" IS 'org-backup $org $stamp until $until'"
    log "Organization loaded beside the instance as $db (backup $stamp) until $until."
    ;;
  orgcopy)
    ensure_age
    stamp="$(org_stamp)"
    [ -s "$arg/backup.sh" ] || { log "orgcopy needs $arg/backup.sh (for the cron entry)."; exit 2; }
    restoring=worktime_restoring
    trap 'rm -rf "$arg"; docker exec "$PG" rm -f /tmp/$restoring.dump /tmp/$restoring.list /tmp/$restoring.fk || true' EXIT
    restore_org_into "$restoring" "$arg"
    org="$RESTORED_ORG"
    migrate_db "$restoring"
    until="$(org_until)"
    # Nobody signs in with the passwords or SSO links of then: only with a ticket from the source (backup-copy.ts).
    psql_db "$restoring" -c "UPDATE public.users SET login = login - 'password' - 'sso'" \
      -c "DELETE FROM public.user_two_factor" \
      -c "INSERT INTO public.instance_settings (key, \"values\") VALUES ('copy.org', jsonb_build_object('organization', '$org', 'stamp', '$stamp', 'until', '$until')) ON CONFLICT (key) DO UPDATE SET \"values\" = EXCLUDED.\"values\""
    docker stop "$PREFIX-api" >/dev/null
    docker stop "$PREFIX-keycloak" >/dev/null 2>&1 || true
    trap 'rm -rf "$arg"; docker start "$PREFIX-keycloak" >/dev/null 2>&1 || true; docker start "$PREFIX-api" >/dev/null || true' EXIT
    psql_admin -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'worktime' AND pid <> pg_backend_pid()" >/dev/null
    # What the copy held before (every organization's, also the databases restore kept) does not stay beside it.
    psql_admin -c "DROP DATABASE IF EXISTS worktime_dropping WITH (FORCE)" -c "ALTER DATABASE worktime RENAME TO worktime_dropping" \
      -c "ALTER DATABASE $restoring RENAME TO worktime" -c "DROP DATABASE worktime_dropping WITH (FORCE)"
    for old in $(psql_admin -c "SELECT datname FROM pg_database WHERE datname LIKE 'worktime\\_before\\_%'"); do
      psql_admin -c "DROP DATABASE \"$old\" WITH (FORCE)"
    done
    rm -f "$HOME/$PREFIX-db-backups"/documents-before-restore-*.tar
    docker run --rm -v "$DOCS_VOLUME:/d" "$HELPER" sh -c 'find /d -mindepth 1 -delete'
    if [ -e "$arg/parts/documents.tar.age" ]; then
      age -d -i "$arg/key" "$arg/parts/documents.tar.age" | docker run --rm -i -v "$DOCS_VOLUME:/d" "$HELPER" sh -c "mkdir -p /d/$org && tar x -C /d/$org"
    fi
    # Emptied when its time is up, by this script from the deploy user's crontab.
    install -m 700 "$arg/backup.sh" "$HOME/$PREFIX-backup.sh"
    { crontab -l 2>/dev/null | grep -v "$PREFIX-backup.sh" || true
      echo "*/15 * * * * PRODUCT_SLUG=$PRODUCT_SLUG bash $HOME/$PREFIX-backup.sh $slug orgexpire now >> $HOME/$PREFIX-orgexpire.log 2>&1"
    } | crontab -
    log "The copy holds this one organization now (backup $stamp), until $until."
    ;;
  orgexpire)
    [[ "$arg" =~ ^(now|all)$ ]] || { log "orgexpire takes now or all."; exit 2; }
    nowsec="$(date -u +%s)"
    up() { [ "$arg" = all ] || [ "$(date -u -d "$1" +%s 2>/dev/null || echo 0)" -le "$nowsec" ]; }
    for db in $(psql_admin -c "SELECT datname FROM pg_database WHERE datname LIKE 'worktime\\_org\\_%' AND datname <> 'worktime_org_check'"); do
      until="$(psql_admin -c "SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = '$db'" | sed -n 's/.* until //p')"
      if up "$until"; then psql_admin -c "DROP DATABASE \"$db\" WITH (FORCE)"; log "Loaded organization $db dropped."; fi
    done
    until="$(psql_db worktime -c "SELECT \"values\"->>'until' FROM public.instance_settings WHERE key = 'copy.org'" 2>/dev/null || true)"
    if [ -n "$until" ] && up "$until"; then
      docker stop "$PREFIX-api" >/dev/null 2>&1 || true
      docker stop "$PREFIX-keycloak" >/dev/null 2>&1 || true
      psql_admin -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'worktime' AND pid <> pg_backend_pid()" >/dev/null
      psql_admin -c "DROP DATABASE worktime WITH (FORCE)" -c "CREATE DATABASE worktime OWNER worktime"
      docker run --rm -v "$DOCS_VOLUME:/d" "$HELPER" sh -c 'find /d -mindepth 1 -delete'
      { crontab -l 2>/dev/null | grep -v "$PREFIX-backup.sh" || true; } | crontab -
      log "The copy's time is up: its database and documents are emptied, its API stays stopped (instance:copy refresh or org fills it again)."
    fi
    ;;
  orgverify)
    ensure_age
    check=worktime_org_check
    trap 'rm -rf "$arg"; docker exec "$PG" rm -f /tmp/$check.dump /tmp/$check.list /tmp/$check.fk; psql_admin -c "DROP DATABASE IF EXISTS $check WITH (FORCE)" >/dev/null 2>&1 || true' EXIT
    restore_org_into "$check" "$arg"
    org="$RESTORED_ORG"
    counts="$(psql_db "$check" -c "SELECT (SELECT count(*) FROM public.organizations), (SELECT count(*) FROM public.organizations WHERE id = '$org'), (SELECT count(*) FROM public.databasechangelog), (SELECT count(DISTINCT organization_id) FROM public.users WHERE organization_id IS NOT NULL AND organization_id <> '$org')")"
    IFS='|' read -r orgs own changesets others <<<"$counts"
    [ "$orgs" = 1 ] && [ "$own" = 1 ] || { log "The restored organization backup does not hold exactly its organization."; exit 1; }
    [ "$changesets" -gt 0 ] || { log "The restored organization backup has no schema."; exit 1; }
    [ "$others" = 0 ] || { log "The restored organization backup holds another organization's people."; exit 1; }
    if [ -e "$arg/parts/documents.tar.age" ]; then age -d -i "$arg/key" "$arg/parts/documents.tar.age" | tar t >/dev/null; fi
    log "Organization backup restored and readable ($changesets changesets, its organization only, $RESTORED_OUTSIDE references to rows outside it)."
    ;;
  dump)
    [[ "$arg" =~ ^age1[0-9a-z]+$ ]] || { log "not an age public key"; exit 2; }
    ensure_age
    docker exec "$PG" pg_dump -U worktime -d worktime --format=custom | age -r "$arg"
    ;;
  documents)
    [[ "$arg" =~ ^age1[0-9a-z]+$ ]] || { log "not an age public key"; exit 2; }
    ensure_age
    docker volume inspect "$DOCS_VOLUME" >/dev/null
    docker run --rm -v "$DOCS_VOLUME:/d:ro" "$HELPER" tar c -C /d . | age -r "$arg"
    ;;
  verify)
    ensure_age
    trap 'rm -rf "$arg"; psql_admin -c "DROP DATABASE IF EXISTS worktime_restore_check WITH (FORCE)" >/dev/null 2>&1 || true' EXIT
    restore_into worktime_restore_check "$arg"
    files="$(age -d -i "$arg/key" "$arg/documents.tar.age" | tar t | awk '!/\/$/ { n++ } END { print n + 0 }')"
    log "Documents archive readable ($files files)."
    ;;
  restore)
    ensure_age
    trap 'rm -rf "$arg"' EXIT
    stamp="$(date -u +%Y%m%dT%H%M%SZ)"
    # Restored next to the live database first, so a broken backup never replaces it.
    restore_into worktime_restoring "$arg"
    age -d -i "$arg/key" "$arg/documents.tar.age" | tar t >/dev/null

    keep="$HOME/$PREFIX-db-backups"
    mkdir -p "$keep"
    docker run --rm -v "$DOCS_VOLUME:/d:ro" "$HELPER" tar c -C /d . > "$keep/documents-before-restore-$stamp.tar"
    log "Documents before the restore saved to $keep/documents-before-restore-$stamp.tar"

    # Keycloak runs only with SSO_PROVIDER=keycloak (remote.sh removes its container otherwise).
    docker stop "$PREFIX-api" >/dev/null
    docker stop "$PREFIX-keycloak" >/dev/null 2>&1 || true
    trap 'rm -rf "$arg"; docker start "$PREFIX-keycloak" >/dev/null 2>&1 || true; docker start "$PREFIX-api" >/dev/null || true' EXIT
    # The previous database stays as worktime_before_<time> (older ones of those are dropped).
    for old in $(psql_admin -c "SELECT datname FROM pg_database WHERE datname LIKE 'worktime\_before\_%'"); do
      psql_admin -c "DROP DATABASE \"$old\" WITH (FORCE)"
    done
    psql_admin -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'worktime' AND pid <> pg_backend_pid()" >/dev/null
    psql_admin -c "ALTER DATABASE worktime RENAME TO \"worktime_before_$stamp\"" -c "ALTER DATABASE worktime_restoring RENAME TO worktime"
    log "Database replaced; the one before is kept as worktime_before_$stamp."

    docker run --rm -v "$DOCS_VOLUME:/d" "$HELPER" sh -c 'find /d -mindepth 1 -delete'
    age -d -i "$arg/key" "$arg/documents.tar.age" | docker run --rm -i -v "$DOCS_VOLUME:/d" "$HELPER" tar x -C /d
    log "Documents replaced."
    ;;
  *) log "usage: backup.sh <env> dump|documents|orgs <age-recipient> | verify|restore|orgverify|orgload|orgcopy <dir> | orgexpire now|all"; exit 2 ;;
esac
