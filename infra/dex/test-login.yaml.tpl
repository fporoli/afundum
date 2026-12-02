# Dex for the dev and local stacks (compose/docker-compose.{dev,local}.yml, profile `dex`): single sign-on to try the
# SSO login. A template: Dex's image renders a config named *.tpl with gomplate, so the ports come from the env file
# (DEX_PORT, WEB_PORT; compose passes them).
# Its only connector is Dex's test login (mockCallback): no password, it signs in as kilgore@kilgore.trout
# (verified e-mail), a new account without organizations. Never use this file on a server: there remote.sh
# writes the instance's own config (infra/vps/remote.sh, `dex_config`).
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
  - type: mockCallback
    id: mock
    name: Test login
