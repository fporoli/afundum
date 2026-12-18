# The organizations' websites at their own domains (`www.<their domain>`, docs/dev/FEATURES.md "Website", "Own
# domain"), appended to the instance's site file by infra/vps/remote.sh when the instance has SITES_OWN_DOMAINS=on:
# every host no other site block of the edge names goes to this instance's API. Only one instance on a server may
# have it (remote.sh refuses a second). Certificates on demand, only for a domain the API has verified by DNS (the
# ask server: the matcherless handle in the instance's .ask file, after every other instance's).
https:// {
  tls {
    on_demand
  }
  header {
    Strict-Transport-Security "max-age=31536000"
    X-Content-Type-Options "nosniff"
    -Server
  }
  # The members' page (MEMBERS_PATHS in packages/shared/src/website.ts): the app's public page (apps/web/public.html)
  # with its files, from the web container; it runs the app's script and calls the API (only its public paths answer
  # another origin, cors.ts). Every other path is the site, drawn by the API.
  @members path /mitglieder /mitglieder/ /membres /membres/ /soci /soci/ /members /members/
  handle @members {
    header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://__API_HOST__; font-src 'self' data:; connect-src 'self' https://__API_HOST__; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'"
    header Referrer-Policy "strict-origin-when-cross-origin"
    rewrite * /public.html
    reverse_proxy __PREFIX__-web:80
  }
  handle /assets/* {
    reverse_proxy __PREFIX__-web:80
  }
  handle {
    rewrite * /api/v1/public/site{uri}
    reverse_proxy __PREFIX__-api:8000 {
      # Paths on the site start at its root (the API builds its links so).
      header_up X-Site-Root /
    }
  }
}

http:// {
  redir https://{host}{uri} 308
}
