# Liquibase's official image ships without a JDBC driver (licensing/size) —
# this adds the Postgres one so `docker compose` can run migrations with no
# extra host setup. Pin both versions explicitly; bump deliberately (PG_JDBC with its sha256).
FROM liquibase/liquibase:5.0.4

# -f: an HTTP error fails the build instead of saving an error page as the jar (which Liquibase
# then reports as "Cannot find database driver" on every run, since the broken layer stays cached).
# Maven Central often refuses CI runners (403/429), so each source is retried on any error and
# the next is tried when it keeps failing; whichever answers, the checksum pins exactly this file.
ARG PG_JDBC=42.7.4
ARG PG_JDBC_SHA256=188976721ead8e8627eb6d8389d500dccc0c9bebd885268a3047180274a6031e
RUN jar=/liquibase/lib/postgresql.jar; path=org/postgresql/postgresql/$PG_JDBC/postgresql-$PG_JDBC.jar; \
    for url in https://repo1.maven.org/maven2/$path \
               https://maven-central.storage-download.googleapis.com/maven2/$path \
               https://jdbc.postgresql.org/download/postgresql-$PG_JDBC.jar; do \
      if curl -fsSL --retry 4 --retry-all-errors --retry-delay 3 --connect-timeout 20 -o "$jar" "$url" \
         && echo "$PG_JDBC_SHA256  $jar" | sha256sum -c -; then exit 0; fi; \
      echo "postgresql.jar: $url failed, trying the next source" >&2; rm -f "$jar"; \
    done; \
    echo "postgresql.jar: no source delivered the driver" >&2; exit 1

# Bake the changelogs in so the image also works where nothing can be mounted from the repo
# (Azure Container Apps job). Compose and migrate.mjs still mount ./changelog over this copy.
COPY changelog /liquibase/changelog

# Plugin changelogs (plugins/<id>/changelog), copied here by `node scripts/plugins.mjs stage-changelogs`
# before an image build that has to carry them (Azure, VPS); compose and migrate.mjs mount the
# repository's plugins/ over it. apensum-migrate.sh runs the core's changelog, then each plugin's.
COPY plugins /liquibase/plugins
COPY --chmod=755 apensum-migrate.sh /liquibase/apensum-migrate.sh
ENTRYPOINT ["/liquibase/apensum-migrate.sh"]
