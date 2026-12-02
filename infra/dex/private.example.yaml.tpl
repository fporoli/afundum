# Dex for dev or local with real Google / Microsoft logins (docs/OPERATIONS.md "Single sign-on").
# Copy to infra/dex/dev.private.yaml.tpl (or local.private.yaml.tpl; never committed), fill in the keys, set
# DEX_CONFIG=../infra/dex/dev.private.yaml.tpl in .env.dev, then `npm run dev:up`; after changing it, restart Dex
# (`docker restart afundum-dev-dex-1`: dev:up leaves a running one as it is). Keep the connectors' indentation.
# A template like test-login.yaml.tpl: the ports come from the env file (DEX_PORT, WEB_PORT).
# At Google / Microsoft, add http://localhost:<DEX_PORT>/callback of each environment as a redirect URI
# (afundum: dev 8093, local 8094).
issuer: http://localhost:{{ getenv "DEX_PORT" }}
storage:
  type: memory
web:
  http: 0.0.0.0:5556
  allowedOrigins: ['http://localhost:{{ getenv "WEB_PORT" }}']
oauth2:
  skipApprovalScreen: true
staticClients:
  - id: worktime-web
    name: afundum
    public: true
    redirectURIs: ['http://localhost:{{ getenv "WEB_PORT" }}/']
connectors:
  - type: google
    id: google
    name: Google
    config:
      clientID: <Google client ID>
      clientSecret: <Google client secret>
      redirectURI: http://localhost:{{ getenv "DEX_PORT" }}/callback
      promptType: select_account
  # - type: microsoft
  #   id: microsoft
  #   name: Microsoft
  #   config:
  #     clientID: <Microsoft application ID>
  #     clientSecret: <Microsoft secret value>
  #     redirectURI: http://localhost:{{ getenv "DEX_PORT" }}/callback
  #     tenant: consumers
  #     promptType: select_account
  - type: mockCallback
    id: mock
    name: Test login
