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
  rewrite * /api/v1/public/site{uri}
  reverse_proxy __PREFIX__-api:8000 {
    header_up X-Site-Root /
  }
}

http:// {
  redir https://{host}{uri} 308
}
