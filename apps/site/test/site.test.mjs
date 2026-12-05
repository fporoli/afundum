import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DICTS, build, jpegSize, missingOperatorFields } from '../build.mjs';
import { LANGS, PAGES, pagePath } from '../src/layout.mjs';
import { preferredLang } from '../serve.mjs';
import baseConfig from '../site.config.mjs';

const fullConfig = { ...baseConfig, appUrl: 'https://app.example.ch', contactUrl: 'https://api.example.ch/api/v1/public/contact', operator: { ...baseConfig.operator, name: 'Test Person', street: 'Weg 1', city: '8000 Zürich' } };
const read = (out, path) => readFileSync(join(out, path, 'index.html'), 'utf8');

test('the website is in English; every text is there, and none of apensum\'s topics', () => {
  assert.deepEqual(LANGS, ['en']);
  for (const [key, value] of Object.entries(DICTS.en)) assert.ok(JSON.stringify(value).trim().length > 2, `${key}: empty`);
  // afundum sells no modules, prices, hosting, demo or chatbot; apensum is named only as the product built on it.
  const named = Object.entries(DICTS.en).filter(([, v]) => /apensum/i.test(JSON.stringify(v))).map(([k]) => k).sort();
  assert.deepEqual(named, ['home.apensum.text', 'opensource.faq.a']);
  assert.doesNotMatch(JSON.stringify(DICTS.en), /appdemo|expense|assessment|roster|invoic|billing|whistle|brochure|chatbot|\bprice|(?<!self-)\bhosted\b/i);
});

test('slugs are unique and URL-safe', () => {
  const paths = PAGES.map((p) => pagePath(DICTS, 'en', p));
  assert.equal(new Set(paths).size, paths.length);
  for (const p of paths) assert.match(p, /^\/en\/([a-z-]+\/)?$/, p);
});

test('builds every page; internal links resolve; nothing loads from third parties', () => {
  const out = mkdtempSync(join(tmpdir(), 'afundum-site-'));
  try {
    const { files, missing } = build({ outDir: out, config: fullConfig, log: { warn() {} } });
    assert.deepEqual(missing, []);
    for (const page of PAGES) assert.ok(files.includes(join(pagePath(DICTS, 'en', page), 'index.html')), page);
    for (const f of ['index.html', '404.html', 'sitemap.xml', 'robots.txt', 'favicon.svg', 'assets/site.css', 'brand/afundum-logo-512.png']) assert.ok(existsSync(join(out, f)), f);

    for (const file of files.filter((f) => f.endsWith('.html'))) {
      const html = readFileSync(join(out, file), 'utf8');
      assert.doesNotMatch(html, /\{\{\w+\}\}/, `${file}: unfilled placeholder`);
      assert.doesNotMatch(html, /undefined|\[object Object\]/, `${file}: rendering bug`);
      // No mailto: links (they do nothing without a mail program): buttons lead to the contact form.
      assert.doesNotMatch(html, /mailto:/, `${file}: mailto link`);
      // The phone number is only behind the reveal button, never readable in the HTML.
      const digits = fullConfig.operator.phone.replace(/\D/g, '');
      assert.ok(!html.replace(/\D/g, ' ').includes(digits.slice(-7)) && !html.includes(fullConfig.operator.phone), `${file}: phone in plain text`);
      // Only same-site resources: no external src= and no external stylesheet.
      for (const m of html.matchAll(/\s(?:src|href|poster)="([^"]+)"/g)) {
        const url = m[1];
        if (/^#/.test(url) || [fullConfig.appUrl, fullConfig.demoUrl, fullConfig.about.linkedin, fullConfig.sourceUrl].includes(url)) continue;
        // The repository's own documents (the plugin tutorial).
        if (fullConfig.sourceUrl && url.startsWith(`${fullConfig.sourceUrl}/blob/`)) continue;
        if (/^https:\/\//.test(url)) {
          assert.ok(url.startsWith(`https://${fullConfig.domain}/`), `${file}: external link ${url}`);
          continue;
        }
        const path = url.split(/[?#]/)[0];
        const target = path.endsWith('/') ? join(out, path, 'index.html') : join(out, path);
        assert.ok(existsSync(target), `${file}: broken link ${url}`);
      }
    }

    const home = read(out, 'en');
    assert.match(home, /<html lang="en">/);
    // For developers: the hero shows the quick start (cloning the source), the header leads to GitHub.
    assert.match(home, new RegExp(`git clone ${fullConfig.sourceUrl}\\.git`));
    assert.match(home, /npm run dev:up/);
    // A modular framework: modules, plugins (with the command that makes one) and country packs.
    assert.match(home, /modular, open-source framework/);
    assert.match(home, /node scripts\/plugins\.mjs new /);
    assert.match(home, /apensum is a product built on afundum[^<]*<a href="\/en\/contact\/\?topic=modules#contact-form">/);
    assert.match(read(out, 'en/get-started'), /id="plugin"/);
    assert.match(home, new RegExp(`class="header-github" href="${fullConfig.sourceUrl}" rel="noopener">`));
    // A technical site: no call-to-action band, no tiles.
    assert.doesNotMatch(home, /cta-band|mod-tile/);
    assert.doesNotMatch(home, /class="langs"/, 'one language: no language switcher');
    // The home page's holidays come from a country pack.
    assert.match(home, /Switzerland · ZH/);
    // The Countries page's table is read from the packs: both countries and their regions.
    const countries = read(out, 'en/countries');
    assert.match(countries, /<th scope="row">Switzerland<\/th>\s*<td>26 × Canton<\/td>/);
    assert.match(countries, /<th scope="row">Germany<\/th>\s*<td>16 × Federal state<\/td>/);
    assert.match(countries, /href="\/en\/contact\/\?topic=partner#contact-form"/);
    // The vacation law, payroll formats and the time zone and currency come from the packs too.
    assert.match(countries, /25 for young people under 18 \(§19 JArbSchG\)/);
    assert.match(countries, /<td>Abacus, Bexio<\/td>/);
    assert.match(countries, /<td>Europe\/Berlin<br>EUR<\/td>/);
    // Get started: the steps from a clone to a server, the demo accounts.
    const start = read(out, 'en/get-started');
    assert.match(start, /id="start"/);
    assert.match(start, /admin@acme\.com \/ admin/);
    assert.match(start, /npm run local:up/);
    for (const removed of ['pricing', 'expenses', 'cases-assessments', 'clubs', 'platform', 'build-a-module', 'references', 'brochures']) assert.ok(!existsSync(join(out, 'en', removed)), removed);
    for (const lang of ['de', 'fr', 'it']) assert.ok(!existsSync(join(out, lang)), lang);

    // News: the forms post to the same API as the contact form and come back to their result pages.
    const newsApi = fullConfig.contactUrl.replace(/\/contact$/, '/newsletter');
    const news = read(out, 'en/news');
    assert.match(news, new RegExp(`action="${newsApi}/subscribe"`));
    assert.match(news, new RegExp(`action="${newsApi}/unsubscribe-request"`));
    assert.match(news, /name="ok" value="\/en\/news\/check-inbox\/"/);
    assert.match(news, /name="website"/, 'honeypot');
    for (const kind of ['check-inbox', 'unsubscribe', 'error']) assert.ok(existsSync(join(out, 'en', 'news', kind, 'index.html')), kind);
    assert.match(read(out, 'en/contact'), new RegExp(`class="news-form compact" method="post" action="${newsApi}/subscribe"`), 'the footer form on every page');
    assert.match(read(out, 'en/privacy'), /<h2 id="newsletter">/);
    assert.match(read(out, 'en/about'), /Hello, I am Test Person, a computer science graduate/);

    // The legal notice: the operator, the phone only behind the reveal button.
    const impressum = read(out, 'en/legal-notice');
    assert.match(impressum, /<dt>Operator<\/dt><dd>Test Person<\/dd>/);
    const encoded = impressum.match(/data-v="([^"]+)"/)[1];
    assert.equal([...Buffer.from(encoded, 'base64').toString('utf8')].reverse().join(''), fullConfig.operator.phone);
    assert.match(impressum, /<script src="\/assets\/reveal\.js\?v=[0-9a-f]{10}" defer><\/script>/);
    assert.doesNotMatch(home, /reveal\.js/);
    assert.match(impressum, /<span class="email">info@afundum\.com<\/span>/);

    // The contact form posts to the API and names the pages it comes back to, which exist.
    const contact = read(out, 'en/contact');
    assert.match(contact, /<form id="contact-form" class="card contact-card contact-form" method="post" action="https:\/\/api\.example\.ch\/api\/v1\/public\/contact">/);
    assert.match(contact, /<input type="hidden" name="ok" value="\/en\/contact\/thanks\/">/);
    assert.match(contact, /<input type="hidden" name="fail" value="\/en\/contact\/error\/">/);
    assert.match(contact, /<label class="hp" aria-hidden="true">[^<]*<input name="website" tabindex="-1"/);
    assert.match(contact, /<select name="topic"><option value="general">[^<]+<\/option><option value="modules">Modules for afundum<\/option><option value="partner">[^<]+<\/option><\/select>/);
    assert.match(contact, /<script src="\/assets\/contact\.js\?v=[0-9a-f]{10}" defer><\/script>/);
    assert.doesNotMatch(home, /contact\.js|chat\.js/);
    for (const page of ['en/contact/thanks', 'en/contact/error']) assert.match(read(out, page), /<meta name="robots" content="noindex">/, page);
    const sitemap = readFileSync(join(out, 'sitemap.xml'), 'utf8');
    assert.match(sitemap, /\/en\/countries\//);
    assert.doesNotMatch(sitemap, /thanks/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('a strict build refuses an incomplete legal notice', () => {
  const out = mkdtempSync(join(tmpdir(), 'afundum-site-'));
  try {
    // contactUrl set explicitly: the deploy runs these tests with SITE_CONTACT_URL in the environment.
    const empty = { ...baseConfig, contactUrl: '', operator: { ...baseConfig.operator, name: '', street: '', city: '' } };
    assert.deepEqual(missingOperatorFields(empty), ['name', 'street', 'city']);
    assert.throws(() => build({ outDir: out, strict: true, config: empty }), /Impressum/);
    const warnings = [];
    build({ outDir: out, config: empty, log: { warn: (m) => warnings.push(m) } });
    assert.equal(warnings.length, 1);
    // Without a contact URL there is no form, only the address to copy.
    const contact = read(out, 'en/contact');
    assert.doesNotMatch(contact, /<form|contact\.js/);
    assert.match(contact, /<span class="email">info@afundum\.com<\/span>/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('/ goes to the English site, whatever the browser asks for', () => {
  assert.equal(preferredLang('fr-CH,fr;q=0.9,en;q=0.8'), 'en');
  assert.equal(preferredLang('en-US,en'), 'en');
  assert.equal(preferredLang(undefined), 'en');
});

/** The smallest JPEG header jpegSize reads: SOI, then a SOF0 segment with height and width. */
const fakeJpeg = (width, height) =>
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

test('feature screenshots: sized, shown where they exist', () => {
  assert.deepEqual(jpegSize(fakeJpeg(2080, 1512)), { width: 2080, height: 1512 });
  assert.equal(jpegSize(Buffer.from('not a jpeg')), null);
  const out = mkdtempSync(join(tmpdir(), 'afundum-site-'));
  const media = join(out, 'media-src');
  try {
    mkdirSync(media);
    writeFileSync(join(media, 'feature-time-1-en.jpg'), fakeJpeg(400, 300));
    build({ outDir: join(out, 'a'), config: fullConfig, log: { warn() {} }, mediaDir: media });
    const features = read(join(out, 'a'), 'en/features');
    assert.match(features, /<img src="\/media\/feature-time-1-en\.jpg\?v=[0-9a-f]{10}" alt="[^"]+" loading="lazy" decoding="async" width="400" height="300">/);
    // Groups without pictures have none.
    assert.doesNotMatch(features, /<section class="feature-group" id="project">[\s\S]*?<img[\s\S]*?<\/section>\s*<section class="feature-group" id="absences">/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('news posts: the News page loads them from the API with news.js; nothing without an API', () => {
  const out = mkdtempSync(join(tmpdir(), 'afundum-site-'));
  try {
    build({ outDir: join(out, 'a'), config: fullConfig, log: { warn() {} } });
    const news = read(join(out, 'a'), 'en/news');
    assert.match(news, /<div id="news-posts" class="news-posts" data-api="https:\/\/api\.example\.ch\/api\/v1\/public\/news" data-lang="en" data-locale="en-GB"/);
    assert.match(news, /<script src="\/assets\/news\.js\?v=[0-9a-f]{10}" defer><\/script>/);
    assert.match(news, /<noscript>/);
    assert.doesNotMatch(news, /&lt;span/, 'HTML handed to a text placeholder would be shown as code');
    assert.doesNotMatch(read(join(out, 'a'), 'en'), /news\.js/, 'only on the News page');
    build({ outDir: join(out, 'b'), config: { ...fullConfig, contactUrl: '' }, log: { warn() {} } });
    assert.doesNotMatch(read(join(out, 'b'), 'en/news'), /news-posts|news\.js/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('structured data: who runs the site on every page, the website and the application on the home page', () => {
  const out = mkdtempSync(join(tmpdir(), 'afundum-site-'));
  try {
    build({ outDir: out, config: fullConfig, log: { warn() {} } });
    const ld = (page) => {
      const html = readFileSync(join(out, pagePath(DICTS, 'en', page), 'index.html'), 'utf8');
      const m = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
      assert.ok(m, `${page}: no JSON-LD`);
      return JSON.parse(m[1])['@graph'];
    };
    const home = ld('home');
    assert.deepEqual(home.map((x) => x['@type']), ['Organization', 'WebSite', 'SoftwareApplication']);
    const app = home[2];
    assert.equal(app.name, 'afundum');
    assert.equal(app.isAccessibleForFree, true);
    assert.equal(app.offers, undefined, 'no prices');
    assert.equal(app.license, 'https://www.gnu.org/licenses/agpl-3.0.html');
    assert.ok(app.description.length > 50);
    // Nothing the site does not say: no ratings, no street, no phone.
    assert.doesNotMatch(JSON.stringify(home), /aggregateRating|review|telephone|streetAddress/);
    assert.deepEqual(ld('security').map((x) => x['@type']), ['Organization']);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
