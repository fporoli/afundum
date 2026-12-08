# Whether the edge may fetch a certificate for a website host of this instance (worktime3-sites.caddy.tpl): imported
# into the edge Caddyfile's ask server, which Caddy asks before every on-demand certificate. A host one label below
# this instance's SITES_DOMAIN goes to its API (`public/site-ask`: 200 for a published website); others fall through
# to the next instance's file, and at the end to a 404.
@ask___PREFIX_ID__ expression `{query.domain}.matches("^[a-z0-9-]+[.]__SITES_RE__$")`
handle @ask___PREFIX_ID__ {
  rewrite * /api/v1/public/site-ask?domain={query.domain}
  reverse_proxy __PREFIX__-api:8000
}
