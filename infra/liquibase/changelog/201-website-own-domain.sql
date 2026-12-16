--liquibase formatted sql

-- A website's own domain (docs/dev/FEATURES.md "Website", "Own domain"): `www.<the club's domain>` beside
-- <name>.<SITES_DOMAIN>, once DNS proves it is theirs: a CNAME to the site's own address and a TXT record with
-- own_domain_token. Until then (own_domain_verified_at NULL) nothing answers for it; several may ask for a domain,
-- only one has it verified. Only additions: an API that does not know them answers as before.

--changeset worktime:201-website-own-domain
ALTER TABLE websites ADD COLUMN own_domain text;
ALTER TABLE websites ADD COLUMN own_domain_token text;
ALTER TABLE websites ADD COLUMN own_domain_verified_at timestamptz;
CREATE UNIQUE INDEX idx_websites_own_domain ON websites (own_domain) WHERE own_domain_verified_at IS NOT NULL;
--rollback DROP INDEX idx_websites_own_domain; ALTER TABLE websites DROP COLUMN own_domain_verified_at; ALTER TABLE websites DROP COLUMN own_domain_token; ALTER TABLE websites DROP COLUMN own_domain;
