# Any other host (an own domain, worktime3-own-domains.caddy.tpl) goes to this instance's API, which says 200 only for
# a domain a published website has verified. Without a matcher it comes after every instance's own matchers.
handle {
  rewrite * /api/v1/public/site-ask?domain={query.domain}
  reverse_proxy __PREFIX__-api:8000
}
