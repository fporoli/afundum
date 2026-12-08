# The organizations' websites of one instance (module "website", apps/api/src/public-site.controller.ts), appended to
# its site file by infra/vps/remote.sh when the instance has SITES_DOMAIN: every <name>.__SITES_DOMAIN__ goes to the
# instance's API, which answers only for a published website. Certificates are fetched on demand, the first time a
# host is asked for, and only for the hosts the API confirms (the edge Caddyfile's ask server and the .ask file).
# A website has no script: its own CSP comes from the API; it may be framed by nobody.
*.__SITES_DOMAIN__ {
  tls {
    on_demand
  }
  header {
    Strict-Transport-Security "max-age=31536000"
    X-Content-Type-Options "nosniff"
    -Server
  }
  rewrite * /api/v1/public/site{uri}
  reverse_proxy __PREFIX__-api:8000 {
    # Paths on the site start at its root (the API builds its links so).
    header_up X-Site-Root /
  }
}
