--liquibase formatted sql

-- Phase 1 Git-template & org-isolation migration:
-- 1. Backfills existing organizations' matching global exchange_rates (for pairs the org has not
--    overridden yet), deletes global NULL rows, enforces organization_id NOT NULL, and enables RLS.
-- 2. Removes global NULL field_config rows (global defaults live in Git @apensum/shared/fields),
--    enforces organization_id NOT NULL, replaces COALESCE unique index with standard UNIQUE, and enables RLS.

--changeset worktime:167-rls-exchange-rates-field-config
INSERT INTO exchange_rates (organization_id, currency, target_currency, valid_from, rate)
SELECT o.id, r.currency, r.target_currency, r.valid_from, r.rate
FROM organizations o
JOIN exchange_rates r ON r.organization_id IS NULL
WHERE COALESCE(NULLIF(o.settings->>'defaultCurrency', ''), CASE WHEN o.country IN ('CH', 'LI') THEN 'CHF' ELSE 'EUR' END) = r.target_currency
  AND NOT EXISTS (
    SELECT 1 FROM exchange_rates existing
    WHERE existing.organization_id = o.id
      AND existing.currency = r.currency
      AND existing.target_currency = r.target_currency
  )
ON CONFLICT DO NOTHING;

DELETE FROM exchange_rates WHERE organization_id IS NULL;
ALTER TABLE exchange_rates ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE exchange_rates DROP CONSTRAINT IF EXISTS uq_exchange_rates;
ALTER TABLE exchange_rates ADD CONSTRAINT uq_exchange_rates UNIQUE (organization_id, currency, target_currency, valid_from);

ALTER TABLE exchange_rates ENABLE ROW LEVEL SECURITY;
CREATE POLICY exchange_rates_org_isolation ON exchange_rates
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);

DELETE FROM field_config WHERE organization_id IS NULL;
ALTER TABLE field_config ALTER COLUMN organization_id SET NOT NULL;
DROP INDEX IF EXISTS uq_field_config;
CREATE UNIQUE INDEX uq_field_config ON field_config (organization_id, form_id, field_key);

ALTER TABLE field_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY field_config_org_isolation ON field_config
  AS PERMISSIVE FOR ALL TO apensum_app
  USING (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.org_id', true), '')::uuid);
