--liquibase formatted sql

--changeset worktime:207-website-views
-- Visitor counts of an organization's website (website-views.service.ts, docs/dev/FEATURES.md "Website"): the views of
-- each page a day, the organization's day; counted on the server, without cookies and without anything of the visitor
-- (no address, no browser, no referrer). Only the site's pages are counted (no 404s, redirects or files), so the rows
-- of a day are at most its pages. Kept 25 months (`core.websiteViewsPrune`).
CREATE TABLE website_views (
    organization_id  uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    day              date NOT NULL,
    path             text NOT NULL CHECK (length(path) <= 200),
    views            integer NOT NULL DEFAULT 0 CHECK (views >= 0),
    PRIMARY KEY (organization_id, day, path)
);
SELECT org_isolation('website_views');
--rollback DROP TABLE website_views;
