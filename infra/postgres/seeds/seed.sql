-- seed.sql — demo users, org, roles, project + project times + static data.
-- Runs on a migrated database (Liquibase changelogs).
--
-- Additive and re-runnable: every row has a fixed key and `ON CONFLICT DO NOTHING`, and the
-- UPDATEs only fill in values that are still unset. Running it again adds what is missing and
-- leaves changed demo data (passwords, reporting lines, translations) alone. The VPS `seed`
-- action relies on this; `reset-seed` drops the schema first for a clean state.


INSERT INTO users (id, email, display_name, first_name, last_name, locale, timezone, status)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'admin@acme.com', 'Andreas Gubler', 'Andreas', 'Gubler',   'en', 'Europe/Zurich', 'active'),
  ('22222222-2222-2222-2222-222222222222', 'alice@acme.com', 'Alice Amsler', 'Alice', 'Amsler',   'en', 'Europe/Zurich', 'active'),
  ('22222222-2222-2222-2222-222222222223', 'adam@acme.com', 'Adam Aeschbacher', 'Adam', 'Aeschbacher',   'en', 'Europe/Zurich', 'active'),
  ('22222222-2222-2222-2222-222222222224', 'marta@acme.com', 'Marta Albrecht', 'Marta', 'Albrecht', 'en', 'Europe/Zurich', 'active'),
  ('22222222-2222-2222-2222-222222222225', 'marco@acme.com', 'Marco Arcangeli', 'Marco', 'Arcangeli', 'de', 'Europe/Zurich', 'active'),
  ('22222222-2222-2222-2222-222222222226', 'ulla@acme.com', 'Ulla Ammann', 'Ulla', 'Ammann',    'de', 'Europe/Zurich', 'active'),
  ('22222222-2222-2222-2222-222222222227', 'ueli@acme.com', 'Ueli Aregger', 'Ueli', 'Aregger',    'de', 'Europe/Zurich', 'active'),
  ('22222222-2222-2222-2222-222222222228', 'uma@acme.com', 'Uma Anliker', 'Uma', 'Anliker',    'en', 'Europe/Zurich', 'active'),
  ('22222222-2222-2222-2222-222222222229', 'fido@acme.com', 'Fido Arnold', 'Fido', 'Arnold',    'de', 'Europe/Zurich', 'active'),
  -- Simon Aebi (super@): a test account holding owner, admin, hr, manager (and, from the expenses plugin's seed, finance),
  -- so one login acts on every step of a flow.
  ('22222222-2222-2222-2222-22222222222a', 'super@acme.com', 'Simon Aebi', 'Simon', 'Aebi',   'de', 'Europe/Zurich', 'active')
ON CONFLICT (id) DO NOTHING;

-- Directory: the demo users' internal phone (basic data phone1) and a fantasy portrait. Avatars are
-- URL-encoded copies of infra/postgres/seeds/avatars/*.svg (users.avatar_url holds at most 1024
-- characters, too few for base64; test/api/branding.test.ts checks they match).
-- Only filled in while unset, so re-seeding keeps what people changed.
UPDATE users u
SET avatar_url = COALESCE(u.avatar_url, v.avatar),
    basicdata = CASE WHEN u.basicdata ? 'phone1' THEN u.basicdata ELSE u.basicdata || jsonb_build_object('phone1', v.phone) END
FROM (VALUES
  ('11111111-1111-1111-1111-111111111111', '+41 44 555 12 00', 'data:image/svg+xml,<svg xmlns=''http://www.w3.org/2000/svg'' viewBox=''0 0 96 96''><linearGradient id=''g'' x2=''1'' y2=''1''><stop stop-color=''%232dd4bf''/><stop offset=''1'' stop-color=''%230f766e''/></linearGradient><circle cx=''48'' cy=''48'' r=''48'' fill=''url(%23g)''/><path d=''M18 96c2-16 14-24 30-24s28 8 30 24z'' fill=''%231e293b''/><g fill=''%23f1c7a3''><rect x=''43'' y=''60'' width=''10'' height=''12'' rx=''4''/><ellipse cx=''48'' cy=''46'' rx=''16'' ry=''18''/></g><path d=''M30 40c0-12 8-20 18-20s18 8 18 20c-4-6-10-8-18-8s-14 2-18 8z'' fill=''%233f3f46''/><g fill=''%231f2937''><circle cx=''41'' cy=''46'' r=''1.8''/><circle cx=''55'' cy=''46'' r=''1.8''/></g><path d=''M42 55q6 5 12 0'' fill=''none'' stroke=''%239f1239'' stroke-width=''2'' stroke-linecap=''round''/><g fill=''none'' stroke=''%231f2937'' stroke-width=''2''><circle cx=''41'' cy=''46'' r=''5''/><circle cx=''55'' cy=''46'' r=''5''/><path d=''M46 46h4''/></g></svg>'),
  ('22222222-2222-2222-2222-222222222222', '+41 44 555 12 01', 'data:image/svg+xml,<svg xmlns=''http://www.w3.org/2000/svg'' viewBox=''0 0 96 96''><linearGradient id=''g'' x2=''1'' y2=''1''><stop stop-color=''%23c4b5fd''/><stop offset=''1'' stop-color=''%237c3aed''/></linearGradient><circle cx=''48'' cy=''48'' r=''48'' fill=''url(%23g)''/><path d=''M18 96c2-16 14-24 30-24s28 8 30 24z'' fill=''%23f472b6''/><g fill=''%23f5d0b5''><rect x=''43'' y=''60'' width=''10'' height=''12'' rx=''4''/><ellipse cx=''48'' cy=''46'' rx=''16'' ry=''18''/></g><path d=''M27 46c0-16 9-26 21-26s21 10 21 26v22h-8V46c-4-6-8-9-13-9s-9 3-13 9v22h-8z'' fill=''%23b45309''/><g fill=''%231f2937''><circle cx=''41'' cy=''46'' r=''1.8''/><circle cx=''55'' cy=''46'' r=''1.8''/></g><path d=''M42 55q6 5 12 0'' fill=''none'' stroke=''%239f1239'' stroke-width=''2'' stroke-linecap=''round''/><g fill=''%23facc15''><circle cx=''33'' cy=''54'' r=''2''/><circle cx=''63'' cy=''54'' r=''2''/></g></svg>'),
  ('22222222-2222-2222-2222-222222222223', '+41 44 555 12 02', 'data:image/svg+xml,<svg xmlns=''http://www.w3.org/2000/svg'' viewBox=''0 0 96 96''><linearGradient id=''g'' x2=''1'' y2=''1''><stop stop-color=''%2393c5fd''/><stop offset=''1'' stop-color=''%231d4ed8''/></linearGradient><circle cx=''48'' cy=''48'' r=''48'' fill=''url(%23g)''/><path d=''M18 96c2-16 14-24 30-24s28 8 30 24z'' fill=''%230f172a''/><g fill=''%23d6a07a''><rect x=''43'' y=''60'' width=''10'' height=''12'' rx=''4''/><ellipse cx=''48'' cy=''46'' rx=''16'' ry=''18''/></g><path d=''M30 40c0-12 8-20 18-20s18 8 18 20c-4-6-10-8-18-8s-14 2-18 8z'' fill=''%231c1917''/><g fill=''%231f2937''><circle cx=''41'' cy=''46'' r=''1.8''/><circle cx=''55'' cy=''46'' r=''1.8''/></g><path d=''M42 55q6 5 12 0'' fill=''none'' stroke=''%239f1239'' stroke-width=''2'' stroke-linecap=''round''/><path d=''M36 52c2 10 6 14 12 14s10-4 12-14c-3 4-7 6-12 6s-9-2-12-6z'' fill=''%231c1917''/></svg>'),
  ('22222222-2222-2222-2222-222222222224', '+41 44 555 12 10', 'data:image/svg+xml,<svg xmlns=''http://www.w3.org/2000/svg'' viewBox=''0 0 96 96''><linearGradient id=''g'' x2=''1'' y2=''1''><stop stop-color=''%23fda4af''/><stop offset=''1'' stop-color=''%23be123c''/></linearGradient><circle cx=''48'' cy=''48'' r=''48'' fill=''url(%23g)''/><path d=''M18 96c2-16 14-24 30-24s28 8 30 24z'' fill=''%23334155''/><g fill=''%23f0c19b''><rect x=''43'' y=''60'' width=''10'' height=''12'' rx=''4''/><ellipse cx=''48'' cy=''46'' rx=''16'' ry=''18''/></g><g fill=''%237c2d12''><circle cx=''48'' cy=''17'' r=''7''/><path d=''M30 41c0-12 8-20 18-20s18 8 18 20c-5-5-11-7-18-7s-13 2-18 7z''/></g><g fill=''%231f2937''><circle cx=''41'' cy=''46'' r=''1.8''/><circle cx=''55'' cy=''46'' r=''1.8''/></g><path d=''M42 55q6 5 12 0'' fill=''none'' stroke=''%239f1239'' stroke-width=''2'' stroke-linecap=''round''/><g fill=''none'' stroke=''%231f2937'' stroke-width=''2''><circle cx=''41'' cy=''46'' r=''5''/><circle cx=''55'' cy=''46'' r=''5''/><path d=''M46 46h4''/></g></svg>'),
  ('22222222-2222-2222-2222-222222222225', '+41 44 555 12 20', 'data:image/svg+xml,<svg xmlns=''http://www.w3.org/2000/svg'' viewBox=''0 0 96 96''><linearGradient id=''g'' x2=''1'' y2=''1''><stop stop-color=''%23fdba74''/><stop offset=''1'' stop-color=''%23c2410c''/></linearGradient><circle cx=''48'' cy=''48'' r=''48'' fill=''url(%23g)''/><path d=''M18 96c2-16 14-24 30-24s28 8 30 24z'' fill=''%23065f46''/><g fill=''%23c98a63''><rect x=''43'' y=''60'' width=''10'' height=''12'' rx=''4''/><ellipse cx=''48'' cy=''46'' rx=''16'' ry=''18''/></g><g fill=''%23292524''><circle cx=''34'' cy=''30'' r=''7''/><circle cx=''42'' cy=''24'' r=''7''/><circle cx=''50'' cy=''23'' r=''7''/><circle cx=''58'' cy=''26'' r=''7''/><circle cx=''64'' cy=''33'' r=''7''/><circle cx=''31'' cy=''38'' r=''7''/><circle cx=''66'' cy=''40'' r=''7''/></g><g fill=''%231f2937''><circle cx=''41'' cy=''46'' r=''1.8''/><circle cx=''55'' cy=''46'' r=''1.8''/></g><path d=''M42 55q6 5 12 0'' fill=''none'' stroke=''%239f1239'' stroke-width=''2'' stroke-linecap=''round''/></svg>'),
  ('22222222-2222-2222-2222-222222222226', '+41 44 555 12 30', 'data:image/svg+xml,<svg xmlns=''http://www.w3.org/2000/svg'' viewBox=''0 0 96 96''><linearGradient id=''g'' x2=''1'' y2=''1''><stop stop-color=''%236ee7b7''/><stop offset=''1'' stop-color=''%23047857''/></linearGradient><circle cx=''48'' cy=''48'' r=''48'' fill=''url(%23g)''/><path d=''M18 96c2-16 14-24 30-24s28 8 30 24z'' fill=''%237c3aed''/><g fill=''%23f8d9c0''><rect x=''43'' y=''60'' width=''10'' height=''12'' rx=''4''/><ellipse cx=''48'' cy=''46'' rx=''16'' ry=''18''/></g><path d=''M27 46c0-16 9-26 21-26s21 10 21 26v22h-8V46c-4-6-8-9-13-9s-9 3-13 9v22h-8z'' fill=''%23facc15''/><g fill=''%231f2937''><circle cx=''41'' cy=''46'' r=''1.8''/><circle cx=''55'' cy=''46'' r=''1.8''/></g><path d=''M42 55q6 5 12 0'' fill=''none'' stroke=''%239f1239'' stroke-width=''2'' stroke-linecap=''round''/></svg>'),
  ('22222222-2222-2222-2222-222222222227', '+41 44 555 12 21', 'data:image/svg+xml,<svg xmlns=''http://www.w3.org/2000/svg'' viewBox=''0 0 96 96''><linearGradient id=''g'' x2=''1'' y2=''1''><stop stop-color=''%237dd3fc''/><stop offset=''1'' stop-color=''%230369a1''/></linearGradient><circle cx=''48'' cy=''48'' r=''48'' fill=''url(%23g)''/><path d=''M18 96c2-16 14-24 30-24s28 8 30 24z'' fill=''%23b91c1c''/><g fill=''%23eab38e''><rect x=''43'' y=''60'' width=''10'' height=''12'' rx=''4''/><ellipse cx=''48'' cy=''46'' rx=''16'' ry=''18''/></g><path d=''M30 38c0-11 8-18 18-18s18 7 18 18z'' fill=''%23dc2626''/><path d=''M60 37h14v4H58z'' fill=''%23991b1b''/><g fill=''%231f2937''><circle cx=''41'' cy=''46'' r=''1.8''/><circle cx=''55'' cy=''46'' r=''1.8''/></g><path d=''M42 55q6 5 12 0'' fill=''none'' stroke=''%239f1239'' stroke-width=''2'' stroke-linecap=''round''/></svg>'),
  ('22222222-2222-2222-2222-222222222228', '+41 44 555 12 11', 'data:image/svg+xml,<svg xmlns=''http://www.w3.org/2000/svg'' viewBox=''0 0 96 96''><linearGradient id=''g'' x2=''1'' y2=''1''><stop stop-color=''%23f0abfc''/><stop offset=''1'' stop-color=''%23a21caf''/></linearGradient><circle cx=''48'' cy=''48'' r=''48'' fill=''url(%23g)''/><path d=''M18 96c2-16 14-24 30-24s28 8 30 24z'' fill=''%23f59e0b''/><g fill=''%238d5a3b''><rect x=''43'' y=''60'' width=''10'' height=''12'' rx=''4''/><ellipse cx=''48'' cy=''46'' rx=''16'' ry=''18''/></g><g fill=''%23111827''><circle cx=''34'' cy=''30'' r=''7''/><circle cx=''42'' cy=''24'' r=''7''/><circle cx=''50'' cy=''23'' r=''7''/><circle cx=''58'' cy=''26'' r=''7''/><circle cx=''64'' cy=''33'' r=''7''/><circle cx=''31'' cy=''38'' r=''7''/><circle cx=''66'' cy=''40'' r=''7''/></g><g fill=''%231f2937''><circle cx=''41'' cy=''46'' r=''1.8''/><circle cx=''55'' cy=''46'' r=''1.8''/></g><path d=''M42 55q6 5 12 0'' fill=''none'' stroke=''%239f1239'' stroke-width=''2'' stroke-linecap=''round''/><g fill=''%23facc15''><circle cx=''33'' cy=''54'' r=''2''/><circle cx=''63'' cy=''54'' r=''2''/></g></svg>'),
  ('22222222-2222-2222-2222-222222222229', '+41 44 555 12 40', 'data:image/svg+xml,<svg xmlns=''http://www.w3.org/2000/svg'' viewBox=''0 0 96 96''><linearGradient id=''g'' x2=''1'' y2=''1''><stop stop-color=''%23fde68a''/><stop offset=''1'' stop-color=''%23b45309''/></linearGradient><circle cx=''48'' cy=''48'' r=''48'' fill=''url(%23g)''/><path d=''M18 96c2-16 14-24 30-24s28 8 30 24z'' fill=''%23334155''/><path d=''M44 72l4 8 4-8z'' fill=''%23f8fafc''/><g fill=''%23e8b48f''><rect x=''43'' y=''60'' width=''10'' height=''12'' rx=''4''/><ellipse cx=''48'' cy=''46'' rx=''16'' ry=''18''/></g><path d=''M30 42c-1-14 7-22 18-22s19 8 18 22c-2-7-6-10-11-11l-3 3-2-3c-8 0-16 4-20 11z'' fill=''%2378350f''/><g fill=''%231f2937''><circle cx=''41'' cy=''46'' r=''1.8''/><circle cx=''55'' cy=''46'' r=''1.8''/></g><path d=''M41 53q7-4 14 0q-7 2-14 0z'' fill=''%2378350f''/><path d=''M43 57q5 3 10 0'' fill=''none'' stroke=''%239f1239'' stroke-width=''2'' stroke-linecap=''round''/></svg>'),
  ('22222222-2222-2222-2222-22222222222a', '+41 44 555 12 03', 'data:image/svg+xml,<svg xmlns=''http://www.w3.org/2000/svg'' viewBox=''0 0 96 96''><linearGradient id=''g'' x2=''1'' y2=''1''><stop stop-color=''%23f9a8d4''/><stop offset=''1'' stop-color=''%23be185d''/></linearGradient><circle cx=''48'' cy=''48'' r=''48'' fill=''url(%23g)''/><path d=''M18 96c2-16 14-24 30-24s28 8 30 24z'' fill=''%231d4ed8''/><path d=''M48 78l2.4 4.8 5.3.8-3.9 3.7.9 5.3-4.7-2.5-4.7 2.5.9-5.3-3.9-3.7 5.3-.8z'' fill=''%23facc15''/><g fill=''%23f1c7a3''><rect x=''43'' y=''60'' width=''10'' height=''12'' rx=''4''/><ellipse cx=''48'' cy=''46'' rx=''16'' ry=''18''/></g><path d=''M30 40c0-12 8-20 18-20s18 8 18 20l-6-5-4 3-4-4-4 4-4-4-4 4-4-3z'' fill=''%23facc15''/><rect x=''32'' y=''41'' width=''32'' height=''10'' rx=''5'' fill=''%231e1b4b''/><g fill=''%23f8fafc''><circle cx=''41'' cy=''46'' r=''2.2''/><circle cx=''55'' cy=''46'' r=''2.2''/></g><path d=''M42 56q6 5 12 0'' fill=''none'' stroke=''%239f1239'' stroke-width=''2'' stroke-linecap=''round''/></svg>')
) AS v(id, phone, avatar)
WHERE u.id = v.id::uuid AND (u.avatar_url IS NULL OR NOT u.basicdata ? 'phone1');

INSERT INTO organizations (id, slug, name, type, country, time_zone, created_by_user_id, is_active)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'acme', 'Acme Corp', 'enterprise', 'CH', 'Europe/Zurich', '11111111-1111-1111-1111-111111111111', TRUE),
  -- Second org so the web app's organization switcher has something to switch between in the demo.
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'globx', 'Globx Inc', 'team', 'US', 'America/New_York', '11111111-1111-1111-1111-111111111111', TRUE)
ON CONFLICT (slug) DO NOTHING;

-- Admin and Alice in Globx: their own rows (ids md5(Acme row's id || Globx's id), as changeset 178 splits an account).
INSERT INTO users (id, organization_id, email, display_name, first_name, last_name, locale, timezone, status)
VALUES
  ('111326f2-c7dd-8c9d-3277-ab9f8a9f6ee1', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'admin@acme.com', 'Andreas Gubler', 'Andreas', 'Gubler', 'en', 'America/New_York', 'active'),
  ('1bb346ff-4f95-d565-51b5-ec3d7b20908b', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'alice@acme.com', 'Alice Amsler', 'Alice', 'Amsler', 'en', 'America/New_York', 'active')
ON CONFLICT DO NOTHING;

-- Acme's people had placeholder names until 2026-12 ("Uma A"); a database seeded before gets the real ones, but only
-- where the old name is still there (a name someone changed stays), in Acme and in Globx alike.
UPDATE users u SET display_name = v.display_name, first_name = v.first_name, last_name = v.last_name
FROM (VALUES
  ('admin@acme.com', 'Admin AG', 'Andreas Gubler', 'Andreas', 'Gubler'),
  ('alice@acme.com', 'Alice A', 'Alice Amsler', 'Alice', 'Amsler'),
  ('adam@acme.com', 'Adam A', 'Adam Aeschbacher', 'Adam', 'Aeschbacher'),
  ('marta@acme.com', 'Marta A', 'Marta Albrecht', 'Marta', 'Albrecht'),
  ('marco@acme.com', 'Marco A', 'Marco Arcangeli', 'Marco', 'Arcangeli'),
  ('ulla@acme.com', 'Ulla A', 'Ulla Ammann', 'Ulla', 'Ammann'),
  ('ueli@acme.com', 'Ueli A', 'Ueli Aregger', 'Ueli', 'Aregger'),
  ('uma@acme.com', 'Uma A', 'Uma Anliker', 'Uma', 'Anliker'),
  ('fido@acme.com', 'Fido A', 'Fido Arnold', 'Fido', 'Arnold'),
  ('super@acme.com', 'Super A', 'Simon Aebi', 'Simon', 'Aebi')
) AS v(email, old_name, display_name, first_name, last_name)
WHERE u.email = v.email AND u.display_name = v.old_name;

-- Look and feel (organizations.settings.branding, edited in Organization settings). Logos are
-- base64 copies of infra/postgres/seeds/branding/*.svg (test/api/branding.test.ts checks they
-- match). Only set while an organization has no branding, so re-seeding keeps an admin's choice.
-- Globx has a dark sidebar, to show that the sidebar text switches to light.
UPDATE organizations o
SET settings = o.settings || jsonb_build_object('branding', v.branding::jsonb)
FROM (VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{"headerColor":"#1e3a8a","backgroundColor":"#f5f7fc","sidebarColor":"#ffffff","logo":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+CiAgPGRlZnM+CiAgICA8bGluZWFyR3JhZGllbnQgaWQ9ImJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+CiAgICAgIDxzdG9wIG9mZnNldD0iMCIgc3RvcC1jb2xvcj0iIzM4YmRmOCIvPgogICAgICA8c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiM0ZjQ2ZTUiLz4KICAgIDwvbGluZWFyR3JhZGllbnQ+CiAgPC9kZWZzPgogIDxyZWN0IHg9IjEiIHk9IjEiIHdpZHRoPSI2MiIgaGVpZ2h0PSI2MiIgcng9IjE0IiBmaWxsPSJ1cmwoI2JnKSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utb3BhY2l0eT0iMC40NSIgc3Ryb2tlLXdpZHRoPSIyIi8+CiAgPHBhdGggZmlsbD0iI2ZmZmZmZiIgZmlsbC1ydWxlPSJldmVub2RkIiBkPSJNMjcgMTFoMTBsMTUgNDFINDJsLTMtOUgyNWwtMyA5SDEyem01IDEzLTQuNyAxM2g5LjR6Ii8+CiAgPHBhdGggZmlsbD0iI2ZiYmYyNCIgZD0iTTUwIDhsMS45IDQuNkw1Ni41IDE0bC00LjYgMS45TDUwIDIwLjVsLTEuOS00LjZMNDMuNSAxNGw0LjYtMS40eiIvPgo8L3N2Zz4K"}'),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '{"headerColor":"#5b21b6","backgroundColor":"#f6f5fb","sidebarColor":"#2e1065","logo":"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCI+CiAgPGRlZnM+CiAgICA8bGluZWFyR3JhZGllbnQgaWQ9ImJnIiB4MT0iMCIgeTE9IjAiIHgyPSIxIiB5Mj0iMSI+CiAgICAgIDxzdG9wIG9mZnNldD0iMCIgc3RvcC1jb2xvcj0iI2E3OGJmYSIvPgogICAgICA8c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiM0YzFkOTUiLz4KICAgIDwvbGluZWFyR3JhZGllbnQ+CiAgPC9kZWZzPgogIDxyZWN0IHg9IjEiIHk9IjEiIHdpZHRoPSI2MiIgaGVpZ2h0PSI2MiIgcng9IjE0IiBmaWxsPSJ1cmwoI2JnKSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2Utb3BhY2l0eT0iMC40NSIgc3Ryb2tlLXdpZHRoPSIyIi8+CiAgPGcgZmlsbD0ibm9uZSIgc3Ryb2tlPSIjZmZmZmZmIiBzdHJva2UtbGluZWNhcD0icm91bmQiPgogICAgPGNpcmNsZSBjeD0iMzIiIGN5PSIzMiIgcj0iMTUiIHN0cm9rZS13aWR0aD0iMyIvPgogICAgPGVsbGlwc2UgY3g9IjMyIiBjeT0iMzIiIHJ4PSI2LjUiIHJ5PSIxNSIgc3Ryb2tlLXdpZHRoPSIyLjQiLz4KICAgIDxwYXRoIGQ9Ik0xNy41IDI3aDI5TTE3LjUgMzdoMjkiIHN0cm9rZS13aWR0aD0iMi40Ii8+CiAgPC9nPgogIDxlbGxpcHNlIGN4PSIzMiIgY3k9IjMyIiByeD0iMjYiIHJ5PSI4IiBmaWxsPSJub25lIiBzdHJva2U9IiNmYmJmMjQiIHN0cm9rZS13aWR0aD0iMy4yIiB0cmFuc2Zvcm09InJvdGF0ZSgtMjggMzIgMzIpIi8+CiAgPGNpcmNsZSBjeD0iNTQuNSIgY3k9IjIwIiByPSIzLjIiIGZpbGw9IiNmYmJmMjQiLz4KPC9zdmc+Cg=="}')
) AS v(id, branding)
WHERE o.id = v.id::uuid AND NOT (o.settings ? 'branding');

-- Public holidays follow a region of the organization's country (its country pack, docs/dev/COUNTRIES.md;
-- organizations.settings.holidayRegion, Organization settings -> Working time and holidays). Only set while an
-- organization has none. Globx is in the US, which has no pack yet: only its own days (below).
UPDATE organizations o
SET settings = o.settings || jsonb_build_object('holidayRegion', v.region)
FROM (VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'ZH')) AS v(id, region)
WHERE o.id = v.id::uuid AND NOT jsonb_exists(o.settings, 'holidayRegion');

-- Globx is in New York and pays in US dollars: the US has no country pack, so neither comes from one (Acme and Social
-- get Zurich and CHF from Switzerland's). Only while unset: a database seeded before changeset 154 has UTC there.
UPDATE organizations SET time_zone = 'America/New_York' WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee' AND time_zone = 'UTC';
UPDATE organizations SET settings = settings || '{"defaultCurrency": "USD"}'::jsonb
WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee' AND NOT jsonb_exists(settings, 'defaultCurrency');

-- Acme marks home-office sessions (work-time settings `homeOffice`, off by default). Only set while unset.
UPDATE organizations SET settings = settings || '{"homeOffice": true}'::jsonb
WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'::uuid AND NOT jsonb_exists(settings, 'homeOffice');

INSERT INTO roles(organization_id, "name", description, is_system_role, settings, translations, admin_user_ids)
SELECT o.id, v.name, v.description, true, '{}'::jsonb, '{}'::jsonb, '{}'
FROM organizations o
CROSS JOIN (VALUES
  ('owner', 'Full organization owner and legal contact'),
  ('admin', 'Organization administrator'),
  ('member', 'Standard collaborator with read/write access'),
  ('guest', 'Restricted access to tbd'),
  ('billing_admin', 'Can manage billing and subscription tiers only'),
  ('manager', 'Manager with team, project, and subproject access'),
  ('hr', 'Human resources'),
  ('developer', 'Developer')
) AS v(name, description)
WHERE o.id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c')
ON CONFLICT (organization_id, name) DO NOTHING;

-- Memberships: admin->admin role, manager->manager role, user->member role
INSERT INTO organization_memberships (id, organization_id, user_id, status, joined_at)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'active', to_date('2023-01-01', 'YYYY-MM-DD')),
  ('aaaaaaaa-aaaa-aaaa-aaaa-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'active', to_date('2023-02-01', 'YYYY-MM-DD')),
  ('aaaaaaaa-aaaa-aaaa-aaaa-222222222223', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222223', 'active', to_date('2021-01-01', 'YYYY-MM-DD')),
  ('aaaaaaaa-aaaa-aaaa-aaaa-333333333333', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222224', 'active', to_date('2020-01-01', 'YYYY-MM-DD')),
  ('aaaaaaaa-aaaa-aaaa-aaaa-333333333334', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222225', 'active', to_date('2022-01-01', 'YYYY-MM-DD')),
  ('aaaaaaaa-aaaa-aaaa-aaaa-333333333335', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222226', 'active', to_date('2023-01-01', 'YYYY-MM-DD')),
  ('aaaaaaaa-aaaa-aaaa-aaaa-333333333336', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222227', 'active', to_date('2024-01-01', 'YYYY-MM-DD')),
  ('aaaaaaaa-aaaa-aaaa-aaaa-444444444444', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222228', 'active', to_date('2025-01-01', 'YYYY-MM-DD')),
  ('aaaaaaaa-aaaa-aaaa-aaaa-444444444445', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222229', 'active', to_date('2024-06-01', 'YYYY-MM-DD')),
  ('aaaaaaaa-aaaa-aaaa-aaaa-555555555555', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-22222222222a', 'active', to_date('2023-01-01', 'YYYY-MM-DD')),

  -- Admin and Alice are in Globx too, each as a person of its own (same address, another row; the login offers both).
  ('eeeeeeee-eeee-eeee-eeee-111111111111', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '111326f2-c7dd-8c9d-3277-ab9f8a9f6ee1', 'active', to_date('2023-01-01', 'YYYY-MM-DD')),
  ('eeeeeeee-eeee-eeee-eeee-222222222222', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '1bb346ff-4f95-d565-51b5-ec3d7b20908b', 'active', to_date('2023-01-01', 'YYYY-MM-DD'))
ON CONFLICT (organization_id, user_id) DO NOTHING;

-- Every person belongs to the organization of their membership (users.organization_id, changeset 178); again at the end.
UPDATE users u SET organization_id = m.organization_id
FROM organization_memberships m
WHERE m.user_id = u.id AND u.organization_id IS NULL;

-- Employment start: the seeded joined_at date (only where none is set yet).
UPDATE organization_memberships SET start_date = joined_at::date
WHERE organization_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee')
  AND start_date IS NULL AND joined_at IS NOT NULL;

-- Acme departments, each with a default leader (only a default: the manager is set per person).
-- Each with its code (workflows name departments by it: `department:hr`).
INSERT INTO departments (id, organization_id, name, leader_user_id, sort_order, code) VALUES
  ('dddddddd-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Administration', '22222222-2222-2222-2222-222222222222', 1, 'administration'),
  ('dddddddd-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'HR', '22222222-2222-2222-2222-222222222226', 2, 'hr'),
  ('dddddddd-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sales', '22222222-2222-2222-2222-222222222224', 3, 'sales'),
  ('dddddddd-0000-0000-0000-000000000004', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Marketing', '22222222-2222-2222-2222-222222222222', 4, 'marketing'),
  ('dddddddd-0000-0000-0000-000000000005', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Research & Development', '22222222-2222-2222-2222-222222222223', 5, 'research-development'),
  -- Finance (Fido): the expenses plugin's seed sends Acme's payment runs to it (`department:finance`).
  ('dddddddd-0000-0000-0000-000000000007', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Finance', '22222222-2222-2222-2222-222222222229', 7, 'finance')
ON CONFLICT DO NOTHING;
-- Databases seeded before codes existed: fill in the ones still missing.
UPDATE departments d SET code = v.code
FROM (VALUES ('dddddddd-0000-0000-0000-000000000001', 'administration'), ('dddddddd-0000-0000-0000-000000000002', 'hr'),
             ('dddddddd-0000-0000-0000-000000000003', 'sales'), ('dddddddd-0000-0000-0000-000000000004', 'marketing'),
             ('dddddddd-0000-0000-0000-000000000005', 'research-development')) AS v(id, code)
WHERE d.id = v.id::uuid AND d.code IS NULL
  AND NOT EXISTS (SELECT 1 FROM departments o WHERE o.organization_id = d.organization_id AND o.code = v.code);
-- Marketing has no one yet: Alice leads it (databases seeded before had it without a leader).
UPDATE departments SET leader_user_id = '22222222-2222-2222-2222-222222222222'
WHERE id = 'dddddddd-0000-0000-0000-000000000004' AND leader_user_id IS NULL;

-- Acme is a company already set up, so its admins see no "Set up your organization" checklist on Home
-- (setup.controller.ts: done once every required step is). Its work-time rules are written down as the
-- defaults they are anyway (40-hour week, Working Hours Act maximum 45 hours, 15 minutes project time
-- tolerance), so nothing counts differently; values already set stay.
UPDATE organizations
SET settings = jsonb_build_object('fullTimeWeeklyMinutes', 2400, 'legalMaxWeeklyMinutes', 2700, 'projectTimeToleranceMinutes', 15) || settings
WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

-- Acme reporting lines, dated (employee_assignments; approvals route to the manager in force):
--   Alice  -> Admin (until 2025), Adam
--   Super  -> Admin from 2026 (the test account approves someone's flows too)
--   Adam   -> Marta, Marco, Uma
--   Marta  -> Ulla, and Ueli until mid-2025 (Sales), when he moved to R&D under Marco
--   Marco  -> Ueli
-- valid_from is each person's start date, so rows the 050 migration made from an old manager
-- column are the same rows (the natural key is the row's key): only their unset department and
-- function get filled in.
INSERT INTO employee_assignments (organization_id, user_id, valid_from, department_id, job_function, manager_user_id)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', v.user_id::uuid,
       COALESCE(v.valid_from::date, m.start_date, m.joined_at::date), v.department_id::uuid, v.job_function, v.manager_user_id::uuid
FROM (VALUES
  ('22222222-2222-2222-2222-222222222222', NULL, 'dddddddd-0000-0000-0000-000000000001', 'Managing Director', NULL),                                    -- Alice
  ('11111111-1111-1111-1111-111111111111', NULL, 'dddddddd-0000-0000-0000-000000000001', 'System Administrator', '22222222-2222-2222-2222-222222222222'), -- Admin <- Alice
  ('22222222-2222-2222-2222-222222222223', NULL, 'dddddddd-0000-0000-0000-000000000005', 'Head of R&D', '22222222-2222-2222-2222-222222222222'),          -- Adam  <- Alice
  ('22222222-2222-2222-2222-222222222224', NULL, 'dddddddd-0000-0000-0000-000000000003', 'Head of Sales', '22222222-2222-2222-2222-222222222223'),        -- Marta <- Adam
  ('22222222-2222-2222-2222-222222222225', NULL, 'dddddddd-0000-0000-0000-000000000005', 'Team Lead', '22222222-2222-2222-2222-222222222223'),            -- Marco <- Adam
  ('22222222-2222-2222-2222-222222222228', NULL, 'dddddddd-0000-0000-0000-000000000005', 'Software Developer', '22222222-2222-2222-2222-222222222223'),   -- Uma   <- Adam
  ('22222222-2222-2222-2222-222222222226', NULL, 'dddddddd-0000-0000-0000-000000000002', 'HR Specialist', '22222222-2222-2222-2222-222222222224'),        -- Ulla  <- Marta
  ('22222222-2222-2222-2222-222222222227', NULL, 'dddddddd-0000-0000-0000-000000000003', 'Sales Assistant', '22222222-2222-2222-2222-222222222224'),      -- Ueli  <- Marta (Sales)
  ('22222222-2222-2222-2222-222222222227', '2025-07-01', 'dddddddd-0000-0000-0000-000000000005', 'Software Developer', '22222222-2222-2222-2222-222222222225'), -- Ueli  <- Marco (R&D)
  ('22222222-2222-2222-2222-222222222229', NULL, 'dddddddd-0000-0000-0000-000000000007', 'Accountant', '22222222-2222-2222-2222-222222222222'),         -- Fido  <- Alice (Finance)
  ('22222222-2222-2222-2222-22222222222a', NULL, 'dddddddd-0000-0000-0000-000000000007', 'Test Account', '22222222-2222-2222-2222-222222222222'),       -- Super <- Alice (Finance: the payment runs' steps reach him too)
  ('11111111-1111-1111-1111-111111111111', '2026-01-01', 'dddddddd-0000-0000-0000-000000000001', 'System Administrator', '22222222-2222-2222-2222-22222222222a') -- Admin <- Super from 2026
) AS v(user_id, valid_from, department_id, job_function, manager_user_id)
JOIN organization_memberships m ON m.organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND m.user_id = v.user_id::uuid
ON CONFLICT (organization_id, user_id, valid_from) DO UPDATE
SET department_id = COALESCE(employee_assignments.department_id, EXCLUDED.department_id),
    job_function = COALESCE(employee_assignments.job_function, EXCLUDED.job_function);

-- Acme's vacation rules (095): 25 days, management 28, from 60 five more. Alice (born 1964) and Adam are
-- management, so Alice shows both. Only while Acme has no rules, so re-seeding keeps what was changed
-- (the flag is set with them; the UPDATE of the rules comes last).
UPDATE employee_assignments a SET is_management = true
FROM organizations o
WHERE o.id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND NOT COALESCE(o.settings -> 'vacation', '{}'::jsonb) ? 'rules'
  AND a.organization_id = o.id
  AND a.user_id IN ('22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222223');

UPDATE users u
SET basicdata = jsonb_set(u.basicdata, '{orgs}', COALESCE(u.basicdata -> 'orgs', '{}'::jsonb) || jsonb_build_object(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      COALESCE(u.basicdata -> 'orgs' -> 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{}'::jsonb) || jsonb_build_object('birthDate', v.born)))
FROM (VALUES
  ('22222222-2222-2222-2222-222222222222', '1964-03-15'),
  ('22222222-2222-2222-2222-222222222223', '1981-09-02')
) AS v(id, born)
WHERE u.id = v.id::uuid AND NOT u.basicdata ? 'birthDate'
  AND NOT COALESCE(u.basicdata -> 'orgs' -> 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{}'::jsonb) ? 'birthDate';

-- Personnel numbers (Acme's own, as HR's form stores them: basicdata.orgs.<org>.personnelNumber), 1001 onwards in a
-- fixed order; expense processing and the payroll export need one. Only where Acme has none yet.
UPDATE users u
SET basicdata = jsonb_set(COALESCE(u.basicdata, '{}'::jsonb), '{orgs}', COALESCE(u.basicdata -> 'orgs', '{}'::jsonb) || jsonb_build_object(
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      COALESCE(u.basicdata -> 'orgs' -> 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{}'::jsonb) || jsonb_build_object('personnelNumber', (1000 + m.n)::text)))
FROM (
  SELECT user_id, row_number() OVER (ORDER BY user_id) AS n
  FROM organization_memberships WHERE organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
) AS m
WHERE u.id = m.user_id
  AND NOT COALESCE(u.basicdata -> 'orgs' -> 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '{}'::jsonb) ? 'personnelNumber'
  AND NOT COALESCE(u.basicdata -> 'orgs' -> 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' -> 'personalien', '{}'::jsonb) ? 'personnelNumber';

UPDATE organizations
SET settings = settings || jsonb_build_object('vacation', '{"probationMonths": 1}'::jsonb || COALESCE(settings -> 'vacation', '{}'::jsonb)
      || '{"rules": [{"validFrom": "2000-01-01", "baseDays": 25, "managementDays": 28, "ageSteps": [{"age": 60, "days": 5}]}]}'::jsonb)
WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND NOT COALESCE(settings -> 'vacation', '{}'::jsonb) ? 'rules';

-- Acme's locations (087): the Zurich office, where everyone works, with Zurich's own Knabenschiessen
-- (Monday afternoon after the second weekend of September), and a Geneva office, nobody there yet, to show
-- another canton's holidays. Assignments only get the location while they have none.
INSERT INTO locations (id, organization_id, name, canton, municipality) VALUES
  ('10ca7100-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Büro Zürich', 'ZH', 'Zürich'),
  ('10ca7100-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Bureau Genève', 'GE', 'Genève')
ON CONFLICT DO NOTHING;

UPDATE employee_assignments SET location_id = '10ca7100-0000-0000-0000-000000000001'
WHERE organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND location_id IS NULL;

INSERT INTO org_holidays (organization_id, date, name, fraction, observed, location_id) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '2025-09-15', 'Knabenschiessen', 0.5, true, '10ca7100-0000-0000-0000-000000000001'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '2026-09-14', 'Knabenschiessen', 0.5, true, '10ca7100-0000-0000-0000-000000000001'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '2027-09-13', 'Knabenschiessen', 0.5, true, '10ca7100-0000-0000-0000-000000000001'),
  -- Globx (US, no country pack): its own days off.
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '2026-07-03', 'Independence Day (observed)', 1, true, NULL),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '2026-11-26', 'Thanksgiving', 1, true, NULL),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '2026-12-25', 'Christmas Day', 1, true, NULL)
ON CONFLICT DO NOTHING;

-- Roles per membership (a membership can hold more than one). Everyone who manages someone
-- above holds the manager role; Ulla is also hr, Uma also developer.
INSERT INTO membership_roles (membership_id, role_id)
SELECT v.membership_id::uuid, r.id
FROM (VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-111111111111', 'admin'),     -- Admin: admin
  ('aaaaaaaa-aaaa-aaaa-aaaa-111111111111', 'developer'), -- Admin: form designer (demo)
  ('aaaaaaaa-aaaa-aaaa-aaaa-222222222222', 'manager'),   -- Alice: manager
  ('aaaaaaaa-aaaa-aaaa-aaaa-222222222222', 'owner'),     -- Alice: owner (decides who is admin and HR)
  ('aaaaaaaa-aaaa-aaaa-aaaa-222222222222', 'admin'),     -- Alice: admin too (request types and workflows by one person, as in a small firm)
  ('aaaaaaaa-aaaa-aaaa-aaaa-222222222223', 'manager'),   -- Adam: manager
  ('aaaaaaaa-aaaa-aaaa-aaaa-333333333333', 'manager'),   -- Marta: manager
  ('aaaaaaaa-aaaa-aaaa-aaaa-333333333334', 'manager'),   -- Marco: manager
  ('aaaaaaaa-aaaa-aaaa-aaaa-333333333335', 'member'),    -- Ulla: member
  ('aaaaaaaa-aaaa-aaaa-aaaa-333333333335', 'hr'),        -- Ulla: hr
  ('aaaaaaaa-aaaa-aaaa-aaaa-333333333336', 'member'),    -- Ueli: member
  ('aaaaaaaa-aaaa-aaaa-aaaa-444444444444', 'member'),    -- Uma: member
  ('aaaaaaaa-aaaa-aaaa-aaaa-444444444444', 'developer'), -- Uma: developer
  ('aaaaaaaa-aaaa-aaaa-aaaa-444444444445', 'member'),    -- Fido: member (the expenses plugin's seed adds Acme's role finance)
  ('aaaaaaaa-aaaa-aaaa-aaaa-555555555555', 'owner'),     -- Super: owner
  ('aaaaaaaa-aaaa-aaaa-aaaa-555555555555', 'admin'),     -- Super: admin
  ('aaaaaaaa-aaaa-aaaa-aaaa-555555555555', 'hr'),        -- Super: hr
  ('aaaaaaaa-aaaa-aaaa-aaaa-555555555555', 'manager'),   -- Super: manager
  ('eeeeeeee-eeee-eeee-eeee-111111111111', 'admin'),
  ('eeeeeeee-eeee-eeee-eeee-111111111111', 'owner'),     -- Globex: Admin created it and owns it
  ('eeeeeeee-eeee-eeee-eeee-222222222222', 'member')
) AS v(membership_id, role_name)
JOIN organization_memberships m ON m.id = v.membership_id::uuid
JOIN roles r ON r.organization_id = m.organization_id AND r.name = v.role_name
ON CONFLICT (membership_id, role_id) DO NOTHING;

INSERT INTO teams (id, organization_id, name, description, lead_user_id, code)
VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Platform', 'Platform team', '22222222-2222-2222-2222-222222222222', 'platform')
ON CONFLICT (organization_id, name) DO NOTHING;

-- People & Culture, led by Ulla (HR), and Product Development, led by Marco (R&D).
INSERT INTO teams (id, organization_id, name, description, lead_user_id, code)
VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'People & Culture', 'HR, onboarding and internal events', '22222222-2222-2222-2222-222222222226', 'people-culture'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbd', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Product Development', 'Builds and runs the customer projects', '22222222-2222-2222-2222-222222222225', 'product-development')
ON CONFLICT (organization_id, name) DO NOTHING;
-- Databases seeded before codes existed: fill in the ones still missing.
UPDATE teams t SET code = v.code
FROM (VALUES ('Platform', 'platform'), ('People & Culture', 'people-culture'), ('Product Development', 'product-development')) AS v(name, code)
WHERE t.organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND t.name = v.name AND t.code IS NULL
  AND NOT EXISTS (SELECT 1 FROM teams o WHERE o.organization_id = t.organization_id AND o.code = v.code);

-- Members by membership (see organization_memberships above); a team's lead is set on the team.
INSERT INTO team_members (team_id, membership_id)
SELECT t.id, v.membership_id::uuid
FROM (VALUES
  ('Platform', 'aaaaaaaa-aaaa-aaaa-aaaa-333333333333'),            -- Marta
  ('People & Culture', 'aaaaaaaa-aaaa-aaaa-aaaa-111111111111'),    -- Admin
  ('People & Culture', 'aaaaaaaa-aaaa-aaaa-aaaa-333333333336'),    -- Ueli
  ('People & Culture', 'aaaaaaaa-aaaa-aaaa-aaaa-444444444444'),    -- Uma
  ('Product Development', 'aaaaaaaa-aaaa-aaaa-aaaa-222222222223'), -- Adam
  ('Product Development', 'aaaaaaaa-aaaa-aaaa-aaaa-333333333336'), -- Ueli
  ('Product Development', 'aaaaaaaa-aaaa-aaaa-aaaa-444444444444')  -- Uma
) AS v(team_name, membership_id)
JOIN teams t ON t.organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND t.name = v.team_name
ON CONFLICT (team_id, membership_id) DO NOTHING;

INSERT INTO projects (id, organization_id, name, owner_user_id, cost_item, type)
VALUES ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Website FIFA Relaunch', '22222222-2222-2222-2222-222222222222', 'COST-100', 'customer'),
       ('cccccccc-cccc-cccc-cccc-cccccccccccd', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Microsoft 365 Intro @ UBS', '22222222-2222-2222-2222-222222222222', 'COST-101', 'customer'),
       ('cccccccc-cccc-cccc-cccc-ccccccccccce', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Acme Internal Project', '22222222-2222-2222-2222-222222222222', 'COST-102', 'internal')
ON CONFLICT (id) DO NOTHING;

INSERT INTO subprojects (id, project_id, organization_id, name, owner_user_id, cost_item, type)
VALUES ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Design phase', '22222222-2222-2222-2222-222222222222', 'COST-101', 'phase'),
       ('dddddddd-dddd-dddd-dddd-ddddddddddd1', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Implementation phase', '22222222-2222-2222-2222-222222222222', 'COST-101', 'phase'),
       ('dddddddd-dddd-dddd-dddd-ddddddddddd2', 'cccccccc-cccc-cccc-cccc-cccccccccccd', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '365 Status Assessment', '22222222-2222-2222-2222-222222222222', 'COST-102', 'phase'),
       ('dddddddd-dddd-dddd-dddd-ddddddddddd3', 'cccccccc-cccc-cccc-cccc-ccccccccccce', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Novatime Migration', '22222222-2222-2222-2222-222222222222', 'COST-103', 'phase'),
       ('dddddddd-dddd-dddd-dddd-ddddddddddd4', 'cccccccc-cccc-cccc-cccc-ccccccccccce', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Novatime Replacement', '22222222-2222-2222-2222-222222222222', 'COST-104', 'phase')
ON CONFLICT (id) DO NOTHING;

-- Customers (127): two fictitious customers of Acme's two customer projects, with their contact people, and each
-- project's customer, the customer's reference ("Ihre Referenz") and the contact it goes to ("z. H."). The billing
-- plugin bills them (its seed adds the rates); a database seeded before keeps what was set by hand.
INSERT INTO customers (id, organization_id, name, street, house_number, zip, city, country, email, language)
VALUES
  ('b1000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Fussballverband Muster',
   'Stadionweg', '12', '8044', 'Zürich', 'CH', 'buchhaltung@fussballverband.example', 'de'),
  ('b1000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Banque Exemple SA',
   'Rue du Marché', '5', '1204', 'Genève', 'CH', 'factures@banque.example', 'fr')
ON CONFLICT DO NOTHING;
INSERT INTO customer_contacts (id, organization_id, customer_id, name, role, email, phone, sort)
VALUES
  ('b2000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'b1000000-0000-0000-0000-000000000001',
   'Frau Petra Beispiel', 'Buchhaltung', 'buchhaltung@fussballverband.example', '044 555 20 10', 0),
  ('b2000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'b1000000-0000-0000-0000-000000000001',
   'Herr Marco Vorlage', 'Projektleitung Relaunch', 'projekte@fussballverband.example', '044 555 20 22', 1),
  ('b2000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'b1000000-0000-0000-0000-000000000002',
   'Monsieur Jean Modèle', 'Comptabilité fournisseurs', 'factures@banque.example', '022 555 30 40', 0)
ON CONFLICT DO NOTHING;
-- A supplier (143: customers have a category) and the customers' details as a CRM keeps them, only where unset; then
-- every customer without a number gets the next free one of its organization; a short history of each customer.
INSERT INTO customers (id, organization_id, name, street, house_number, zip, city, country, email, language, category)
VALUES
  ('b1000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Druckerei Beispiel AG',
   'Industriestrasse', '7', '8500', 'Frauenfeld', 'CH', 'auftrag@druckerei.example', 'de', 'supplier')
ON CONFLICT DO NOTHING;
UPDATE customers c SET
  website = COALESCE(c.website, v.website), vat_number = COALESCE(c.vat_number, v.vat), register_number = COALESCE(c.register_number, v.register),
  owner_user_id = COALESCE(c.owner_user_id, (SELECT id FROM users WHERE email = v.owner AND organization_id = c.organization_id))
FROM (VALUES
  ('b1000000-0000-0000-0000-000000000001', 'https://fussballverband.example', 'CHE-100.200.300 MWST', 'CHE-100.200.300', 'marco@acme.com'),
  ('b1000000-0000-0000-0000-000000000002', 'https://banque.example', 'CHE-400.500.600 TVA', 'CHE-400.500.600', 'alice@acme.com'),
  ('b1000000-0000-0000-0000-000000000003', 'https://druckerei.example', 'CHE-700.800.900 MWST', NULL, NULL)
) AS v(id, website, vat, register, owner)
WHERE c.id = v.id::uuid;
UPDATE customers c SET number = n.next
FROM (
  SELECT x.id, COALESCE((SELECT max(number) FROM customers m WHERE m.organization_id = x.organization_id), 0)
    + row_number() OVER (PARTITION BY x.organization_id ORDER BY lower(x.name), x.id) AS next
  FROM customers x WHERE x.number IS NULL
) n
WHERE n.id = c.id;
INSERT INTO customer_notes (id, organization_id, customer_id, project_id, kind, happened_on, subject, body, author_user_id)
SELECT v.id::uuid, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', v.customer_id::uuid, v.project_id::uuid, v.kind, v.day::date, v.subject, v.body,
  (SELECT id FROM users WHERE email = v.author AND organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
FROM (VALUES
  ('b3000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'meeting', '2026-09-15',
   'Kick-off Relaunch', 'Ziele, Termine und Ansprechpersonen geklärt. Nächster Termin: Review der Entwürfe Ende Oktober.', 'marco@acme.com'),
  ('b3000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'call', '2026-10-28',
   'Review der Entwürfe', 'Variante B gewählt; Wunsch nach einer zweiten Sprache (Französisch).', 'marco@acme.com'),
  ('b3000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-000000000002', NULL, 'mail', '2026-11-03',
   'Offerte Status Assessment', 'Offerte zur Pauschale versandt, Zusage per Mail erhalten.', 'alice@acme.com')
) AS v(id, customer_id, project_id, kind, day, subject, body, author)
ON CONFLICT DO NOTHING;
UPDATE projects p SET customer_id = v.customer_id::uuid, customer_reference = v.reference, customer_contact_id = v.contact_id::uuid
FROM (VALUES
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'b1000000-0000-0000-0000-000000000001', 'Auftrag FV-2026-031', 'b2000000-0000-0000-0000-000000000002'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccd', 'b1000000-0000-0000-0000-000000000002', 'PO 4500-1187', 'b2000000-0000-0000-0000-000000000003')
) AS v(project_id, customer_id, reference, contact_id)
WHERE p.id = v.project_id::uuid AND p.customer_id IS NULL;

INSERT INTO project_times (id, user_id, organization_id, project_id, subproject_id, start_time, end_time, comment)
VALUES
  ('99999999-9999-9999-9999-111111111111', '22222222-2222-2222-2222-222222222226', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'dddddddd-dddd-dddd-dddd-dddddddddddd', NOW() - INTERVAL '3 hours', NOW() - INTERVAL '2 hours', 'Homepage hero'),
  ('99999999-9999-9999-9999-222222222222', '22222222-2222-2222-2222-222222222226', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'cccccccc-cccc-cccc-cccc-cccccccccccc', NULL, NOW() - INTERVAL '1 day', NOW() - INTERVAL '1 day' + INTERVAL '90 minutes', 'Bugfix')
ON CONFLICT DO NOTHING;

-- Global (organization_id = NULL) countries, for nationality and address. Migrations already insert
-- them (and `locales`), so on a migrated database this row is a no-op.
INSERT INTO static_data (organization_id, entity, enum_name, "values", translation)
SELECT o.id, 'users', 'countries', '{"CH":"Switzerland","DE":"Germany","FR":"France","IT":"Italy","AT":"Austria","LI":"Liechtenstein","ES":"Spain","PT":"Portugal","GB":"United Kingdom","US":"United States","CZ":"Czechia","SK":"Slovakia","PL":"Poland","OTHER":"Others"}'::jsonb, '{"en":{"CH":"Switzerland","DE":"Germany","FR":"France","IT":"Italy","AT":"Austria","LI":"Liechtenstein","ES":"Spain","PT":"Portugal","GB":"United Kingdom","US":"United States","CZ":"Czechia","SK":"Slovakia","PL":"Poland","OTHER":"Others"},"de":{"CH":"Schweiz","DE":"Deutschland","FR":"Frankreich","IT":"Italien","AT":"Österreich","LI":"Liechtenstein","ES":"Spanien","PT":"Portugal","GB":"Vereinigtes Königreich","US":"Vereinigte Staaten","CZ":"Tschechien","SK":"Slowakei","PL":"Polen","OTHER":"Andere"},"fr":{"CH":"Suisse","DE":"Allemagne","FR":"France","IT":"Italie","AT":"Autriche","LI":"Liechtenstein","ES":"Espagne","PT":"Portugal","GB":"Royaume-Uni","US":"États-Unis","CZ":"Tchéquie","SK":"Slovaquie","PL":"Pologne","OTHER":"Autres"},"it":{"CH":"Svizzera","DE":"Germania","FR":"Francia","IT":"Italia","AT":"Austria","LI":"Liechtenstein","ES":"Spagna","PT":"Portogallo","GB":"Regno Unito","US":"Stati Uniti","CZ":"Cechia","SK":"Slovacchia","PL":"Polonia","OTHER":"Altri"}}'::jsonb
FROM organizations o
WHERE o.id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c')
ON CONFLICT (organization_id, entity, enum_name) DO NOTHING;

-- Existing keys win (`default || current`), so a translation edited since is kept.
UPDATE roles SET translations = '{"de":"Administrator"}'::jsonb || translations WHERE name = 'admin';
UPDATE roles SET translations = '{"de":"Manager"}'::jsonb || translations WHERE name = 'manager';
UPDATE roles SET translations = '{"de":"Benutzer"}'::jsonb || translations WHERE name = 'member';


-- Local passwords of the demo users (users.login; every row of the address): the password is the email's local part
-- (admin@acme.com / admin, adam@acme.com / adam, ...). Lets the web login screen sign in
-- without Keycloak. A password someone changed since is kept (reset-seed restores them all).
UPDATE users u SET login = u.login || jsonb_build_object('password', jsonb_build_object('hash', v.hash))
FROM (VALUES
  ('11111111-1111-1111-1111-111111111111', '$2a$10$gcYrx7XI8py9JpaAsobCFOmJ/o0OmzqFES7pwVIi11v/PUIPoktda'),
  ('22222222-2222-2222-2222-222222222222', '$2a$10$sDt5nGnyeuRLaPxScZLTOu5Ymo5bEi5bjXcICFLrxugvZQlGiA41C'),
  ('22222222-2222-2222-2222-222222222223', '$2a$10$lMAjV/YzxNt39F5nvuD70OrVgQN7wnmj1D4uBTjb8gC5JHMWAtxAu'),
  ('22222222-2222-2222-2222-222222222224', '$2a$10$5eHdX767Cv5FlZRrxcfoW.e0ev4Hrv5/bt9h3oizMn0Xar22Zs7cm'),
  ('22222222-2222-2222-2222-222222222225', '$2a$10$PaOV5WVXSdHULNumYa/5Aulw.M542lTPczfZxSPPFRJl3dSAawTPC'),
  ('22222222-2222-2222-2222-222222222226', '$2a$10$2PPuwC7fbSihPj1JprqLteAABeVc4JbtI7FsugBNEdmoLbGYC5Him'),
  ('22222222-2222-2222-2222-222222222227', '$2a$10$JJiF5sk1UDoMJ.V4rRWDzOil.oagGttPZh9WKuSob4QsedJ7xWnyq'),
  ('22222222-2222-2222-2222-222222222228', '$2a$10$O3mA43NN4tORWX04scyVVuXR.eH1SF3KkUac5oyyBNHtUsPL537wO'),
  ('22222222-2222-2222-2222-222222222229', '$2a$10$S5aqyeKXfmuO2f3.dXAq4eTJ/kUDNrrTzo8aaylhKmmr58Zbb8ox6'),
  ('22222222-2222-2222-2222-22222222222a', '$2a$10$L5y6XsIJ0kJxmf.Q0dM6n.ItdmYxhWoqMEReNvwkjofC9H6kpnXlu')
) AS v(id, hash)
WHERE u.email = (SELECT email FROM users WHERE id = v.id::uuid) AND NOT u.login ? 'password';
-- In case you need to force.... DO UPDATE SET password_hash = EXCLUDED.password_hash;
-- The demo accounts' addresses count as proven (a password login needs it, 132). Only while unset.
-- real time: an account's proof is a technical fact
UPDATE users SET email_verified_at = now() WHERE email LIKE '%@acme.com' AND email_verified_at IS NULL;

-- Demo-account dropdown on the login screen (GET /auth/demo-accounts, public). Global row.
-- Key = dropdown order; value = a JSON string {name, user, password}, kept a string so the
-- Admin Settings static-data editor (flat key -> text) can still show and edit it.
-- Only seeded databases have this row, so production login screens show no dropdown. The other
-- demo users still sign in by typing their email and password.
INSERT INTO instance_settings (key, "values")
VALUES ('login.demo_accounts', '{
  "01": "{\"name\":\"Admin (Acme)\",\"user\":\"admin@acme.com\",\"password\":\"admin\"}",
  "02": "{\"name\":\"Manager (Acme)\",\"user\":\"marta@acme.com\",\"password\":\"marta\"}",
  "03": "{\"name\":\"HR User (Acme)\",\"user\":\"ulla@acme.com\",\"password\":\"ulla\"}",
  "04": "{\"name\":\"User (Acme)\",\"user\":\"ueli@acme.com\",\"password\":\"ueli\"}",
  "05": "{\"name\":\"Team Lead (Acme)\",\"user\":\"marco@acme.com\",\"password\":\"marco\"}"
}'::jsonb)
ON CONFLICT (key) DO NOTHING;
-- Entries added since (only where the key is missing).
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('05', '{"name":"Team Lead (Acme)","user":"marco@acme.com","password":"marco"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '05');
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('06', '{"name":"Finance (Acme)","user":"fido@acme.com","password":"fido"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '06');
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('07', '{"name":"Super (Acme: owner, admin, HR, manager, finance)","user":"super@acme.com","password":"super"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '07');

-- Pending invitation for the login screen's "invited user" demo (token: dev-invite-0001).
INSERT INTO organization_invitations (organization_id, email, role_id, token, invited_by_user_id, status, expires_at)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'invited@acme.com', r.id, 'dev-invite-0001', '11111111-1111-1111-1111-111111111111', 'pending', '2030-01-01T00:00:00Z'
FROM roles r
WHERE r.organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND r.name = 'member'
ON CONFLICT DO NOTHING;

-- Weekly schedules (work_schedules, HR's "Arbeitszeitmodell"): everyone at Acme and Globx full time from their start,
-- Monday to Friday 8 hours; Uma part time, 70%: Monday to Wednesday full days, Thursday morning, Friday off. The
-- history below follows them (attendance on scheduled days only, scaled to the day's minutes; vacation in full-time
-- days, the entitlement by workload).
INSERT INTO work_schedules (id, organization_id, user_id, valid_from, workload_percent, day_minutes)
SELECT md5('worktime3-demo-schedule:' || m.organization_id || ':' || m.user_id)::uuid, m.organization_id, m.user_id,
       COALESCE(m.start_date, m.joined_at::date),
       CASE WHEN u.email = 'uma@acme.com' THEN 70 ELSE 100 END,
       CASE WHEN u.email = 'uma@acme.com' THEN ARRAY[480, 480, 480, 240, 0, 0, 0] ELSE ARRAY[480, 480, 480, 480, 480, 0, 0] END
FROM organization_memberships m JOIN users u ON u.id = m.user_id
WHERE m.organization_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee')
  AND COALESCE(m.start_date, m.joined_at::date) IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM work_schedules w WHERE w.organization_id = m.organization_id AND w.user_id = m.user_id)
ON CONFLICT DO NOTHING;

-- Demo history for every active Acme member, from their employment start date until yesterday
-- (Europe/Zurich): absences, attendance, project time and both monthly timesheets. Plugins add
-- theirs in their own seed.sql, run after this file in the same transaction, so they can use the
-- pg_temp.seed_* helpers defined below (plugins/expenses/seed.sql: expenses and expense reports).
--
--   * Absences (past only, approved): up to 25 vacation days a year, the entitlement (prorated in
--     the first year): 20-30 are planned and the blocks beyond it left out, so no balance is negative,
--     as a two-week summer holiday, a one-week break and single or short days, sometimes a half
--     day; plus a few sick days. The year's plan does not depend on today, so a later re-seed
--     only adds the blocks that have since passed. Untaken or extra days carry over (the
--     balances compute that).
--   * Attendance (work_times) on every working day without a full-day absence: 1 session on 15%
--     of the days, 2 on 60%, 3 on 20%, 4 on 5%; 7-9 hours a day around the 8-hour target, about
--     half on half-day absences.
--     Working days skip weekends and Zurich's public holidays (Acme's holidayRegion).
--   * Project time: 1-2 entries a day on a project (and subproject), 80-100% of that day's
--     attendance, never more.
--   * Timesheets: every month before the current one is submitted and approved, the working-time
--     one by the manager in force (the API closes it into work_time_months when balances are
--     read), the project one by the project's owner. The current month stays open.
--
-- Pseudo-random but deterministic: values come from md5 of a key (person, day, purpose), and ids
-- are md5-derived too, so a re-run inserts nothing twice. A day on which the person already has
-- attendance or project time (real data, older demo data) is left alone, and so is an absence
-- that would overlap another one or recorded attendance.

CREATE FUNCTION pg_temp.seed_rnd(key text) RETURNS double precision LANGUAGE sql IMMUTABLE AS
$$ SELECT ('x' || substr(md5(key), 1, 8))::bit(32)::bigint / 4294967296.0 $$;

CREATE FUNCTION pg_temp.seed_id(key text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
$$ SELECT md5('worktime3-demo-history:' || key)::uuid $$;

-- Easter Sunday (anonymous Gregorian algorithm, as packages/shared/src/worktime.ts).
CREATE FUNCTION pg_temp.seed_easter(y int) RETURNS date LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE a int; b int; c int; d int; e int; f int; g int; h int; i int; k int; l int; m int;
BEGIN
  a := y % 19; b := y / 100; c := y % 100; d := b / 4; e := b % 4; f := (b + 8) / 25;
  g := (b - f + 1) / 3; h := (19 * a + b - d - g + 15) % 30; i := c / 4; k := c % 4;
  l := (32 + 2 * e + 2 * i - h - k) % 7; m := (a + 11 * h + 22 * l) / 451;
  RETURN make_date(y, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1);
END $$;

-- A working day clock Acme: Monday-Friday and not a Zurich public holiday.
CREATE FUNCTION pg_temp.seed_workday(day date) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE e date := pg_temp.seed_easter(extract(year FROM day)::int); md text := to_char(day, 'MM-DD');
BEGIN
  RETURN extract(isodow FROM day) < 6
    AND md NOT IN ('01-01', '01-02', '05-01', '08-01', '12-25', '12-26')
    AND day NOT IN (e - 2, e + 1, e + 39, e + 50);
END $$;

-- A person's scheduled minutes on a working day (their work_schedules row in force; full time without one), 0 on others.
CREATE FUNCTION pg_temp.seed_minutes(org uuid, person uuid, day date) RETURNS int LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN NOT pg_temp.seed_workday(day) THEN 0 ELSE COALESCE(
    (SELECT w.day_minutes[extract(isodow FROM day)::int] FROM work_schedules w
     WHERE w.organization_id = org AND w.user_id = person AND w.valid_from <= day ORDER BY w.valid_from DESC LIMIT 1), 480) END
$$;

-- A person's workload in percent on a date (100 without a schedule).
CREATE FUNCTION pg_temp.seed_workload(org uuid, person uuid, day date) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT COALESCE((SELECT w.workload_percent FROM work_schedules w
    WHERE w.organization_id = org AND w.user_id = person AND w.valid_from <= greatest(day, w.valid_from) ORDER BY (w.valid_from <= day) DESC, w.valid_from DESC LIMIT 1), 100)
$$;

-- The manager in force for a person on a date (employee_assignments), else their first one.
CREATE FUNCTION pg_temp.seed_manager(org uuid, person uuid, day date) RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT manager_user_id FROM employee_assignments
  WHERE organization_id = org AND user_id = person
  ORDER BY (valid_from <= day) DESC, CASE WHEN valid_from <= day THEN valid_from END DESC NULLS LAST, valid_from
  LIMIT 1
$$;

-- The last of `n` working days starting clock the first working day on or after `day`.
CREATE FUNCTION pg_temp.seed_span_end(day date, n int) RETURNS date LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE d date := day; counted int := 0;
BEGIN
  LOOP
    IF pg_temp.seed_workday(d) THEN
      counted := counted + 1;
      EXIT WHEN counted >= n;
    END IF;
    d := d + 1;
  END LOOP;
  RETURN d;
END $$;

CREATE FUNCTION pg_temp.seed_next_workday(day date) RETURNS date LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE d date := day;
BEGIN
  WHILE NOT pg_temp.seed_workday(d) LOOP d := d + 1; END LOOP;
  RETURN d;
END $$;

DO $$
DECLARE
  org constant uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  tz constant text := 'Europe/Zurich';
  today constant date := (now() AT TIME ZONE 'Europe/Zurich')::date;
  -- Projects and their subprojects (seeded above); comments per project.
  projects constant uuid[] := ARRAY['cccccccc-cccc-cccc-cccc-cccccccccccc', 'cccccccc-cccc-cccc-cccc-cccccccccccd', 'cccccccc-cccc-cccc-cccc-ccccccccccce']::uuid[];
  subprojects constant text[] := ARRAY[
    'dddddddd-dddd-dddd-dddd-dddddddddddd,dddddddd-dddd-dddd-dddd-ddddddddddd1',
    'dddddddd-dddd-dddd-dddd-ddddddddddd2,',
    'dddddddd-dddd-dddd-dddd-ddddddddddd3,dddddddd-dddd-dddd-dddd-ddddddddddd4'];
  comments constant text[] := ARRAY[
    'Workshop with the client|Wireframes|Frontend implementation|Code review|Bugfixing|Release preparation|Status meeting',
    'Tenant assessment|Interviews with IT|Licence analysis|Migration plan|Report writing|Steering committee',
    'Data migration scripts|Requirements|Testing|Documentation|Team meeting|Vendor evaluation'];
  p record;
  y int;
  k int;
  attempt int;
  key text;
  range_start date;
  range_end date;
  vacation numeric;
  allowance numeric;
  scheduled int;
  granted numeric;
  days_off numeric;
  left_days numeric;
  block_days int;
  s date;
  e date;
  plan_start date[];
  plan_end date[];
  plan_type text[];
  plan_half boolean[];
  ok boolean;
  day date;
  half boolean;
  sessions int;
  total int;
  weights double precision[];
  weight_sum double precision;
  minutes int[];
  starts timestamp[];
  clock timestamp;
  has_project boolean;
  used int;
  r double precision;
  project_total int;
  entries int;
  first_minutes int;
  main int;
  other int;
  pick int;
  subs text[];
  t_start timestamp;
  t_end timestamp;
BEGIN
  FOR p IN
    SELECT m.user_id, COALESCE(m.start_date, m.joined_at::date) AS start_date
    FROM organization_memberships m
    JOIN users u ON u.id = m.user_id AND u.status = 'active'
    WHERE m.organization_id = org AND m.status = 'active' AND COALESCE(m.start_date, m.joined_at::date) IS NOT NULL
    ORDER BY m.user_id
  LOOP
    ------------------------------------------------------------------------------------------
    -- Absences, planned per calendar year, inserted once they are over.
    FOR y IN extract(year FROM p.start_date)::int .. extract(year FROM today)::int LOOP
      range_start := greatest(p.start_date, make_date(y, 1, 1));
      range_end := make_date(y, 12, 31);
      key := p.user_id || ':' || y;
      vacation := round((20 + floor(pg_temp.seed_rnd(key || ':vacation') * 11)) * (range_end - range_start + 1) / (make_date(y, 12, 31) - make_date(y, 1, 1) + 1.0));
      left_days := vacation;
      plan_start := '{}'; plan_end := '{}'; plan_type := '{}'; plan_half := '{}';
      k := 0;
      -- Two weeks in summer, one week elsewhere, then 1-3 days clock a time; one half day sometimes.
      WHILE left_days > 0 AND k < 40 LOOP
        k := k + 1;
        block_days := CASE
          WHEN k = 1 AND left_days >= 10 THEN 10
          WHEN k = 2 AND left_days >= 5 THEN 5
          ELSE floor(least(left_days, 1 + floor(pg_temp.seed_rnd(key || ':len:' || k) * 3)))::int END;
        -- A half day sometimes, and always for a last half day left.
        half := left_days < 1 OR (k > 2 AND pg_temp.seed_rnd(key || ':half:' || k) < 0.12);
        IF half THEN block_days := 1; END IF;
        ok := false;
        FOR attempt IN 1 .. 25 LOOP
          r := pg_temp.seed_rnd(key || ':start:' || k || ':' || attempt);
          IF block_days = 10 THEN
            s := make_date(y, 7, 1) + floor(r * 50)::int;   -- July / August
          ELSIF block_days = 5 AND r < 0.5 THEN
            s := make_date(y, 2, 1) + floor(r * 2 * 80)::int; -- February - April
          ELSIF block_days = 5 THEN
            s := make_date(y, 9, 20) + floor((r - 0.5) * 2 * 90)::int; -- autumn / Christmas
          ELSE
            s := make_date(y, 1, 1) + floor(r * 365)::int;
          END IF;
          IF block_days >= 5 THEN s := s - (extract(isodow FROM s)::int - 1); END IF; -- a Monday
          s := pg_temp.seed_next_workday(greatest(s, range_start));
          e := pg_temp.seed_span_end(s, block_days);
          CONTINUE WHEN e > range_end;
          CONTINUE WHEN EXISTS (SELECT 1 FROM generate_subscripts(plan_start, 1) i WHERE plan_start[i] <= e + 1 AND plan_end[i] >= s - 1);
          ok := true;
          EXIT;
        END LOOP;
        IF ok THEN
          plan_start := plan_start || s; plan_end := plan_end || e;
          plan_type := plan_type || 'vacation'::text; plan_half := plan_half || half;
        END IF;
        left_days := left_days - CASE WHEN half THEN 0.5 ELSE block_days END;
      END LOOP;
      -- 0-3 sick spells of 1-3 working days.
      FOR k IN 1 .. floor(pg_temp.seed_rnd(key || ':sick') * 4)::int LOOP
        FOR attempt IN 1 .. 10 LOOP
          s := pg_temp.seed_next_workday(make_date(y, 1, 1) + floor(pg_temp.seed_rnd(key || ':sick:' || k || ':' || attempt) * 365)::int);
          e := pg_temp.seed_span_end(s, 1 + floor(pg_temp.seed_rnd(key || ':sicklen:' || k) * 3)::int);
          CONTINUE WHEN s < range_start OR e > range_end;
          CONTINUE WHEN EXISTS (SELECT 1 FROM generate_subscripts(plan_start, 1) i WHERE plan_start[i] <= e + 1 AND plan_end[i] >= s - 1);
          plan_start := plan_start || s; plan_end := plan_end || e;
          plan_type := plan_type || 'sickness'::text; plan_half := plan_half || false;
          EXIT;
        END LOOP;
      END LOOP;

      -- Never more vacation than the year's entitlement (25 days, Acme's default, prorated from the start).
      -- Left out here and not in the plan, so a database seeded before gains no rows on a re-seed; counted
      -- over the whole year, future blocks included, so the result does not depend on today.
      allowance := 25.0 * (range_end - range_start + 1) / (make_date(y, 12, 31) - make_date(y, 1, 1) + 1)
        * pg_temp.seed_workload(org, p.user_id, range_start) / 100;
      granted := 0;
      FOR k IN 1 .. coalesce(array_length(plan_start, 1), 0) LOOP
        s := plan_start[k]; e := plan_end[k];
        -- Nothing scheduled in the span (a part-timer's free day): no absence.
        CONTINUE WHEN (SELECT sum(pg_temp.seed_minutes(org, p.user_id, g::date)) FROM generate_series(s, e, INTERVAL '1 day') g) = 0;
        IF plan_type[k] = 'vacation' THEN
          -- In full-time days: what the days were scheduled for.
          days_off := CASE WHEN plan_half[k] THEN 0.5
            ELSE (SELECT sum(pg_temp.seed_minutes(org, p.user_id, g::date)) / 480.0 FROM generate_series(s, e, INTERVAL '1 day') g) END;
          CONTINUE WHEN granted + days_off > allowance;
          granted := granted + days_off;
        END IF;
        CONTINUE WHEN e >= today;
        CONTINUE WHEN EXISTS (
          SELECT 1 FROM absences a
          WHERE a.user_id = p.user_id AND a.organization_id = org AND a.date_start <= e AND a.date_end >= s
            AND a.id <> pg_temp.seed_id(key || ':absence:' || s));
        CONTINUE WHEN EXISTS (
          SELECT 1 FROM work_times w
          WHERE w.user_id = p.user_id
            AND w.check_in >= (s::timestamp AT TIME ZONE tz) AND w.check_in < ((e + 1)::timestamp AT TIME ZONE tz)
            AND NOT plan_half[k]);
        INSERT INTO absences (id, organization_id, user_id, date_start, date_end, status, reviewed_by_user_id, reviewed_at, note, absence_type, half_day)
        VALUES (
          pg_temp.seed_id(key || ':absence:' || s), org, p.user_id, s, e, 'approved',
          CASE WHEN plan_type[k] = 'vacation' THEN pg_temp.seed_manager(org, p.user_id, s) END,
          CASE WHEN plan_type[k] = 'vacation' THEN ((s - 21)::timestamp + TIME '10:15') AT TIME ZONE tz ELSE ((s)::timestamp + TIME '08:05') AT TIME ZONE tz END,
          CASE WHEN plan_type[k] = 'sickness' THEN 'Flu' WHEN e - s >= 7 THEN 'Summer holidays' END,
          plan_type[k], plan_half[k])
        ON CONFLICT (id) DO NOTHING;
      END LOOP;
    END LOOP;

    ------------------------------------------------------------------------------------------
    -- Attendance and project time, day by day.
    FOR day IN SELECT g::date FROM generate_series(p.start_date, today - 1, INTERVAL '1 day') AS g LOOP
      scheduled := pg_temp.seed_minutes(org, p.user_id, day);
      CONTINUE WHEN scheduled = 0;
      CONTINUE WHEN EXISTS (
        SELECT 1 FROM work_times w
        WHERE w.user_id = p.user_id AND w.check_in >= (day::timestamp AT TIME ZONE tz) AND w.check_in < ((day + 1)::timestamp AT TIME ZONE tz));
      has_project := EXISTS (
        SELECT 1 FROM project_times t
        WHERE t.user_id = p.user_id AND t.start_time >= (day::timestamp AT TIME ZONE tz) AND t.start_time < ((day + 1)::timestamp AT TIME ZONE tz));
      half := false;
      SELECT a.half_day INTO half FROM absences a
      WHERE a.user_id = p.user_id AND a.organization_id = org AND a.status = 'approved' AND day BETWEEN a.date_start AND a.date_end
      ORDER BY a.half_day LIMIT 1;
      IF FOUND AND NOT half THEN CONTINUE; END IF;
      half := coalesce(half, false);

      key := p.user_id || ':' || day;
      r := pg_temp.seed_rnd(key || ':sessions');
      IF half THEN
        sessions := CASE WHEN r < 0.5 THEN 1 ELSE 2 END;
        total := 225 + floor(pg_temp.seed_rnd(key || ':total') * 40)::int;
      ELSE
        sessions := CASE WHEN r < 0.15 THEN 1 WHEN r < 0.75 THEN 2 WHEN r < 0.95 THEN 3 ELSE 4 END;
        -- Around the 8-hour target (7:12 - 8:48), plus a small habit per person (-4 to +4
        -- minutes a day), so overtime balances drift apart without running away.
        total := 432 + floor(pg_temp.seed_rnd(p.user_id || ':habit') * 9)::int - 4 + floor(pg_temp.seed_rnd(key || ':total') * 97)::int;
      END IF;
      -- A part-time day: in proportion to what it is scheduled for (one session on a short one).
      IF scheduled <> 480 THEN
        total := round(total * scheduled / 480.0)::int;
        IF scheduled < 300 THEN sessions := 1; END IF;
      END IF;
      weights := '{}'; weight_sum := 0;
      FOR k IN 1 .. sessions LOOP
        weights := weights || (0.6 + pg_temp.seed_rnd(key || ':w:' || k) * 0.8);
        weight_sum := weight_sum + weights[k];
      END LOOP;
      minutes := '{}'; starts := '{}'; used := 0;
      clock := day + TIME '07:00' + make_interval(mins => floor(pg_temp.seed_rnd(key || ':start') * 91)::int);
      FOR k IN 1 .. sessions LOOP
        minutes := minutes || CASE WHEN k = sessions THEN total - used ELSE floor(total * weights[k] / weight_sum)::int END;
        used := used + minutes[k];
        IF k > 1 THEN
          -- The lunch break sits in the middle of the day; other breaks are short.
          clock := clock + make_interval(mins => CASE WHEN k = sessions / 2 + 1 THEN 30 + floor(pg_temp.seed_rnd(key || ':gap:' || k) * 31)::int
                                                 ELSE 5 + floor(pg_temp.seed_rnd(key || ':gap:' || k) * 21)::int END);
        END IF;
        starts := starts || clock;
        INSERT INTO work_times (id, user_id, organization_id, check_in, check_out)
        VALUES (pg_temp.seed_id(key || ':work:' || k), p.user_id, org, clock AT TIME ZONE tz, (clock + make_interval(mins => minutes[k])) AT TIME ZONE tz)
        ON CONFLICT (id) DO NOTHING;
        clock := clock + make_interval(mins => minutes[k]);
      END LOOP;

      -- Project time: the month's main project, sometimes a second one; 80-100% of attendance in
      -- whole 5 minutes, the first entry from the first check-in, the second from the next one.
      CONTINUE WHEN has_project;
      project_total := (floor(total * (0.8 + pg_temp.seed_rnd(key || ':ptotal') * 0.2) / 5) * 5)::int;
      entries := CASE WHEN pg_temp.seed_rnd(key || ':entries') < 0.5 OR project_total < 60 THEN 1 ELSE 2 END;
      first_minutes := CASE WHEN entries = 1 THEN project_total
                            ELSE (round(project_total * (0.35 + pg_temp.seed_rnd(key || ':split') * 0.3) / 5) * 5)::int END;
      main := 1 + floor(pg_temp.seed_rnd(p.user_id || ':' || to_char(day, 'YYYY-MM') || ':main') * 3)::int;
      other := 1 + (main + floor(pg_temp.seed_rnd(key || ':other') * 2)::int) % 3;
      t_start := starts[1];
      FOR k IN 1 .. entries LOOP
        pick := CASE WHEN k = 1 THEN main ELSE other END;
        IF k = 2 THEN t_start := greatest(coalesce(starts[2], t_end), t_end); END IF;
        t_end := t_start + make_interval(mins => CASE WHEN k = 1 THEN first_minutes ELSE project_total - first_minutes END);
        subs := string_to_array(subprojects[pick], ',');
        INSERT INTO project_times (id, user_id, organization_id, project_id, subproject_id, start_time, end_time, comment)
        VALUES (
          pg_temp.seed_id(key || ':project:' || k), p.user_id, org, projects[pick],
          nullif(subs[1 + floor(pg_temp.seed_rnd(key || ':sub:' || k) * array_length(subs, 1))::int], '')::uuid,
          t_start AT TIME ZONE tz, t_end AT TIME ZONE tz,
          (string_to_array(comments[pick], '|'))[1 + floor(pg_temp.seed_rnd(key || ':comment:' || k) * 6)::int])
        ON CONFLICT (id) DO NOTHING;
      END LOOP;
    END LOOP;
  END LOOP;
END $$;

-- Item texts (129) of the time on Acme's customer projects, for the invoices' hours report: the demo's comments read
-- as work done for the customer, so they serve as the text too. Only where none is set yet.
UPDATE project_times t SET description = t.comment
FROM projects p
WHERE p.id = t.project_id AND p.organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND p.customer_id IS NOT NULL
  AND t.description IS NULL AND t.comment IS NOT NULL;

-- Last month still open for Ueli and Uma (see the timesheets below).
CREATE FUNCTION pg_temp.seed_last_month_open(person uuid, month date) RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT person IN ('22222222-2222-2222-2222-222222222227', '22222222-2222-2222-2222-222222222228')
          AND month = (date_trunc('month', (now() AT TIME ZONE 'Europe/Zurich')::date) - INTERVAL '1 month')::date
          AND extract(month FROM (now() AT TIME ZONE 'Europe/Zurich')::date) <> 1 $$;

-- Working-time timesheets: every month from the start month to last month, submitted on the
-- 1st-2nd of the next month and approved by the manager in force clock the month's end. Except that
-- Ueli and Uma have not submitted last month yet (so the month-end close has something open), as long
-- as last month is in this year (last year must be complete to close it).
INSERT INTO timesheet_periods (id, organization_id, user_id, period_start, period_end, status, submitted_at, reviewed_by_user_id, reviewed_at)
SELECT pg_temp.seed_id(m.user_id || ':timesheet:' || mo::date), m.organization_id, m.user_id, mo::date, (mo + INTERVAL '1 month')::date, 'approved',
       least(now(), ((mo + INTERVAL '1 month')::timestamp + TIME '17:30') AT TIME ZONE 'Europe/Zurich'),
       pg_temp.seed_manager(m.organization_id, m.user_id, (mo + INTERVAL '1 month - 1 day')::date),
       least(now(), ((mo + INTERVAL '1 month 2 days')::timestamp + TIME '09:10') AT TIME ZONE 'Europe/Zurich')
FROM organization_memberships m
JOIN users u ON u.id = m.user_id AND u.status = 'active'
CROSS JOIN LATERAL generate_series(date_trunc('month', COALESCE(m.start_date, m.joined_at::date)),
                                   date_trunc('month', (now() AT TIME ZONE 'Europe/Zurich')::date) - INTERVAL '1 month',
                                   INTERVAL '1 month') AS mo
WHERE m.organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND m.status = 'active'
  AND NOT pg_temp.seed_last_month_open(m.user_id, mo::date)
ON CONFLICT (organization_id, user_id, period_start) DO NOTHING;

-- Project timesheets: one per person, project and month with project time before this month,
-- approved by the project's owner.
INSERT INTO project_time_periods (id, organization_id, user_id, project_id, period_start, period_end, status, submitted_at, reviewed_by_user_id, reviewed_at)
SELECT pg_temp.seed_id(t.user_id || ':project-timesheet:' || t.project_id || ':' || t.month), t.organization_id, t.user_id, t.project_id,
       t.month, (t.month + INTERVAL '1 month')::date, 'approved',
       least(now(), ((t.month + INTERVAL '1 month')::timestamp + TIME '17:35') AT TIME ZONE 'Europe/Zurich'),
       COALESCE(pr.owner_user_id, t.user_id),
       least(now(), ((t.month + INTERVAL '1 month 3 days')::timestamp + TIME '11:00') AT TIME ZONE 'Europe/Zurich')
FROM (
  SELECT DISTINCT pt.user_id, pt.organization_id, pt.project_id, date_trunc('month', pt.start_time AT TIME ZONE 'Europe/Zurich')::date AS month
  FROM project_times pt
  WHERE pt.organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND pt.project_id IS NOT NULL
    AND pt.start_time < (date_trunc('month', now() AT TIME ZONE 'Europe/Zurich') AT TIME ZONE 'Europe/Zurich')
) t
JOIN projects pr ON pr.id = t.project_id
WHERE NOT pg_temp.seed_last_month_open(t.user_id, t.month)
ON CONFLICT (organization_id, user_id, project_id, period_start) DO NOTHING;

-- Flows (module "flows"): a few demo Free Flows to HR and to line managers, with their threads.
-- Fixed ids, so re-seeding adds nothing.
INSERT INTO flows (id, organization_id, requester_user_id, target_kind, target_department_id, subject, status, assignee_user_id, opened_at, last_activity_at, resolved_at, archived_at) VALUES
  ('eeee0000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222227', 'department', 'dddddddd-0000-0000-0000-000000000002',
   'New home address', 'in_progress', '22222222-2222-2222-2222-222222222226', now() - interval '3 days', now() - interval '2 days', NULL, NULL),
  ('eeee0000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222228', 'department', 'dddddddd-0000-0000-0000-000000000002',
   'Question about my payslip', 'open', NULL, now() - interval '5 hours', now() - interval '5 hours', NULL, NULL),
  ('eeee0000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222227', 'manager', NULL,
   'Home office on Fridays', 'open', NULL, now() - interval '1 day', now() - interval '1 day', NULL, NULL),
  ('eeee0000-0000-0000-0000-000000000004', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222224', 'manager', NULL,
   'Training budget for the sales team', 'resolved', '22222222-2222-2222-2222-222222222223', now() - interval '20 days', now() - interval '14 days', now() - interval '14 days', now() - interval '14 days')
ON CONFLICT DO NOTHING;

INSERT INTO flow_messages (id, flow_id, author_user_id, kind, body, data, posted_at) VALUES
  ('eeee1111-0000-0000-0000-000000000001', 'eeee0000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222227', 'message',
   E'Hello HR,\nI moved last weekend. My new address is Bahnhofstrasse 12, 8001 Zürich. Could you update it?', '{}', now() - interval '3 days'),
  ('eeee1111-0000-0000-0000-000000000002', 'eeee0000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222226', 'event', NULL,
   '{"assignee": "22222222-2222-2222-2222-222222222226", "status": "in_progress"}', now() - interval '2 days 1 hour'),
  ('eeee1111-0000-0000-0000-000000000003', 'eeee0000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222226', 'message',
   'Thanks Ueli. Please also send the change through My data so it is recorded; I will approve it right away.', '{}', now() - interval '2 days'),
  ('eeee1111-0000-0000-0000-000000000004', 'eeee0000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222228', 'message',
   'My last payslip shows fewer overtime hours than my timesheet. Could someone check it?', '{}', now() - interval '5 hours'),
  ('eeee1111-0000-0000-0000-000000000005', 'eeee0000-0000-0000-0000-000000000003', '22222222-2222-2222-2222-222222222227', 'message',
   'Could I work from home on Fridays from next month on?', '{}', now() - interval '1 day'),
  ('eeee1111-0000-0000-0000-000000000006', 'eeee0000-0000-0000-0000-000000000004', '22222222-2222-2222-2222-222222222224', 'message',
   'We would like to book a negotiation training for the sales team (CHF 4,800). Is there budget left this year?', '{}', now() - interval '20 days'),
  ('eeee1111-0000-0000-0000-000000000007', 'eeee0000-0000-0000-0000-000000000004', '22222222-2222-2222-2222-222222222223', 'message',
   'Yes, approved. Go ahead and book it.', '{}', now() - interval '14 days'),
  ('eeee1111-0000-0000-0000-000000000008', 'eeee0000-0000-0000-0000-000000000004', '22222222-2222-2222-2222-222222222223', 'event', NULL,
   '{"status": "resolved"}', now() - interval '14 days'),
  ('eeee1111-0000-0000-0000-000000000009', 'eeee0000-0000-0000-0000-000000000004', '22222222-2222-2222-2222-222222222223', 'event', NULL,
   '{"archived": true}', now() - interval '14 days')
ON CONFLICT DO NOTHING;

-- Flow type, urgency and link (069). Only fills in what is still unset, so re-seeding changes nothing.
UPDATE flows r SET flow_type = v.flow_type, urgent = v.urgent, link_url = v.link_url
FROM (VALUES
  ('eeee0000-0000-0000-0000-000000000001'::uuid, 'service', false, NULL),
  ('eeee0000-0000-0000-0000-000000000002'::uuid, 'support', true, 'https://intranet.acme.example/payroll/2026-10'),
  ('eeee0000-0000-0000-0000-000000000003'::uuid, 'other', false, NULL),
  ('eeee0000-0000-0000-0000-000000000004'::uuid, 'service', false, NULL)
) AS v(id, flow_type, urgent, link_url)
WHERE r.id = v.id AND r.flow_type IS NULL;

-- A flow type with its own fields and set steps (Admin settings -> Flow designer): "Materialbestellung". Acme gets a
-- Frontdesk department (code frontdesk, led by Admin), its own copy of the flow types with "material", the type's
-- fields (form flow.material: article, quantity, amount) and its workflow: the manager approves, finance too above
-- CHF 500, then Frontdesk orders in the web shop and hands the goods over. Only where nothing is there yet.
INSERT INTO departments (id, organization_id, name, leader_user_id, sort_order, code)
VALUES ('dddddddd-0000-0000-0000-000000000006', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Frontdesk', '11111111-1111-1111-1111-111111111111', 6, 'frontdesk')
ON CONFLICT DO NOTHING;

-- Acme's list holds only "material" here; the template's flow types join it after the seed (npm run db:templates).
INSERT INTO static_data (organization_id, entity, enum_name, "values", translation)
VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'flows', 'flow_type', '{}'::jsonb, '{}'::jsonb)
ON CONFLICT DO NOTHING;
UPDATE static_data SET
  "values" = "values" || '{"material": {"sort": 5}}'::jsonb,
  translation = jsonb_build_object(
    'de', COALESCE(translation->'de', '{}'::jsonb) || '{"material": "Materialbestellung"}'::jsonb,
    'en', COALESCE(translation->'en', '{}'::jsonb) || '{"material": "Material order"}'::jsonb,
    'fr', COALESCE(translation->'fr', '{}'::jsonb) || '{"material": "Commande de matériel"}'::jsonb,
    'it', COALESCE(translation->'it', '{}'::jsonb) || '{"material": "Ordine di materiale"}'::jsonb)
WHERE organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND entity = 'flows' AND enum_name = 'flow_type'
  AND NOT "values" ? 'material';

INSERT INTO field_config (organization_id, form_id, field_key, is_custom, config) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'flow.material', 'artikel', TRUE,
   '{"type": "text", "group": "custom", "order": 10, "width": "l", "required": true, "caption": {"de": "Artikel", "en": "Article", "fr": "Article", "it": "Articolo"}}'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'flow.material', 'menge', TRUE,
   '{"type": "number", "group": "custom", "order": 20, "width": "s", "min": 1, "caption": {"de": "Menge", "en": "Quantity", "fr": "Quantité", "it": "Quantità"}}'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'flow.material', 'betrag', TRUE,
   '{"type": "number", "group": "custom", "order": 30, "width": "s", "min": 0, "caption": {"de": "Betrag (CHF)", "en": "Amount (CHF)", "fr": "Montant (CHF)", "it": "Importo (CHF)"}}')
ON CONFLICT DO NOTHING;

INSERT INTO workflow_definitions (organization_id, name, description, steps, config)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'flow:material', 'A flow of a type with set steps: its steps, one after the other.', '[]'::jsonb,
  '{"version": 1, "steps": [
     {"key": "manager", "do": ["review"], "assignTo": "manager", "reject": "back",
      "label": {"de": "Prüfung Vorgesetzte", "en": "Manager review", "fr": "Contrôle du supérieur", "it": "Verifica del superiore"}},
     {"key": "finance", "do": ["review"], "assignTo": "department:finance", "when": {"field.betrag": {"gt": 500}}, "reject": "back",
      "label": {"de": "Prüfung Finanzen", "en": "Finance review", "fr": "Contrôle des finances", "it": "Verifica delle finanze"}},
     {"key": "order", "do": ["task"], "assignTo": "department:frontdesk", "reject": "back",
      "label": {"de": "Im Webshop bestellen", "en": "Order in the web shop", "fr": "Commander en ligne", "it": "Ordinare online"}},
     {"key": "handover", "do": ["task"], "assignTo": "department:frontdesk", "reject": "none",
      "label": {"de": "Ware übergeben", "en": "Hand over the goods", "fr": "Remettre la marchandise", "it": "Consegnare la merce"}}
   ]}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM workflow_definitions WHERE organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND name = 'flow:material');

-- Open requests on the Workflow page: a vacation request each from Ueli (to Marco) and Ulla (to Marta),
-- about six weeks ahead, with the workflow the API creates on submit (absences.controller.ts, same
-- steps; the definition is the one the API keeps by name). Only absences without a workflow get one.
INSERT INTO workflow_definitions (organization_id, name, description, steps)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'approve absence', 'A vacation request awaiting the employee''s manager to approve or reject it.',
       '[{"key": "manager_review", "label": "Manager review", "assignTo": "manager", "onApprove": {"action": "absence.approve"}, "onReject": {"action": "absence.reject"}, "source": "Vacation Request", "source_name": "getAbsenceTitle"}]'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM workflow_definitions WHERE organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND name = 'approve absence');

INSERT INTO absences (id, organization_id, user_id, date_start, date_end, status, note, absence_type, half_day)
SELECT pg_temp.seed_id(v.person || ':pending-vacation'), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', v.person::uuid,
       date_trunc('week', CURRENT_DATE + 42)::date + v.offset_days,
       date_trunc('week', CURRENT_DATE + 42)::date + v.offset_days + v.days - 1,
       'pending', v.note, 'vacation', false
FROM (VALUES
  ('22222222-2222-2222-2222-222222222227', 0, 5, 'Family holiday'),
  ('22222222-2222-2222-2222-222222222226', 7, 3, NULL)
) AS v(person, offset_days, days, note)
ON CONFLICT (id) DO NOTHING;

INSERT INTO workflows (workflow_id, workflow_def_id, organization_id, source_table, source_table_uuid, workflow_data, workflow_started,
                       step, step_status, workflow_step_started, assigned_to_user_id)
SELECT DISTINCT ON (a.id) pg_temp.seed_id(a.id || ':workflow'), d.workflow_def_id, d.organization_id, 'absences', a.id,
       jsonb_build_object('note', a.note, 'submittedByUserId', a.user_id, 'history',
         jsonb_build_array(jsonb_build_object('key', 'approvals.event.submitted', 'by', a.user_id, 'at', now() - interval '1 day'))),
       now() - interval '1 day',
       'manager_review', 'pending', now() - interval '1 day', ARRAY[pg_temp.seed_manager(a.organization_id, a.user_id, CURRENT_DATE)]
FROM absences a
JOIN workflow_definitions d ON d.organization_id = a.organization_id AND d.name = 'approve absence'
WHERE a.id IN (pg_temp.seed_id('22222222-2222-2222-2222-222222222227:pending-vacation'), pg_temp.seed_id('22222222-2222-2222-2222-222222222226:pending-vacation'))
  AND a.status = 'pending'
  AND pg_temp.seed_manager(a.organization_id, a.user_id, CURRENT_DATE) IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM workflows w WHERE w.source_table = 'absences' AND w.source_table_uuid = a.id)
ORDER BY a.id, d.workflow_def_id
ON CONFLICT (workflow_id) DO NOTHING;

-- Deputies (117): while one of them is away, the steps of flows waiting for them go to the other as well
-- (workflow-dues.service.ts). Marta and Marco stand in for each other, as do Ulla and Fido; set only where none is.
UPDATE organization_memberships m SET deputy_user_id = d.deputy::uuid
FROM (VALUES
  ('22222222-2222-2222-2222-222222222224', '22222222-2222-2222-2222-222222222225'),
  ('22222222-2222-2222-2222-222222222225', '22222222-2222-2222-2222-222222222224'),
  ('22222222-2222-2222-2222-222222222226', '22222222-2222-2222-2222-222222222229'),
  ('22222222-2222-2222-2222-222222222229', '22222222-2222-2222-2222-222222222226')
) AS d(person, deputy)
WHERE m.organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND m.user_id = d.person::uuid AND m.deputy_user_id IS NULL;

-- A residence permit ending soon (118): Uma's B permit ends 45 days after the seed runs, so the trigger below opens a
-- flow for HR on the demo; set only where she has none.
UPDATE users SET basicdata = COALESCE(basicdata, '{}'::jsonb)
  || jsonb_build_object('residencePermitCode', 'B', 'residencePermitValidUntil', to_char(CURRENT_DATE + 45, 'YYYY-MM-DD'))
WHERE email = 'uma@acme.com' AND NOT COALESCE(basicdata, '{}'::jsonb) ? 'residencePermitCode';

-- Auslöser with a flow type (Admin settings -> Flow-Designer -> Auslöser, the core's Vorlage "Bewilligung erneuern",
-- shared/triggerTemplates.ts): when a permit is about to end, HR (everyone who edits everyone's personal data: Ulla)
-- writes the person an e-mail from the template, the person uploads the new permit in the flow (their own task), and HR
-- records it; Uma's permit above opens one. The type (confidential), its step and the trigger as
-- the Vorlage creates them; HR-Prozesse's events (plugins/hr/seed.sql) stay Free Flows, its Vorlagen are offered there.
UPDATE static_data SET
  "values" = "values" || jsonb_build_object('bewilligung_erneuern', jsonb_build_object('confidential', true,
    'sort', (SELECT COALESCE(max((e.value->>'sort')::numeric), 0) + 1 FROM jsonb_each("values") e))),
  translation = jsonb_build_object(
    'de', COALESCE(translation->'de', '{}'::jsonb) || '{"bewilligung_erneuern":"Bewilligung erneuern"}'::jsonb,
    'en', COALESCE(translation->'en', '{}'::jsonb) || '{"bewilligung_erneuern":"Renew the permit"}'::jsonb,
    'fr', COALESCE(translation->'fr', '{}'::jsonb) || '{"bewilligung_erneuern":"Renouveler l''autorisation"}'::jsonb,
    'it', COALESCE(translation->'it', '{}'::jsonb) || '{"bewilligung_erneuern":"Rinnovare il permesso"}'::jsonb)
WHERE organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND entity = 'flows' AND enum_name = 'flow_type'
  AND NOT "values" ? 'bewilligung_erneuern';

INSERT INTO workflow_definitions (organization_id, name, description, steps, config)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'flow:bewilligung_erneuern', 'A flow of a type with set steps: its steps, one after the other.', '[]'::jsonb,
  '{"version":1,"steps":[{"key":"mail","do":["compose"],"assignTo":"permission:section.basicdata.personalien","reject":"back","mailTo":"about","label":{"de":"E-Mail schreiben","fr":"Écrire un e-mail","it":"Scrivere un''e-mail","en":"Write an e-mail"},"message":{"subject":{"de":"Ihre Bewilligung läuft am {{date}} ab","fr":"Votre autorisation échoit le {{date}}","it":"Il Suo permesso scade il {{date}}","en":"Your permit expires on {{date}}"},"text":{"de":"Guten Tag {{name}}\n\nIhre Aufenthalts- bzw. Arbeitsbewilligung ({{type}}) läuft am {{date}} ab. Bitte leiten Sie die Verlängerung rechtzeitig ein. Sobald Sie die neue Bewilligung erhalten haben, laden Sie bitte eine Kopie hoch: unter Flows → Zu erledigen finden Sie die Aufgabe «Neue Bewilligung hochladen».\n\nBei Fragen helfen wir Ihnen gerne weiter.\n\nFreundliche Grüsse\n{{sender}}","fr":"Bonjour {{name}},\n\nVotre autorisation de séjour ou de travail ({{type}}) échoit le {{date}}. Veuillez lancer le renouvellement à temps. Dès que vous aurez reçu la nouvelle autorisation, veuillez en télécharger une copie : sous Flows → À faire, vous trouverez la tâche « Télécharger la nouvelle autorisation ».\n\nNous restons volontiers à votre disposition pour toute question.\n\nMeilleures salutations\n{{sender}}","it":"Buongiorno {{name}},\n\nIl Suo permesso di soggiorno o di lavoro ({{type}}) scade il {{date}}. La preghiamo di avviare per tempo il rinnovo. Non appena avrà ricevuto il nuovo permesso, carichi una copia: in Flows → Da fare trova il compito «Caricare il nuovo permesso».\n\nRestiamo volentieri a disposizione per qualsiasi domanda.\n\nCordiali saluti\n{{sender}}","en":"Hello {{name}},\n\nYour residence or work permit ({{type}}) expires on {{date}}. Please start the renewal in time. As soon as you have received the new permit, please upload a copy: under Flows → To do you will find the task “Upload the new permit”.\n\nWe are happy to help if you have any questions.\n\nKind regards\n{{sender}}"}}},{"key":"upload","do":["task"],"assignTo":"about","reject":"back","label":{"de":"Neue Bewilligung hochladen","fr":"Télécharger la nouvelle autorisation","it":"Caricare il nuovo permesso","en":"Upload the new permit"},"remindDays":5},{"key":"record","do":["task"],"assignTo":"permission:section.basicdata.personalien","reject":"back","label":{"de":"Neue Bewilligung erfassen","fr":"Saisir la nouvelle autorisation","it":"Registrare il nuovo permesso","en":"Record the new permit"},"remindDays":5}]}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM workflow_definitions WHERE organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND name = 'flow:bewilligung_erneuern');

INSERT INTO flow_triggers (id, organization_id, event, enabled, lead_days, flow_type, target, department_id, confidential)
SELECT 'f1000000-0000-4000-8000-000000000009', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'permitExpires', TRUE, 90, 'bewilligung_erneuern', 'department', 'dddddddd-0000-0000-0000-000000000002', TRUE
WHERE EXISTS (SELECT 1 FROM departments WHERE id = 'dddddddd-0000-0000-0000-000000000002')
  AND NOT EXISTS (SELECT 1 FROM flow_triggers t WHERE t.organization_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' AND t.event = 'permitExpires')
ON CONFLICT (id) DO NOTHING;

-- =====================================================================================================================
-- Social (social.com): a small club (Verein, organization kind `club`, docs/dev/DEMO_DATA.md) with four members who all
-- joined this year: Admin S owns it (and is admin and member), Ueli S, Uma S and Urs S are members. No working time, absences, customers or
-- flows; its members record hours on the club's projects (with the monthly project timesheets) and expenses (the
-- expenses plugin's seed), and see the club's dates (Termine). Passwords as in Acme: the address's local part
-- (admin@social.com / admin, ...).
INSERT INTO users (id, email, display_name, first_name, last_name, locale, timezone, status)
VALUES
  ('33333333-3333-3333-3333-333333333301', 'admin@social.com', 'Admin S', 'Admin', 'S', 'de', 'Europe/Zurich', 'active'),
  ('33333333-3333-3333-3333-333333333302', 'ueli@social.com',  'Ueli S',  'Ueli',  'S', 'de', 'Europe/Zurich', 'active'),
  ('33333333-3333-3333-3333-333333333303', 'uma@social.com',   'Uma S',   'Uma',   'S', 'de', 'Europe/Zurich', 'active'),
  ('33333333-3333-3333-3333-333333333304', 'urs@social.com',   'Urs S',   'Urs',   'S', 'de', 'Europe/Zurich', 'active')
ON CONFLICT (id) DO NOTHING;

UPDATE users u SET login = u.login || jsonb_build_object('password', jsonb_build_object('hash', v.hash))
FROM (VALUES
  ('33333333-3333-3333-3333-333333333301', '$2a$10$gcYrx7XI8py9JpaAsobCFOmJ/o0OmzqFES7pwVIi11v/PUIPoktda'),
  ('33333333-3333-3333-3333-333333333302', '$2a$10$JJiF5sk1UDoMJ.V4rRWDzOil.oagGttPZh9WKuSob4QsedJ7xWnyq'),
  ('33333333-3333-3333-3333-333333333303', '$2a$10$O3mA43NN4tORWX04scyVVuXR.eH1SF3KkUac5oyyBNHtUsPL537wO'),
  ('33333333-3333-3333-3333-333333333304', '$2a$10$AXTLI9wmxgLFf03LP4y3oeEZ5k6rsTDTG4BI4zWZySRW0SX95oQyq')
) AS v(id, hash)
WHERE u.email = (SELECT email FROM users WHERE id = v.id::uuid) AND NOT u.login ? 'password';
-- real time: an account's proof is a technical fact
UPDATE users SET email_verified_at = now() WHERE email LIKE '%@social.com' AND email_verified_at IS NULL;

-- A club: what it keeps on (packages/shared/src/modules.ts CLUB_KEEPS: news, Termine, notes, the member register);
-- working time, absences, project time, customers, flows and reports off (project time's hours stay in the data); everyone sees every date (Termine's setting). Set only
-- while the organization has no kind yet.
INSERT INTO organizations (id, slug, name, type, country, created_by_user_id, is_active)
VALUES ('5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', 'social', 'Social', 'team', 'CH', '33333333-3333-3333-3333-333333333301', TRUE)
ON CONFLICT (slug) DO NOTHING;
UPDATE organizations SET settings = settings || '{
  "kind": "club",
  "holidayRegion": "ZH",
  "modules": {"workTime": false, "absences": false, "projectTime": false, "customers": false, "flows": false, "reports": false,
              "news": true, "events": true, "library": true, "website": true},
  "events": {"seeAll": true}
}'::jsonb
WHERE id = '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c' AND NOT jsonb_exists(settings, 'kind');
-- The library (181) and the website (183), which a club keeps, for a Social seeded before they came.
UPDATE organizations SET settings = jsonb_set(settings, '{modules,library}', 'true'::jsonb)
WHERE id = '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c' AND jsonb_typeof(settings -> 'modules') = 'object' AND NOT jsonb_exists(settings -> 'modules', 'library');
UPDATE organizations SET settings = jsonb_set(settings, '{modules,website}', 'true'::jsonb)
WHERE id = '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c' AND jsonb_typeof(settings -> 'modules') = 'object' AND NOT jsonb_exists(settings -> 'modules', 'website');

-- Social's own roles (made here, as the organization only exists from here on; their grants come from the templates
-- after the seed, npm run db:templates), as for Acme and Globx above.
INSERT INTO roles(organization_id, "name", description, is_system_role, settings, translations, admin_user_ids)
SELECT '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', v.name, v.description, true, '{}'::jsonb, '{}'::jsonb, '{}'
FROM (VALUES
  ('owner', 'Full organization owner and legal contact'),
  ('admin', 'Organization administrator'),
  ('member', 'Standard collaborator with read/write access'),
  ('guest', 'Restricted access to tbd'),
  ('billing_admin', 'Can manage billing and subscription tiers only'),
  ('manager', 'Manager with team, project, and subproject access'),
  ('hr', 'Human resources'),
  ('developer', 'Developer')
) AS v(name, description)
WHERE EXISTS (SELECT 1 FROM organizations WHERE id = '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c')
ON CONFLICT (organization_id, name) DO NOTHING;

INSERT INTO organization_memberships (id, organization_id, user_id, status, joined_at, start_date)
VALUES
  ('5c5c5c5c-5c5c-5c5c-5c5c-000000000001', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', '33333333-3333-3333-3333-333333333301', 'active', '2026-01-01', '2026-01-01'),
  ('5c5c5c5c-5c5c-5c5c-5c5c-000000000002', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', '33333333-3333-3333-3333-333333333302', 'active', '2026-02-01', '2026-02-01'),
  ('5c5c5c5c-5c5c-5c5c-5c5c-000000000003', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', '33333333-3333-3333-3333-333333333303', 'active', '2026-03-15', '2026-03-15'),
  ('5c5c5c5c-5c5c-5c5c-5c5c-000000000004', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', '33333333-3333-3333-3333-333333333304', 'active', '2026-05-01', '2026-05-01')
ON CONFLICT (organization_id, user_id) DO NOTHING;

INSERT INTO membership_roles (membership_id, role_id)
SELECT v.membership_id::uuid, r.id
FROM (VALUES
  ('5c5c5c5c-5c5c-5c5c-5c5c-000000000001', 'owner'),  -- Admin S: owner
  ('5c5c5c5c-5c5c-5c5c-5c5c-000000000001', 'admin'),  -- Admin S: admin too (the club's settings, as Acme's Alice)
  ('5c5c5c5c-5c5c-5c5c-5c5c-000000000001', 'member'), -- Admin S: member (his own hours and expenses)
  ('5c5c5c5c-5c5c-5c5c-5c5c-000000000002', 'member'), -- Ueli S: member
  ('5c5c5c5c-5c5c-5c5c-5c5c-000000000003', 'member'), -- Uma S: member
  ('5c5c5c5c-5c5c-5c5c-5c5c-000000000004', 'member')  -- Urs S: member
) AS v(membership_id, role_name)
JOIN organization_memberships m ON m.id = v.membership_id::uuid
JOIN roles r ON r.organization_id = m.organization_id AND r.name = v.role_name
ON CONFLICT (membership_id, role_id) DO NOTHING;

-- Admin S approves the others' monthly project timesheets and expense reports (their manager).
INSERT INTO employee_assignments (organization_id, user_id, valid_from, job_function, manager_user_id)
VALUES
  ('5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', '33333333-3333-3333-3333-333333333301', '2026-01-01', 'Präsident', NULL),
  ('5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', '33333333-3333-3333-3333-333333333302', '2026-02-01', 'Trainer', '33333333-3333-3333-3333-333333333301'),
  ('5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', '33333333-3333-3333-3333-333333333303', '2026-03-15', 'Kassierin', '33333333-3333-3333-3333-333333333301'),
  ('5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', '33333333-3333-3333-3333-333333333304', '2026-05-01', 'Helfer', '33333333-3333-3333-3333-333333333301')
ON CONFLICT (organization_id, user_id, valid_from) DO NOTHING;

-- The club's projects (internal, owned by Admin S): where its members' hours go.
INSERT INTO projects (id, organization_id, name, owner_user_id, cost_item, type)
VALUES ('5c5c5c5c-5c5c-5c5c-5c5c-100000000001', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', 'Training & Betreuung', '33333333-3333-3333-3333-333333333301', 'V-100', 'internal'),
       ('5c5c5c5c-5c5c-5c5c-5c5c-100000000002', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', 'Anlässe', '33333333-3333-3333-3333-333333333301', 'V-200', 'internal'),
       ('5c5c5c5c-5c5c-5c5c-5c5c-100000000003', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', 'Vereinsadministration', '33333333-3333-3333-3333-333333333301', 'V-300', 'internal')
ON CONFLICT (id) DO NOTHING;
INSERT INTO subprojects (id, project_id, organization_id, name, owner_user_id, cost_item, type)
VALUES ('5c5c5c5c-5c5c-5c5c-5c5c-200000000001', '5c5c5c5c-5c5c-5c5c-5c5c-100000000002', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', 'Sommerfest', '33333333-3333-3333-3333-333333333301', 'V-210', 'phase'),
       ('5c5c5c5c-5c5c-5c5c-5c5c-200000000002', '5c5c5c5c-5c5c-5c5c-5c5c-100000000002', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', 'Weihnachtsessen', '33333333-3333-3333-3333-333333333301', 'V-220', 'phase')
ON CONFLICT (id) DO NOTHING;

-- Social's hours: volunteers' evenings and Saturdays, from each one's start until yesterday: on about a quarter of the
-- weekdays an evening (18:00, 1-3 hours), on 40% of the Saturdays a morning (09:00, 2-4 hours), on one of the projects
-- (Admin S mostly the administration). Deterministic as Acme's history (pg_temp.seed_rnd / seed_id).
DO $$
DECLARE
  org constant uuid := '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c';
  today constant date := (now() AT TIME ZONE 'Europe/Zurich')::date;
  projects constant uuid[] := ARRAY['5c5c5c5c-5c5c-5c5c-5c5c-100000000001', '5c5c5c5c-5c5c-5c5c-5c5c-100000000002', '5c5c5c5c-5c5c-5c5c-5c5c-100000000003']::uuid[];
  comments constant text[] := ARRAY['Training Junioren|Training Aktive|Matchbetreuung|Material|Trainerkurs',
                                    'Aufbau|Abbau|Festwirtschaft|Planung|Helfereinsatz',
                                    'Buchhaltung|Mitgliederverwaltung|Vorstandssitzung|Protokoll|Korrespondenz'];
  p record;
  day date;
  key text;
  pick int;
  mins int;
  start_at timestamp;
BEGIN
  FOR p IN SELECT m.user_id, COALESCE(m.start_date, m.joined_at::date) AS start_date FROM organization_memberships m
           WHERE m.organization_id = org AND m.status = 'active' LOOP
    FOR day IN SELECT generate_series(p.start_date, today - 1, INTERVAL '1 day')::date LOOP
      key := 'social:' || p.user_id || ':' || day;
      CONTINUE WHEN extract(isodow FROM day) = 7;
      IF extract(isodow FROM day) = 6 THEN
        CONTINUE WHEN pg_temp.seed_rnd(key) >= 0.4;
        start_at := day + TIME '09:00';
        mins := 120 + (floor(pg_temp.seed_rnd(key || ':len') * 9) * 15)::int;
      ELSE
        CONTINUE WHEN pg_temp.seed_rnd(key) >= 0.25 OR NOT pg_temp.seed_workday(day);
        start_at := day + TIME '18:00';
        mins := 60 + (floor(pg_temp.seed_rnd(key || ':len') * 9) * 15)::int;
      END IF;
      pick := CASE WHEN p.user_id = '33333333-3333-3333-3333-333333333301' AND pg_temp.seed_rnd(key || ':admin') < 0.6 THEN 3
                   ELSE 1 + floor(pg_temp.seed_rnd(key || ':project') * 3)::int END;
      INSERT INTO project_times (id, user_id, organization_id, project_id, subproject_id, start_time, end_time, comment)
      VALUES (pg_temp.seed_id(key || ':project'), p.user_id, org, projects[pick],
              CASE WHEN pick = 2 THEN (CASE WHEN extract(month FROM day) >= 10 THEN '5c5c5c5c-5c5c-5c5c-5c5c-200000000002' ELSE '5c5c5c5c-5c5c-5c5c-5c5c-200000000001' END)::uuid END,
              start_at AT TIME ZONE 'Europe/Zurich', (start_at + make_interval(mins => mins)) AT TIME ZONE 'Europe/Zurich',
              (string_to_array(comments[pick], '|'))[1 + floor(pg_temp.seed_rnd(key || ':comment') * 5)::int])
      ON CONFLICT (id) DO NOTHING;
    END LOOP;
  END LOOP;
END $$;

-- Social's monthly project timesheets (Monatsrapporte): every month with hours before this one, submitted and
-- approved by the project's owner (Admin S); Urs has not submitted last month yet.
INSERT INTO project_time_periods (id, organization_id, user_id, project_id, period_start, period_end, status, submitted_at, reviewed_by_user_id, reviewed_at)
SELECT pg_temp.seed_id(t.user_id || ':project-timesheet:' || t.project_id || ':' || t.month), t.organization_id, t.user_id, t.project_id,
       t.month, (t.month + INTERVAL '1 month')::date, 'approved',
       least(now(), ((t.month + INTERVAL '1 month')::timestamp + TIME '20:15') AT TIME ZONE 'Europe/Zurich'),
       pr.owner_user_id,
       least(now(), ((t.month + INTERVAL '1 month 4 days')::timestamp + TIME '19:30') AT TIME ZONE 'Europe/Zurich')
FROM (
  SELECT DISTINCT pt.user_id, pt.organization_id, pt.project_id, date_trunc('month', pt.start_time AT TIME ZONE 'Europe/Zurich')::date AS month
  FROM project_times pt
  WHERE pt.organization_id = '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c'
    AND pt.start_time < (date_trunc('month', now() AT TIME ZONE 'Europe/Zurich') AT TIME ZONE 'Europe/Zurich')
) t
JOIN projects pr ON pr.id = t.project_id
WHERE NOT (t.user_id = '33333333-3333-3333-3333-333333333304'
           AND t.month = (date_trunc('month', (now() AT TIME ZONE 'Europe/Zurich')::date) - INTERVAL '1 month')::date)
ON CONFLICT (organization_id, user_id, project_id, period_start) DO NOTHING;

-- Social's dates (Termine), for everyone, answers seen by all: training every Tuesday evening from the start of this
-- month for eight weeks, the general assembly and the Christmas dinner in the month after; a few answers.
INSERT INTO events (id, organization_id, series_id, title, description, location, starts_at, original_start, ends_at, all_day, ask_response, mail_invite, answers_public, created_by)
SELECT pg_temp.seed_id('social:training:' || d), '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', pg_temp.seed_id('social:training'),
       'Training', '', 'Sportplatz Allmend', (d + TIME '19:00') AT TIME ZONE 'Europe/Zurich', (d + TIME '19:00') AT TIME ZONE 'Europe/Zurich',
       (d + TIME '20:30') AT TIME ZONE 'Europe/Zurich', false, true, false, true, '33333333-3333-3333-3333-333333333301'
FROM (SELECT (m + ((9 - extract(isodow FROM m)::int) % 7) * INTERVAL '1 day' + w * INTERVAL '7 days')::date AS d
      FROM (SELECT date_trunc('month', (now() AT TIME ZONE 'Europe/Zurich')::date)::date AS m) x, generate_series(0, 7) AS w) t
ON CONFLICT (id) DO NOTHING;
INSERT INTO events (id, organization_id, title, description, location, starts_at, original_start, ends_at, all_day, ask_response, mail_invite, answers_public, created_by)
SELECT pg_temp.seed_id('social:' || v.k), '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', v.title, v.description, v.location,
       (v.d + v.s) AT TIME ZONE 'Europe/Zurich', (v.d + v.s) AT TIME ZONE 'Europe/Zurich', (v.d + v.e) AT TIME ZONE 'Europe/Zurich',
       false, true, false, true, '33333333-3333-3333-3333-333333333301'
FROM (SELECT 'assembly' AS k, 'Vereinsversammlung' AS title, 'Traktanden folgen.' AS description, 'Restaurant Sternen' AS location,
             (date_trunc('month', (now() AT TIME ZONE 'Europe/Zurich')::date) + INTERVAL '1 month 9 days')::date AS d, TIME '19:30' AS s, TIME '22:00' AS e
      UNION ALL
      SELECT 'dinner', 'Weihnachtsessen', '', 'Zunfthaus',
             (date_trunc('month', (now() AT TIME ZONE 'Europe/Zurich')::date) + INTERVAL '1 month 17 days')::date, TIME '18:30', TIME '23:00') v
ON CONFLICT (id) DO NOTHING;
INSERT INTO event_responses (event_id, user_id, answer, reason, answered_at)
SELECT e.id, v.user_id::uuid, v.answer, v.reason, now() -- real time: when the demo's answers were given
FROM events e
JOIN (VALUES ('Training', '33333333-3333-3333-3333-333333333302', 'yes', ''),
             ('Training', '33333333-3333-3333-3333-333333333303', 'maybe', 'Je nach Arbeit'),
             ('Vereinsversammlung', '33333333-3333-3333-3333-333333333301', 'yes', ''),
             ('Vereinsversammlung', '33333333-3333-3333-3333-333333333304', 'no', 'Ferien'),
             ('Weihnachtsessen', '33333333-3333-3333-3333-333333333302', 'yes', ''),
             ('Weihnachtsessen', '33333333-3333-3333-3333-333333333303', 'yes', '')) AS v(title, user_id, answer, reason)
  ON e.title = v.title
WHERE e.organization_id = '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c'
ON CONFLICT (event_id, user_id) DO NOTHING;

-- Social's dates for its Gruppen (events.audience_refs; the club's seed makes the groups with these ids): the juniors'
-- match on the second Saturday ahead and their tournament two weeks later, and the Festkomitee's meeting in ten days.
-- The juniors have no accounts: Lena already said yes through her personal link (event_guest_responses).
INSERT INTO events (id, organization_id, title, description, location, starts_at, original_start, ends_at, all_day, ask_response, mail_invite, answers_public, audience_refs, created_by)
SELECT pg_temp.seed_id('social:' || v.k), '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', v.title, v.description, v.location,
       (v.d + v.s) AT TIME ZONE 'Europe/Zurich', (v.d + v.s) AT TIME ZONE 'Europe/Zurich', (v.d + v.e) AT TIME ZONE 'Europe/Zurich',
       false, true, false, true, ARRAY['club:group:' || pg_temp.seed_id(v.g)], '33333333-3333-3333-3333-333333333301'
FROM (SELECT 'match' AS k, 'club:team:junioren' AS g, 'Match gegen FC Seebach' AS title, 'Besammlung 13.15 Uhr beim Clubhaus.' AS description, 'Sportplatz Oerlikon' AS location,
             (CURRENT_DATE + (13 - extract(isodow FROM CURRENT_DATE)::int))::date AS d, TIME '14:00' AS s, TIME '16:00' AS e
      UNION ALL
      SELECT 'tournament', 'club:team:junioren', 'Hallenturnier Junioren', 'Mit Zvieri; Eltern als Fahrer willkommen.', 'Halle Wallisellen',
             (CURRENT_DATE + (27 - extract(isodow FROM CURRENT_DATE)::int))::date, TIME '09:00', TIME '15:00'
      UNION ALL
      SELECT 'fest-meeting', 'club:group:fest', 'Sitzung Festkomitee', 'Programm und Helferplan fürs Sommerfest.', 'Clubhaus',
             (CURRENT_DATE + 10)::date, TIME '19:30', TIME '21:00') v
ON CONFLICT (id) DO NOTHING;
INSERT INTO event_guest_responses (event_id, person_ref, answer, reason, answered_at, via)
SELECT pg_temp.seed_id('social:match'), 'club:person:' || pg_temp.seed_id('club:p:lena'), 'yes', '', now(), 'link' -- real time: when the demo's answer was given
WHERE EXISTS (SELECT 1 FROM events e WHERE e.id = pg_temp.seed_id('social:match'))
ON CONFLICT DO NOTHING;

-- Social's website (183, module "website"), at social.<SITES_DOMAIN> (dev: http://social.localhost:8001/api/v1/public/site/):
-- a home page with the dates for the website, the sign-up form, the helper shifts open to sign up and the public documents, and a page about the club.
-- Its dates go on the website once, with the site (a database seeded before keeps what its people chose since).
UPDATE events SET on_website = true
WHERE organization_id = '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c' AND title IN ('Training', 'Vereinsversammlung', 'Weihnachtsessen')
  AND NOT EXISTS (SELECT 1 FROM websites WHERE organization_id = '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c');
INSERT INTO websites (organization_id, name, title, published, template, language, contact_email, background)
VALUES ('5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', 'social', 'Verein Social', true, 'friendly', 'de', 'admin@social.com', 'alps')
ON CONFLICT DO NOTHING;
-- The Alps photo (209) behind it; a site seeded before with the drawn mountains gets it too, one changed since keeps its own.
UPDATE websites SET background = 'alps'
WHERE organization_id = '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c' AND background = 'mountains' AND background_document_id IS NULL;
INSERT INTO website_pages (id, organization_id, path, title, body, in_menu, sort_order)
VALUES (pg_temp.seed_id('social:site:home'), '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', '', 'Willkommen',
        E'Wir sind **Social**, ein kleiner Verein mit Training jeden Dienstag auf dem Sportplatz Allmend. Neue Gesichter sind immer willkommen.\n\n## Nächste Termine\n\n[[events]]\n\n## Mitmachen\n\nKomm unverbindlich an ein Training oder melde dich gleich an.\n\n[[club_join]]\n\n## Mithelfen\n\nFür unsere Anlässe brauchen wir Helferinnen und Helfer. Hier siehst du, wo noch Plätze frei sind; als Mitglied bekommst du deinen Link zum Eintragen per Mail.\n\n[[club_helpers]]\n\n[[library]]',
        true, 0),
       (pg_temp.seed_id('social:site:about'), '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', 'ueber-uns', 'Über uns',
        E'[[columns]]\n\n## Wer wir sind\n\nEin kleiner Sportverein aus dem Quartier: Training jeden Dienstag, im Sommer ein Fest, im Winter ein Essen.\n\n[[next]]\n\n## Vorstand\n\n[[club_board]]\n\n[[end]]\n\n## Kontakt\n\n[[contact]]',
        true, 1),
       (pg_temp.seed_id('social:site:material'), '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', 'material', 'Material',
        E'Das hat der Verein, für Training und Fest. Fragen zum Ausleihen? Schreib uns über das Kontaktformular auf der Seite «Über uns».\n\n[[lists]]',
        true, 2)
ON CONFLICT DO NOTHING;

-- A home page seeded before the helper shifts came gets them, as long as nobody changed it since.
UPDATE website_pages SET body = E'Wir sind **Social**, ein kleiner Verein mit Training jeden Dienstag auf dem Sportplatz Allmend. Neue Gesichter sind immer willkommen.\n\n## Nächste Termine\n\n[[events]]\n\n## Mitmachen\n\nKomm unverbindlich an ein Training oder melde dich gleich an.\n\n[[club_join]]\n\n## Mithelfen\n\nFür unsere Anlässe brauchen wir Helferinnen und Helfer. Hier siehst du, wo noch Plätze frei sind; als Mitglied bekommst du deinen Link zum Eintragen per Mail.\n\n[[club_helpers]]\n\n[[library]]'
WHERE id = pg_temp.seed_id('social:site:home') AND body = E'Wir sind **Social**, ein kleiner Verein mit Training jeden Dienstag auf dem Sportplatz Allmend. Neue Gesichter sind immer willkommen.\n\n## Nächste Termine\n\n[[events]]\n\n## Mitmachen\n\nKomm unverbindlich an ein Training oder melde dich gleich an.\n\n[[club_join]]\n\n[[library]]';

-- Visitor counts (207): Social's site on the days before today (today counts real visits), so the Website page's chart
-- shows something; made-up numbers without random() (a second seed gives the same), more on Tuesdays (training) and in
-- the summer (the fest). A day already counted keeps its number.
INSERT INTO website_views (organization_id, day, path, views)
SELECT '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c'::uuid, CURRENT_DATE - d, p.path,
       p.base + (d * 7 + p.k * 3) % 9
         + CASE WHEN extract(isodow FROM CURRENT_DATE - d) = 2 THEN p.base ELSE 0 END
         + CASE WHEN extract(month FROM CURRENT_DATE - d) IN (6, 7) THEN p.base / 2 ELSE 0 END
FROM generate_series(1, 400) AS d,
     (VALUES ('', 14, 1), ('ueber-uns', 5, 2), ('material', 2, 3)) AS p(path, base, k)
WHERE EXISTS (SELECT 1 FROM websites WHERE organization_id = '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c')
ON CONFLICT DO NOTHING;

-- Lists (190, module "lists"): Acme's office library, its shared shopping list (checked off) and its staff market,
-- Social's material (who manages lists adds to it: the board). Fixed ids; a list seeded before keeps what its people changed since.
INSERT INTO lists (id, organization_id, owner_user_id, name, description, icon, entries_by, fields, categories, functions, template)
VALUES
  (pg_temp.seed_id('acme:list:books'), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', NULL, 'Office library',
   'Books anyone may borrow: take one, put it back when you are done.', 'book', 'viewers',
   '[{"key":"author","label":"Author","type":"text"},{"key":"year","label":"Year","type":"number"},{"key":"isbn","label":"ISBN","type":"text"},{"key":"language","label":"Language","type":"text"}]',
   '["Novel","Non-fiction","Professional"]', '{}', 'books'),
  (pg_temp.seed_id('acme:list:shopping'), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', NULL, 'Office shopping',
   'What the kitchen and the printer need; check it off once bought.', 'cart', 'viewers',
   '[{"key":"quantity","label":"Quantity","type":"text"},{"key":"shop","label":"Shop","type":"text"}]',
   '[]', '{"check":true}', 'shopping'),
  (pg_temp.seed_id('social:list:material'), '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', NULL, 'Material',
   'Was der Verein hat und wo es ist.', 'inventory', 'managers',
   '[{"key":"state","label":"Zustand","type":"choice","options":["neu","gut","gebraucht","defekt"]},{"key":"value","label":"Wert (CHF)","type":"number","perPiece":true},{"key":"bought","label":"Gekauft am","type":"date"}]',
   '["Bälle","Trainingsmaterial","Festmaterial"]', '{"stock":true,"places":["Materialraum","Clubhaus"],"numbering":true,"numberPrefix":"M-","website":true,"websiteShows":["number","quantity","field:state"]}', 'inventory'),
  (pg_temp.seed_id('acme:list:market'), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', NULL, 'Staff market',
   'Offer and look for things among colleagues; an entry ends after 30 days.', 'store', 'viewers',
   '[{"key":"price","label":"Price (CHF)","type":"number"},{"key":"condition","label":"Condition","type":"choice","options":["new","good","used"]}]',
   '["Offer","Wanted","Free"]', '{"contact":true,"statuses":["available","reserved","gone"],"expiryDays":30}', 'market')
ON CONFLICT DO NOTHING;
INSERT INTO list_entries (id, organization_id, list_id, title, body, category, "values", done, added_by, added_at)
SELECT pg_temp.seed_id(e.key || ':' || e.title), e.org::uuid, pg_temp.seed_id(e.key), e.title, e.body, e.category, e.vals::jsonb, e.done, e.by::uuid,
       now() - make_interval(days => e.ago)
FROM (VALUES
  ('acme:list:books', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'Clean Code', 'Short functions, good names, tests first.', 'Professional', '{"author":"Robert C. Martin","year":2008,"language":"English"}', false, 40),
  ('acme:list:books', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'The Pragmatic Programmer', '', 'Professional', '{"author":"Andrew Hunt, David Thomas","year":1999,"language":"English"}', false, 38),
  ('acme:list:books', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222226', 'Sapiens', 'A brief history of humankind.', 'Non-fiction', '{"author":"Yuval Noah Harari","year":2011,"language":"Deutsch"}', false, 20),
  ('acme:list:books', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222225', 'Momo', '', 'Novel', '{"author":"Michael Ende","year":1973,"language":"Deutsch"}', false, 5),
  ('acme:list:shopping', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222227', 'Coffee beans', '', NULL, '{"quantity":"2 kg","shop":"Migros"}', false, 2),
  ('acme:list:shopping', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222228', 'Printer paper A4', '', NULL, '{"quantity":"5 packs","shop":"Office supplies"}', false, 1),
  ('acme:list:shopping', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222226', 'Oat milk', '', NULL, '{"quantity":"6 l","shop":"Coop"}', true, 3)
) AS e(key, org, by, title, body, category, vals, done, ago)
WHERE EXISTS (SELECT 1 FROM lists WHERE id = pg_temp.seed_id(e.key))
ON CONFLICT DO NOTHING;
-- Social's material (193): an inventory with a running number, quantity, place and who keeps what (a person or a name);
-- the value is per piece, so the totals give what the club owns. On the website with number, quantity and condition
-- (the page "Material"; a database seeded before keeps the list as it is). A database seeded before 193 gets its material turned
-- into the inventory once (while it still has its old fields), the same entries with their numbers and stock.
UPDATE lists SET template = 'inventory',
       fields = '[{"key":"state","label":"Zustand","type":"choice","options":["neu","gut","gebraucht","defekt"]},{"key":"value","label":"Wert (CHF)","type":"number","perPiece":true},{"key":"bought","label":"Gekauft am","type":"date"}]',
       functions = functions || '{"stock":true,"places":["Materialraum","Clubhaus"],"numbering":true,"numberPrefix":"M-"}'
WHERE id = pg_temp.seed_id('social:list:material') AND template = 'empty' AND NOT (functions ? 'stock');
INSERT INTO list_entries (id, organization_id, list_id, title, body, category, "values", added_by, added_at, number, stock)
SELECT pg_temp.seed_id('social:list:material:' || e.title), '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c', pg_temp.seed_id('social:list:material'), e.title, e.body,
       e.category, e.vals::jsonb, e.by::uuid, now() - make_interval(days => e.ago), e.number, e.stock::jsonb
FROM (VALUES
  (1, 'Fussbälle Grösse 5', '', 'Bälle', '{"state":"gut","value":35}', '{"quantity":12,"place":"Materialraum"}', '33333333-3333-3333-3333-333333333301', 60),
  (2, 'Hütchen', 'Orange und gelb, im blauen Sack.', 'Trainingsmaterial', '{"state":"gut","value":2.5}', '{"quantity":40,"place":"Materialraum"}', '33333333-3333-3333-3333-333333333301', 60),
  (3, 'Leibchen', 'Zwei Farben, je 10.', 'Trainingsmaterial', '{"state":"gebraucht","value":8}', '{"quantity":20,"keeperUserId":"33333333-3333-3333-3333-333333333302"}', '33333333-3333-3333-3333-333333333301', 50),
  (4, 'Festbank-Garnituren', 'Tisch und zwei Bänke je Garnitur.', 'Festmaterial', '{"state":"gebraucht","value":120}', '{"quantity":6,"place":"Clubhaus"}', '33333333-3333-3333-3333-333333333301', 45),
  (5, 'Pavillon 3 × 6 m', '', 'Festmaterial', '{"state":"neu","value":450,"bought":"2026-04-18"}', '{"quantity":1,"place":"Clubhaus"}', '33333333-3333-3333-3333-333333333303', 10),
  (6, 'Grill', 'Holzkohle, mit Abdeckung.', 'Festmaterial', '{"state":"gut","value":280}', '{"quantity":1,"keeperName":"Familie Brunner"}', '33333333-3333-3333-3333-333333333303', 30)
) AS e(number, title, body, category, vals, stock, by, ago)
WHERE EXISTS (SELECT 1 FROM lists WHERE id = pg_temp.seed_id('social:list:material') AND functions ? 'stock')
ON CONFLICT DO NOTHING;
UPDATE list_entries e SET number = n.number, stock = n.stock::jsonb, "values" = n.vals::jsonb
FROM (VALUES
  ('Fussbälle Grösse 5', 1, '{"state":"gut","value":35}', '{"quantity":12,"place":"Materialraum"}'),
  ('Hütchen', 2, '{"state":"gut","value":2.5}', '{"quantity":40,"place":"Materialraum"}'),
  ('Festbank-Garnituren', 4, '{"state":"gebraucht","value":120}', '{"quantity":6,"place":"Clubhaus"}'),
  ('Pavillon 3 × 6 m', 5, '{"state":"neu","value":450,"bought":"2026-04-18"}', '{"quantity":1,"place":"Clubhaus"}')
) AS n(title, number, vals, stock)
WHERE e.id = pg_temp.seed_id('social:list:material:' || n.title) AND e.stock IS NULL AND e.number IS NULL AND e."values" ? 'count';
-- Acme's staff market (192): a status per entry, each ending 30 days after it was added; Marco is interested in Admin's
-- standing desk (Admin sees it on the entry and had the notification).
INSERT INTO list_entries (id, organization_id, list_id, title, body, category, "values", status, added_by, added_at, expires_at)
SELECT pg_temp.seed_id('acme:list:market:' || e.title), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', pg_temp.seed_id('acme:list:market'), e.title, e.body, e.category,
       e.vals::jsonb, e.status, e.by::uuid, now() - make_interval(days => e.ago), now() - make_interval(days => e.ago) + interval '30 days'
FROM (VALUES
  ('Standing desk', 'Electric, 140 × 70 cm; pick it up in Zurich.', 'Offer', '{"price":150,"condition":"good"}', 'available', '11111111-1111-1111-1111-111111111111', 6),
  ('Kids'' bike 20"', '', 'Offer', '{"price":60,"condition":"used"}', 'reserved', '22222222-2222-2222-2222-222222222227', 12),
  ('Moving boxes', 'About 30, free for anyone moving.', 'Free', '{"condition":"used"}', 'available', '22222222-2222-2222-2222-222222222228', 3),
  ('Tent for 4', 'For a weekend in May; I would borrow or buy one.', 'Wanted', '{}', 'available', '22222222-2222-2222-2222-222222222226', 9)
) AS e(title, body, category, vals, status, by, ago)
WHERE EXISTS (SELECT 1 FROM lists WHERE id = pg_temp.seed_id('acme:list:market'))
ON CONFLICT DO NOTHING;
INSERT INTO list_entry_interests (organization_id, entry_id, user_id, message, at)
SELECT 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', pg_temp.seed_id('acme:list:market:Standing desk'), '22222222-2222-2222-2222-222222222225',
       'Could I have a look on Friday?', now() - interval '2 days'
WHERE EXISTS (SELECT 1 FROM list_entries WHERE id = pg_temp.seed_id('acme:list:market:Standing desk'))
ON CONFLICT DO NOTHING;

-- =====================================================================================================================
-- Germany (docs/dev/DEMO_DATA.md "Acme DE and Social DE"): a company and a club in Germany, so the demo shows the German
-- country pack and the modules' German parts beside Switzerland's. Passwords as in Acme: the address's local part.
--   Acme DE (acme-de.com): a software agency in Munich, Bavaria's holidays, euro. Anna (managing director: owner, admin,
--   HR), Max (lead developer, manager of Lisa and Jonas), Lisa, Jonas (80 %, Monday to Thursday) and Finn (accounts:
--   billing admin, so he keeps the books). The modules' seeds add invoicing with e-invoices and the books on SKR03.
--   Social DE (social-de.com): a sports club in Cologne (e.V.), its board Klaus (chair: owner, admin) and Petra
--   (treasurer), and Tim (trainer). The club's seed adds the register, SEPA direct debits and the non-profit status.
INSERT INTO users (id, email, display_name, first_name, last_name, locale, timezone, status)
VALUES
  ('acde0000-0000-4000-8000-000000000001', 'anna@acme-de.com',  'Anna Becker',    'Anna',  'Becker',   'de', 'Europe/Berlin', 'active'),
  ('acde0000-0000-4000-8000-000000000002', 'max@acme-de.com',   'Max Wagner',     'Max',   'Wagner',   'de', 'Europe/Berlin', 'active'),
  ('acde0000-0000-4000-8000-000000000003', 'lisa@acme-de.com',  'Lisa Schulz',    'Lisa',  'Schulz',   'de', 'Europe/Berlin', 'active'),
  ('acde0000-0000-4000-8000-000000000004', 'jonas@acme-de.com', 'Jonas Hoffmann', 'Jonas', 'Hoffmann', 'de', 'Europe/Berlin', 'active'),
  ('acde0000-0000-4000-8000-000000000005', 'finn@acme-de.com',  'Finn Richter',   'Finn',  'Richter',  'de', 'Europe/Berlin', 'active'),
  ('5cde0000-0000-4000-8000-000000000001', 'klaus@social-de.com', 'Klaus Neumann', 'Klaus', 'Neumann', 'de', 'Europe/Berlin', 'active'),
  ('5cde0000-0000-4000-8000-000000000002', 'petra@social-de.com', 'Petra Krüger',  'Petra', 'Krüger',  'de', 'Europe/Berlin', 'active'),
  ('5cde0000-0000-4000-8000-000000000003', 'tim@social-de.com',   'Tim Schröder',  'Tim',   'Schröder', 'de', 'Europe/Berlin', 'active')
ON CONFLICT (id) DO NOTHING;

UPDATE users u SET login = u.login || jsonb_build_object('password', jsonb_build_object('hash', v.hash))
FROM (VALUES
  ('acde0000-0000-4000-8000-000000000001', '$2a$10$7N6hrrLWRMS/qn1opYOH8O0Zt//z5P4OOTKJh9o5i.oc99UETEghC'),
  ('acde0000-0000-4000-8000-000000000002', '$2a$10$l5U976HexRJml3LKyg7s6egv.CBHsdJeWqVDpOEreb3bR8mZOCpKO'),
  ('acde0000-0000-4000-8000-000000000003', '$2a$10$Q6XKNiKEME0QQ0oNwukIQeeJBNSycPa/Q9bhMStEqOxoaPii4GXdy'),
  ('acde0000-0000-4000-8000-000000000004', '$2a$10$/C/7jNCVqOySG5sYm4BepuOrrE3MbeZD0aKRNWpy818iNCfpz2ViC'),
  ('acde0000-0000-4000-8000-000000000005', '$2a$10$AyqqooM2zrFWoydcNmv6AOW2wJ.aPGfXC81xbVGNCzr0AGevWqxBC'),
  ('5cde0000-0000-4000-8000-000000000001', '$2a$10$uwxyc6cnTqjxzzlJP5QjZeWbc/IeDWlJGTBprlJkJ.2ZMu6e2khd6'),
  ('5cde0000-0000-4000-8000-000000000002', '$2a$10$Www1G8hQXYQ0eTcdy232XOVTcRVGD80jjlNqIUFVDpBUCs.pz95Q6'),
  ('5cde0000-0000-4000-8000-000000000003', '$2a$10$1bFBNyI/fjgyCmZOWaom9.CFxdGEl.MHJt9hOOs58q1t495fvO4KS')
) AS v(id, hash)
WHERE u.email = (SELECT email FROM users WHERE id = v.id::uuid) AND NOT u.login ? 'password';
-- real time: an account's proof is a technical fact
UPDATE users SET email_verified_at = now()
WHERE (email LIKE '%@acme-de.com' OR email LIKE '%@social-de.com') AND email_verified_at IS NULL;

-- The organizations, in Germany's time zone (the column's default is Zurich's) with the euro; Acme DE with Bavaria's
-- holidays and its working-time rules written down (40-hour week), so its admins see no setup checklist; Social DE a
-- club as Social is, with North Rhine-Westphalia's holidays. Settings only while unset.
INSERT INTO organizations (id, slug, name, type, country, created_by_user_id, is_active, time_zone)
VALUES ('acde0000-0000-4000-8000-000000000000', 'acme-de', 'Acme DE', 'team', 'DE', 'acde0000-0000-4000-8000-000000000001', TRUE, 'Europe/Berlin'),
       ('5cde0000-0000-4000-8000-000000000000', 'social-de', 'Social DE', 'team', 'DE', '5cde0000-0000-4000-8000-000000000001', TRUE, 'Europe/Berlin')
ON CONFLICT (slug) DO NOTHING;
UPDATE organizations SET settings = '{"holidayRegion": "BY", "defaultCurrency": "EUR", "homeOffice": true,
  "fullTimeWeeklyMinutes": 2400, "projectTimeToleranceMinutes": 15}'::jsonb || settings
WHERE id = 'acde0000-0000-4000-8000-000000000000';
UPDATE organizations SET settings = settings || '{
  "kind": "club",
  "holidayRegion": "NW",
  "defaultCurrency": "EUR",
  "modules": {"workTime": false, "absences": false, "projectTime": false, "customers": false, "flows": false, "reports": false,
              "news": true, "events": true, "library": true},
  "events": {"seeAll": true}
}'::jsonb
WHERE id = '5cde0000-0000-4000-8000-000000000000' AND NOT jsonb_exists(settings, 'kind');

INSERT INTO roles(organization_id, "name", description, is_system_role, settings, translations, admin_user_ids)
SELECT o.id, v.name, v.description, true, '{}'::jsonb, '{}'::jsonb, '{}'
FROM organizations o
CROSS JOIN (VALUES
  ('owner', 'Full organization owner and legal contact'),
  ('admin', 'Organization administrator'),
  ('member', 'Standard collaborator with read/write access'),
  ('guest', 'Restricted access to tbd'),
  ('billing_admin', 'Can manage billing and subscription tiers only'),
  ('manager', 'Manager with team, project, and subproject access'),
  ('hr', 'Human resources'),
  ('developer', 'Developer')
) AS v(name, description)
WHERE o.id IN ('acde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000000')
ON CONFLICT (organization_id, name) DO NOTHING;
UPDATE roles SET translations = '{"de":"Administrator"}'::jsonb || translations
WHERE name = 'admin' AND organization_id IN ('acde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000000');
UPDATE roles SET translations = '{"de":"Manager"}'::jsonb || translations
WHERE name = 'manager' AND organization_id IN ('acde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000000');
UPDATE roles SET translations = '{"de":"Benutzer"}'::jsonb || translations
WHERE name = 'member' AND organization_id IN ('acde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000000');

INSERT INTO organization_memberships (id, organization_id, user_id, status, joined_at, start_date)
VALUES
  ('acde0000-0000-4000-8001-000000000001', 'acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8000-000000000001', 'active', '2022-04-01', '2022-04-01'),
  ('acde0000-0000-4000-8001-000000000002', 'acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8000-000000000002', 'active', '2023-01-01', '2023-01-01'),
  ('acde0000-0000-4000-8001-000000000003', 'acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8000-000000000003', 'active', '2024-03-01', '2024-03-01'),
  ('acde0000-0000-4000-8001-000000000004', 'acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8000-000000000004', 'active', '2025-09-01', '2025-09-01'),
  ('acde0000-0000-4000-8001-000000000005', 'acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8000-000000000005', 'active', '2024-07-01', '2024-07-01'),
  ('5cde0000-0000-4000-8001-000000000001', '5cde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000001', 'active', '2026-01-01', '2026-01-01'),
  ('5cde0000-0000-4000-8001-000000000002', '5cde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000002', 'active', '2026-01-01', '2026-01-01'),
  ('5cde0000-0000-4000-8001-000000000003', '5cde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000003', 'active', '2026-02-01', '2026-02-01')
ON CONFLICT (organization_id, user_id) DO NOTHING;
UPDATE users u SET organization_id = m.organization_id
FROM organization_memberships m
WHERE m.user_id = u.id AND u.organization_id IS NULL
  AND m.organization_id IN ('acde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000000');

INSERT INTO membership_roles (membership_id, role_id)
SELECT v.membership_id::uuid, r.id
FROM (VALUES
  ('acde0000-0000-4000-8001-000000000001', 'owner'), ('acde0000-0000-4000-8001-000000000001', 'admin'),
  ('acde0000-0000-4000-8001-000000000001', 'hr'), ('acde0000-0000-4000-8001-000000000001', 'manager'),
  ('acde0000-0000-4000-8001-000000000001', 'member'),
  ('acde0000-0000-4000-8001-000000000002', 'manager'), ('acde0000-0000-4000-8001-000000000002', 'member'),
  ('acde0000-0000-4000-8001-000000000003', 'member'),
  ('acde0000-0000-4000-8001-000000000004', 'member'),
  ('acde0000-0000-4000-8001-000000000005', 'billing_admin'), ('acde0000-0000-4000-8001-000000000005', 'member'),
  ('5cde0000-0000-4000-8001-000000000001', 'owner'), ('5cde0000-0000-4000-8001-000000000001', 'admin'),
  ('5cde0000-0000-4000-8001-000000000001', 'manager'), ('5cde0000-0000-4000-8001-000000000001', 'member'),
  ('5cde0000-0000-4000-8001-000000000002', 'member'),
  ('5cde0000-0000-4000-8001-000000000003', 'member')
) AS v(membership_id, role_name)
JOIN organization_memberships m ON m.id = v.membership_id::uuid
JOIN roles r ON r.organization_id = m.organization_id AND r.name = v.role_name
ON CONFLICT (membership_id, role_id) DO NOTHING;

INSERT INTO departments (id, organization_id, name, leader_user_id, sort_order, code) VALUES
  ('acde0000-0000-4000-8002-000000000001', 'acde0000-0000-4000-8000-000000000000', 'Geschäftsführung', 'acde0000-0000-4000-8000-000000000001', 1, 'management'),
  ('acde0000-0000-4000-8002-000000000002', 'acde0000-0000-4000-8000-000000000000', 'Entwicklung', 'acde0000-0000-4000-8000-000000000002', 2, 'development'),
  ('acde0000-0000-4000-8002-000000000003', 'acde0000-0000-4000-8000-000000000000', 'Finanzen', 'acde0000-0000-4000-8000-000000000001', 3, 'finance')
ON CONFLICT DO NOTHING;

INSERT INTO employee_assignments (organization_id, user_id, valid_from, department_id, job_function, manager_user_id)
VALUES
  ('acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8000-000000000001', '2022-04-01', 'acde0000-0000-4000-8002-000000000001', 'Geschäftsführerin', NULL),
  ('acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8000-000000000002', '2023-01-01', 'acde0000-0000-4000-8002-000000000002', 'Lead Developer', 'acde0000-0000-4000-8000-000000000001'),
  ('acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8000-000000000003', '2024-03-01', 'acde0000-0000-4000-8002-000000000002', 'Softwareentwicklerin', 'acde0000-0000-4000-8000-000000000002'),
  ('acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8000-000000000004', '2025-09-01', 'acde0000-0000-4000-8002-000000000002', 'Werkstudent Entwicklung', 'acde0000-0000-4000-8000-000000000002'),
  ('acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8000-000000000005', '2024-07-01', 'acde0000-0000-4000-8002-000000000003', 'Buchhaltung', 'acde0000-0000-4000-8000-000000000001'),
  ('5cde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000001', '2026-01-01', NULL, '1. Vorsitzender', NULL),
  ('5cde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000002', '2026-01-01', NULL, 'Kassenwartin', '5cde0000-0000-4000-8000-000000000001'),
  ('5cde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000003', '2026-02-01', NULL, 'Übungsleiter', '5cde0000-0000-4000-8000-000000000001')
ON CONFLICT (organization_id, user_id, valid_from) DO NOTHING;

-- Acme DE's customers: the municipal utility (a public client: it takes XRechnung, billing's seed sets its Leitweg-ID)
-- and a brewery (ZUGFeRD), each with a contact, and a supplier; their projects, owned by Max, and an internal one.
INSERT INTO customers (id, organization_id, name, street, house_number, zip, city, country, email, language, category, vat_number, website, number)
VALUES
  ('acde0000-0000-4000-8005-000000000001', 'acde0000-0000-4000-8000-000000000000', 'Stadtwerke Musterstadt',
   'Am Wasserwerk', '3', '80335', 'München', 'DE', 'rechnung@stadtwerke-musterstadt.example', 'de', 'customer', 'DE129273398', 'https://stadtwerke-musterstadt.example', 1),
  ('acde0000-0000-4000-8005-000000000002', 'acde0000-0000-4000-8000-000000000000', 'Brauerei Huber GmbH',
   'Hopfenweg', '12', '85354', 'Freising', 'DE', 'buchhaltung@brauerei-huber.example', 'de', 'customer', 'DE811569869', 'https://brauerei-huber.example', 2),
  ('acde0000-0000-4000-8005-000000000003', 'acde0000-0000-4000-8000-000000000000', 'Rechenzentrum Nord GmbH',
   'Hafenstraße', '40', '20457', 'Hamburg', 'DE', 'billing@rz-nord.example', 'de', 'supplier', 'DE814584193', NULL, 3)
ON CONFLICT DO NOTHING;
INSERT INTO customer_contacts (id, organization_id, customer_id, name, role, email, phone, sort)
VALUES
  ('acde0000-0000-4000-8006-000000000001', 'acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8005-000000000001',
   'Frau Sabine Vogel', 'IT-Projektleitung', 'it@stadtwerke-musterstadt.example', '089 5550 2210', 0),
  ('acde0000-0000-4000-8006-000000000002', 'acde0000-0000-4000-8000-000000000000', 'acde0000-0000-4000-8005-000000000002',
   'Herr Josef Huber', 'Geschäftsführer', 'josef.huber@brauerei-huber.example', '08161 555 30', 0)
ON CONFLICT DO NOTHING;
INSERT INTO projects (id, organization_id, name, owner_user_id, cost_item, type, customer_id, customer_reference, customer_contact_id)
VALUES
  ('acde0000-0000-4000-8003-000000000001', 'acde0000-0000-4000-8000-000000000000', 'Kundenportal Stadtwerke', 'acde0000-0000-4000-8000-000000000002', 'KST-200', 'customer',
   'acde0000-0000-4000-8005-000000000001', 'Bestellung 4711-2026', 'acde0000-0000-4000-8006-000000000001'),
  ('acde0000-0000-4000-8003-000000000002', 'acde0000-0000-4000-8000-000000000000', 'Onlineshop Brauerei Huber', 'acde0000-0000-4000-8000-000000000002', 'KST-210', 'customer',
   'acde0000-0000-4000-8005-000000000002', NULL, 'acde0000-0000-4000-8006-000000000002'),
  ('acde0000-0000-4000-8003-000000000003', 'acde0000-0000-4000-8000-000000000000', 'Intern', 'acde0000-0000-4000-8000-000000000001', 'KST-900', 'internal',
   NULL, NULL, NULL)
ON CONFLICT (id) DO NOTHING;
INSERT INTO subprojects (id, project_id, organization_id, name, owner_user_id, cost_item, type)
VALUES
  ('acde0000-0000-4000-8004-000000000001', 'acde0000-0000-4000-8003-000000000001', 'acde0000-0000-4000-8000-000000000000', 'Konzeption', 'acde0000-0000-4000-8000-000000000002', 'KST-201', 'phase'),
  ('acde0000-0000-4000-8004-000000000002', 'acde0000-0000-4000-8003-000000000001', 'acde0000-0000-4000-8000-000000000000', 'Umsetzung', 'acde0000-0000-4000-8000-000000000002', 'KST-202', 'phase'),
  ('acde0000-0000-4000-8004-000000000003', 'acde0000-0000-4000-8003-000000000003', 'acde0000-0000-4000-8000-000000000000', 'Verwaltung', 'acde0000-0000-4000-8000-000000000001', 'KST-901', 'phase'),
  ('acde0000-0000-4000-8004-000000000004', 'acde0000-0000-4000-8003-000000000003', 'acde0000-0000-4000-8000-000000000000', 'Weiterbildung', 'acde0000-0000-4000-8000-000000000001', 'KST-902', 'phase')
ON CONFLICT (id) DO NOTHING;

-- Weekly schedules: full time, Monday to Friday 8 hours; Jonas 80 %, Monday to Thursday.
INSERT INTO work_schedules (id, organization_id, user_id, valid_from, workload_percent, day_minutes)
SELECT md5('worktime3-demo-schedule:' || m.organization_id || ':' || m.user_id)::uuid, m.organization_id, m.user_id, m.start_date,
       CASE WHEN m.user_id = 'acde0000-0000-4000-8000-000000000004' THEN 80 ELSE 100 END,
       CASE WHEN m.user_id = 'acde0000-0000-4000-8000-000000000004' THEN ARRAY[480, 480, 480, 480, 0, 0, 0] ELSE ARRAY[480, 480, 480, 480, 480, 0, 0] END
FROM organization_memberships m
WHERE m.organization_id = 'acde0000-0000-4000-8000-000000000000' AND m.start_date IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM work_schedules w WHERE w.organization_id = m.organization_id AND w.user_id = m.user_id)
ON CONFLICT DO NOTHING;

-- A working day in Munich: Monday to Friday and not one of Bavaria's public holidays (the country pack's, de.ts).
CREATE FUNCTION pg_temp.seed_workday_by(day date) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE e date := pg_temp.seed_easter(extract(year FROM day)::int); md text := to_char(day, 'MM-DD');
BEGIN
  RETURN extract(isodow FROM day) < 6
    AND md NOT IN ('01-01', '01-06', '05-01', '10-03', '11-01', '12-25', '12-26')
    AND day NOT IN (e - 2, e + 1, e + 39, e + 50, e + 60);
END $$;

-- Acme DE's history since 1 January of last year (or the person's start): each year a two-week summer holiday, a week
-- in autumn and three single days (approved by the manager in force; only once over), two sick days; on every other
-- scheduled working day a morning and an afternoon session around eight hours, each with project time (Anna and Finn
-- internal, the developers mostly on the customer projects). Deterministic as Acme's (seed_rnd, seed_id); a day that
-- already has attendance is left alone.
DO $$
DECLARE
  org constant uuid := 'acde0000-0000-4000-8000-000000000000';
  tz constant text := 'Europe/Berlin';
  today constant date := (now() AT TIME ZONE 'Europe/Berlin')::date;
  p record;
  y int;
  k int;
  key text;
  s date;
  e date;
  kind text;
  day date;
  mins int;
  a_start timestamp;
  a_end timestamp;
  b_start timestamp;
  b_end timestamp;
  pick uuid;
  sub uuid;
  comments text[];
BEGIN
  FOR p IN
    SELECT m.user_id, greatest(m.start_date, make_date(extract(year FROM today)::int - 1, 1, 1)) AS start_date
    FROM organization_memberships m WHERE m.organization_id = org AND m.status = 'active' AND m.start_date IS NOT NULL
    ORDER BY m.user_id
  LOOP
    -- Absences.
    FOR y IN extract(year FROM p.start_date)::int .. extract(year FROM today)::int LOOP
      FOR k IN 1..7 LOOP
        key := 'acme-de:' || p.user_id || ':' || y || ':absence:' || k;
        IF k = 1 THEN      -- two weeks between mid-July and August
          s := make_date(y, 7, 13) + (floor(pg_temp.seed_rnd(key) * 5) * 7)::int; s := s - (extract(isodow FROM s)::int - 1); e := s + 11; kind := 'vacation';
        ELSIF k = 2 THEN   -- a week in October or early November
          s := make_date(y, 10, 5) + (floor(pg_temp.seed_rnd(key) * 4) * 7)::int; s := s - (extract(isodow FROM s)::int - 1); e := s + 4; kind := 'vacation';
        ELSIF k <= 5 THEN  -- single days, a Friday in March, May or June
          s := make_date(y, CASE k WHEN 3 THEN 3 WHEN 4 THEN 5 ELSE 6 END, 1) + floor(pg_temp.seed_rnd(key) * 21)::int;
          s := s + ((5 - extract(isodow FROM s)::int + 7) % 7); e := s; kind := 'vacation';
        ELSE               -- sick days, a Tuesday in February or November
          s := make_date(y, CASE k WHEN 6 THEN 2 ELSE 11 END, 3) + floor(pg_temp.seed_rnd(key) * 20)::int;
          s := s + ((2 - extract(isodow FROM s)::int + 7) % 7); e := s; kind := 'sickness';
        END IF;
        CONTINUE WHEN s < p.start_date OR e >= today;
        CONTINUE WHEN EXISTS (SELECT 1 FROM absences a WHERE a.organization_id = org AND a.user_id = p.user_id AND a.date_start <= e AND a.date_end >= s);
        INSERT INTO absences (id, organization_id, user_id, date_start, date_end, status, reviewed_by_user_id, reviewed_at, note, absence_type, half_day)
        VALUES (pg_temp.seed_id(key), org, p.user_id, s, e, 'approved',
          CASE WHEN kind = 'vacation' THEN pg_temp.seed_manager(org, p.user_id, s) END,
          CASE WHEN kind = 'vacation' THEN ((s - 21)::timestamp + TIME '10:15') AT TIME ZONE tz ELSE (s::timestamp + TIME '08:05') AT TIME ZONE tz END,
          CASE WHEN kind = 'sickness' THEN 'Erkältung' WHEN k = 1 THEN 'Sommerurlaub' END, kind, false)
        ON CONFLICT (id) DO NOTHING;
      END LOOP;
    END LOOP;

    -- Attendance and project time.
    FOR day IN SELECT g::date FROM generate_series(p.start_date, today - 1, INTERVAL '1 day') AS g LOOP
      CONTINUE WHEN NOT pg_temp.seed_workday_by(day);
      CONTINUE WHEN p.user_id = 'acde0000-0000-4000-8000-000000000004' AND extract(isodow FROM day) = 5;
      CONTINUE WHEN EXISTS (SELECT 1 FROM absences a WHERE a.organization_id = org AND a.user_id = p.user_id AND a.status = 'approved'
                                                     AND a.date_start <= day AND a.date_end >= day);
      CONTINUE WHEN EXISTS (SELECT 1 FROM work_times w WHERE w.organization_id = org AND w.user_id = p.user_id
                                                     AND w.check_in >= (day::timestamp AT TIME ZONE tz) AND w.check_in < ((day + 1)::timestamp AT TIME ZONE tz));
      key := 'acme-de:' || p.user_id || ':' || day;
      a_start := day + TIME '07:45' + make_interval(mins => (floor(pg_temp.seed_rnd(key || ':in') * 4) * 15)::int);
      a_end := day + TIME '12:00' + make_interval(mins => (floor(pg_temp.seed_rnd(key || ':lunch') * 3) * 10)::int);
      b_start := a_end + INTERVAL '45 minutes';
      mins := 480 - extract(epoch FROM a_end - a_start)::int / 60 + (floor(pg_temp.seed_rnd(key || ':out') * 7) * 10)::int - 20;
      b_end := b_start + make_interval(mins => mins);
      INSERT INTO work_times (id, user_id, organization_id, check_in, check_out)
      VALUES (pg_temp.seed_id(key || ':work:1'), p.user_id, org, a_start AT TIME ZONE tz, a_end AT TIME ZONE tz),
             (pg_temp.seed_id(key || ':work:2'), p.user_id, org, b_start AT TIME ZONE tz, b_end AT TIME ZONE tz)
      ON CONFLICT (id) DO NOTHING;
      IF p.user_id IN ('acde0000-0000-4000-8000-000000000001', 'acde0000-0000-4000-8000-000000000005') THEN
        pick := 'acde0000-0000-4000-8003-000000000003';
        sub := CASE WHEN pg_temp.seed_rnd(key || ':sub') < 0.85 THEN 'acde0000-0000-4000-8004-000000000003' ELSE 'acde0000-0000-4000-8004-000000000004' END::uuid;
        comments := ARRAY['Buchhaltung', 'Angebote und Verträge', 'Personalthemen', 'Abstimmung Steuerberatung', 'Planung', 'Schulung'];
      ELSIF pg_temp.seed_rnd(key || ':project') < 0.55 THEN
        pick := 'acde0000-0000-4000-8003-000000000001';
        sub := CASE WHEN day < make_date(extract(year FROM today)::int, 3, 1) THEN 'acde0000-0000-4000-8004-000000000001' ELSE 'acde0000-0000-4000-8004-000000000002' END::uuid;
        comments := ARRAY['Workshop mit den Stadtwerken', 'Schnittstelle Zählerstände', 'Frontend Kundenkonto', 'Code-Review', 'Tests und Fehlerbehebung', 'Abstimmung mit Frau Vogel'];
      ELSIF pg_temp.seed_rnd(key || ':project') < 0.9 THEN
        pick := 'acde0000-0000-4000-8003-000000000002'; sub := NULL;
        comments := ARRAY['Produktkatalog', 'Warenkorb und Checkout', 'Anbindung Zahlungsanbieter', 'Design-Abstimmung', 'Deployment', 'Fehlerbehebung'];
      ELSE
        pick := 'acde0000-0000-4000-8003-000000000003'; sub := 'acde0000-0000-4000-8004-000000000004';
        comments := ARRAY['Team-Meeting', 'Weiterbildung', 'Interne Werkzeuge', 'Planung Sprint', 'Dokumentation', 'Wissensaustausch'];
      END IF;
      INSERT INTO project_times (id, user_id, organization_id, project_id, subproject_id, start_time, end_time, comment)
      VALUES (pg_temp.seed_id(key || ':project:1'), p.user_id, org, pick, sub, a_start AT TIME ZONE tz, (a_end - INTERVAL '10 minutes') AT TIME ZONE tz,
              comments[1 + floor(pg_temp.seed_rnd(key || ':c1') * 6)::int]),
             (pg_temp.seed_id(key || ':project:2'), p.user_id, org, pick, sub, b_start AT TIME ZONE tz, (b_end - INTERVAL '15 minutes') AT TIME ZONE tz,
              comments[1 + floor(pg_temp.seed_rnd(key || ':c2') * 6)::int])
      ON CONFLICT (id) DO NOTHING;
    END LOOP;
  END LOOP;
END $$;
UPDATE project_times t SET description = t.comment
WHERE t.organization_id = 'acde0000-0000-4000-8000-000000000000' AND t.description IS NULL
  AND t.project_id IN ('acde0000-0000-4000-8003-000000000001', 'acde0000-0000-4000-8003-000000000002');

-- Acme DE's timesheets: every month of the history before this one submitted and approved, the working-time one by the
-- manager in force, the project ones by the project's owner; Lisa has not handed in last month yet.
INSERT INTO timesheet_periods (id, organization_id, user_id, period_start, period_end, status, submitted_at, reviewed_by_user_id, reviewed_at)
SELECT pg_temp.seed_id(m.user_id || ':timesheet:' || mo::date), m.organization_id, m.user_id, mo::date, (mo + INTERVAL '1 month')::date, 'approved',
       ((mo + INTERVAL '1 month')::timestamp + TIME '17:30') AT TIME ZONE 'Europe/Berlin',
       pg_temp.seed_manager(m.organization_id, m.user_id, (mo + INTERVAL '1 month - 1 day')::date),
       ((mo + INTERVAL '1 month 2 days')::timestamp + TIME '09:10') AT TIME ZONE 'Europe/Berlin'
FROM organization_memberships m
CROSS JOIN LATERAL generate_series(date_trunc('month', greatest(m.start_date, make_date(extract(year FROM (now() AT TIME ZONE 'Europe/Berlin'))::int - 1, 1, 1))),
                                   date_trunc('month', (now() AT TIME ZONE 'Europe/Berlin')::date) - INTERVAL '1 month', INTERVAL '1 month') AS mo
WHERE m.organization_id = 'acde0000-0000-4000-8000-000000000000' AND m.status = 'active' AND m.start_date IS NOT NULL
  AND pg_temp.seed_manager(m.organization_id, m.user_id, (mo + INTERVAL '1 month - 1 day')::date) IS NOT NULL
  AND NOT (m.user_id = 'acde0000-0000-4000-8000-000000000003'
           AND mo = date_trunc('month', (now() AT TIME ZONE 'Europe/Berlin')::date) - INTERVAL '1 month')
ON CONFLICT (organization_id, user_id, period_start) DO NOTHING;
INSERT INTO project_time_periods (id, organization_id, user_id, project_id, period_start, period_end, status, submitted_at, reviewed_by_user_id, reviewed_at)
SELECT pg_temp.seed_id(t.user_id || ':project-timesheet:' || t.project_id || ':' || t.month), t.organization_id, t.user_id, t.project_id,
       t.month, (t.month + INTERVAL '1 month')::date, 'approved',
       ((t.month + INTERVAL '1 month')::timestamp + TIME '17:35') AT TIME ZONE 'Europe/Berlin',
       COALESCE(pr.owner_user_id, t.user_id),
       ((t.month + INTERVAL '1 month 3 days')::timestamp + TIME '11:00') AT TIME ZONE 'Europe/Berlin'
FROM (
  SELECT DISTINCT pt.user_id, pt.organization_id, pt.project_id, date_trunc('month', pt.start_time AT TIME ZONE 'Europe/Berlin')::date AS month
  FROM project_times pt
  WHERE pt.organization_id = 'acde0000-0000-4000-8000-000000000000' AND pt.project_id IS NOT NULL
    AND pt.start_time < (date_trunc('month', now() AT TIME ZONE 'Europe/Berlin') AT TIME ZONE 'Europe/Berlin')
) t
JOIN projects pr ON pr.id = t.project_id
WHERE NOT (t.user_id = 'acde0000-0000-4000-8000-000000000003'
           AND t.month = date_trunc('month', (now() AT TIME ZONE 'Europe/Berlin')::date) - INTERVAL '1 month')
ON CONFLICT (organization_id, user_id, project_id, period_start) DO NOTHING;

-- Social DE's dates: training every Thursday evening for the next six weeks and the Mitgliederversammlung.
INSERT INTO events (id, organization_id, title, description, location, starts_at, original_start, ends_at, all_day, ask_response, mail_invite, answers_public, created_by)
SELECT pg_temp.seed_id('social-de:' || v.k), '5cde0000-0000-4000-8000-000000000000', v.title, v.description, v.location,
       (v.d::timestamp + v.t) AT TIME ZONE 'Europe/Berlin', (v.d::timestamp + v.t) AT TIME ZONE 'Europe/Berlin',
       (v.d::timestamp + v.t + v.len) AT TIME ZONE 'Europe/Berlin', false, v.ask, false, true, '5cde0000-0000-4000-8000-000000000001'
FROM (
  SELECT 'training:' || g::date AS k, 'Training' AS title, 'Training der ersten Mannschaft' AS description, 'Sportpark Müngersdorf, Platz 3' AS location,
         g::date AS d, TIME '19:00' AS t, INTERVAL '90 minutes' AS len, false AS ask
  FROM generate_series((now() AT TIME ZONE 'Europe/Berlin')::date + ((4 - extract(isodow FROM (now() AT TIME ZONE 'Europe/Berlin')::date)::int + 7) % 7),
                       (now() AT TIME ZONE 'Europe/Berlin')::date + 42, INTERVAL '7 days') g
  UNION ALL
  SELECT 'mv', 'Mitgliederversammlung', 'Tagesordnung: Berichte des Vorstands, Kassenbericht, Entlastung, Haushaltsplan, Beiträge, Verschiedenes.',
         'Vereinsheim, Aachener Straße 703, Köln', (now() AT TIME ZONE 'Europe/Berlin')::date + 30, TIME '19:30', INTERVAL '150 minutes', true
) v
ON CONFLICT DO NOTHING;

-- On the login screen's demo-account dropdown: Acme DE's managing director and accountant, Social DE's chair.
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('13', '{"name":"Acme DE (Geschäftsführerin)","user":"anna@acme-de.com","password":"anna","group":"sme"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '13');
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('14', '{"name":"Acme DE (Buchhaltung)","user":"finn@acme-de.com","password":"finn","group":"sme"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '14');
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('15', '{"name":"Acme DE (User)","user":"lisa@acme-de.com","password":"lisa","group":"sme"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '15');
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('16', '{"name":"Verein (Social DE, Vorsitz)","user":"klaus@social-de.com","password":"klaus","group":"club"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '16');
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('17', '{"name":"Verein (Social DE, Kasse)","user":"petra@social-de.com","password":"petra","group":"club"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '17');

-- The club on the login screen's demo-account dropdown.
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('08', '{"name":"Verein (Social, owner)","user":"admin@social.com","password":"admin"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '08');
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('09', '{"name":"Verein (Social, HR)","user":"uma@social.com","password":"uma"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '09');
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('10', '{"name":"Verein (Social, member)","user":"ueli@social.com","password":"ueli"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '10');
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('11', '{"name":"Verein (Social, member)","user":"urs@social.com","password":"urs"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '11');
-- Globx through Admin (his address is in Acme and Globx: `org` opens Globx after signing in).
UPDATE instance_settings SET "values" = "values" || jsonb_build_object('12', '{"name":"Admin (Globx)","user":"admin@acme.com","password":"admin","group":"sme","org":"globx"}')
WHERE key = 'login.demo_accounts' AND NOT ("values" ? '12');
-- Each entry's group, where it has none: the demo start page lists the shared organizations by kind (DemoStart.tsx), the
-- club's people under "club", the others under "sme" (small and medium companies).
UPDATE instance_settings s SET "values" = (
  SELECT jsonb_object_agg(e.k, CASE
    WHEN jsonb_typeof(e.v) <> 'string' OR (e.v #>> '{}') !~ '^\s*\{' OR (e.v #>> '{}')::jsonb ? 'group' THEN e.v
    ELSE to_jsonb(((e.v #>> '{}')::jsonb || jsonb_build_object('group',
      CASE WHEN (e.v #>> '{}')::jsonb ->> 'user' LIKE '%@social.com' THEN 'club' ELSE 'sme' END))::text) END)
  FROM jsonb_each(s."values") AS e(k, v))
WHERE s.key = 'login.demo_accounts';

-- Whoever leads a department or is someone's manager holds the manager role (the approvals and their people's data
-- go by reporting line, which the role's permissions open): Ulla (HR), Fido (Finance) and Admin (Frontdesk) at Acme,
-- the club's admin at Social. Last, after every department and assignment above.
INSERT INTO membership_roles (membership_id, role_id)
SELECT m.id, r.id
FROM organization_memberships m
JOIN roles r ON r.organization_id = m.organization_id AND r.name = 'manager'
WHERE m.organization_id IN ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c')
  AND (EXISTS (SELECT 1 FROM departments d WHERE d.organization_id = m.organization_id AND d.leader_user_id = m.user_id)
    OR EXISTS (SELECT 1 FROM employee_assignments a WHERE a.organization_id = m.organization_id AND a.manager_user_id = m.user_id))
ON CONFLICT (membership_id, role_id) DO NOTHING;

-- Every person belongs to the organization of their membership (users.organization_id, changeset 178).
UPDATE users u SET organization_id = m.organization_id
FROM organization_memberships m
WHERE m.user_id = u.id AND u.organization_id IS NULL;
