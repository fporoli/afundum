--liquibase formatted sql

-- The website's further blocks (docs/dev/FEATURES.md "Website"):
-- - news_posts.on_website: an organization's post shown by the `news` block (title, day, text and its pictures).
-- - websites.language: the one language the site is in (its blocks, dates and the contact form; de, fr, it or en).
-- - websites.contact_email: where the `contact` block's form sends its messages (none: the block shows nothing).
-- - website_albums: the `gallery` block's albums: a title, a day, optionally the date (event) it is of; its pictures
--   are core documents of the album.

--changeset worktime:186-website-blocks
ALTER TABLE news_posts ADD COLUMN on_website BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE websites ADD COLUMN language TEXT NOT NULL DEFAULT 'de' CHECK (language IN ('de', 'fr', 'it', 'en'));
ALTER TABLE websites ADD COLUMN contact_email TEXT CHECK (contact_email IS NULL OR length(contact_email) <= 254);

CREATE TABLE website_albums (
    id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id  UUID     NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title            TEXT     NOT NULL,
    day              DATE     NOT NULL,
    event_id         UUID     REFERENCES events(id) ON DELETE SET NULL
);
CREATE INDEX idx_website_albums_org ON website_albums (organization_id, day DESC);

SELECT org_isolation('website_albums');
--rollback DROP TABLE website_albums; ALTER TABLE websites DROP COLUMN contact_email; ALTER TABLE websites DROP COLUMN language; ALTER TABLE news_posts DROP COLUMN on_website;
