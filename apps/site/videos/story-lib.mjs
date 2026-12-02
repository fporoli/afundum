// What the Praxisbeispiele's scripts share (story.mjs, fixed.mjs): the local stack's addresses, the app's texts from
// its own dictionaries (so the same script clicks the same labels in every language), the API, a browser page signed
// in as a demo user in a given language, the client's mail from Mailpit and a PDF's pages as pictures.
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const WEB = process.env.STORY_WEB || 'http://localhost:3002';
export const API = process.env.STORY_API || 'http://localhost:8002/api/v1';
export const MAILPIT = process.env.STORY_MAILPIT || 'http://localhost:8026';
/** Acme, the demo's organization. */
export const ORG = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
export const LANGS = ['de', 'fr', 'it', 'en'];
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The app's texts per language: the core's dictionaries and those of the plugins the stories use. */
export async function appTexts() {
  const texts = {};
  for (const [file, name] of [['apps/web/src/dictionaries.ts', 'DICTIONARIES'], ['plugins/cases/web/texts.ts', 'CASES_TEXTS'],
    ['plugins/billing/web/texts.ts', 'BILLING_TEXTS'], ['plugins/expenses/web/texts.ts', 'EXPENSE_TEXTS']]) {
    const mod = await import(pathToFileURL(join(REPO, file)).href);
    for (const lang of LANGS) Object.assign((texts[lang] ??= {}), mod[name][lang]);
  }
  return texts;
}

/** The website's texts per language (apps/site/src/i18n). */
export async function siteTexts() {
  const texts = {};
  for (const lang of LANGS) texts[lang] = (await import(pathToFileURL(join(REPO, 'apps', 'site', 'src', 'i18n', `${lang}.mjs`)).href)).default;
  return texts;
}

const PASSWORDS = { super: 'super', marta: 'marta', fido: 'fido', adam: 'adam', marco: 'marco', ueli: 'ueli' };

export async function api(token, method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: WEB, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json().catch(() => ({ ok: false, error: `http-${res.status}` }));
}

export async function session(user) {
  const r = await api(null, 'POST', '/auth/login', { email: `${user}@acme.com`, password: PASSWORDS[user] });
  if (!r.ok) throw new Error(`login ${user}: ${r.error}`);
  const { ok, ...rest } = r;
  return rest;
}

/** The month a story's work falls in: this one from the 21st on, else the one before (yyyy-mm). */
export function storyMonth() {
  const now = new Date(); // real time: the recording's own date, for the dates it types
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - (now.getDate() >= 21 ? 0 : 1), 1));
  return d.toISOString().slice(0, 7);
}

/** Drops and recreates local's database (migrate + seed): every run starts on the demo data as it is. */
export function resetLocal() {
  console.log('story: local:resetdb');
  const r = spawnSync('npm', ['run', '-s', 'local:resetdb'], { cwd: REPO, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('local:resetdb failed');
}

/**
 * A browser page signed in as `user`, the app in `lang`, without the instance badge (it says LOCAL). `scale` is the
 * device scale (2 for sharp stills); `init` is an extra init script (e.g. the video's overlay).
 */
export async function open(browser, user, lang, { scale = 2, init = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: scale, locale: 'de-CH', timezoneId: 'Europe/Zurich', acceptDownloads: true });
  const s = await session(user);
  const set = await api(s.token, 'PATCH', `/users/${s.userId}`, { locale: lang });
  if (!set.ok) throw new Error(`locale ${user}: ${set.error}`);
  const fresh = await session(user);
  await context.addInitScript(([sess, l]) => {
    if (!sessionStorage.getItem('story.set')) {
      localStorage.setItem('worktime.session', sess);
      localStorage.setItem('worktime.locale', l);
      sessionStorage.setItem('story.set', '1');
    }
  }, [JSON.stringify(fresh), lang]);
  if (init) await context.addInitScript(init);
  await context.route('**/api/v1/health', async (route) => {
    const res = await route.fetch();
    const body = await res.json().catch(() => null);
    // A name the badge does not know: no badge, while the app still offers its test files (instance.ts).
    if (body && typeof body === 'object' && body.instance) body.instance = { ...body.instance, name: 'story' };
    await route.fulfill({ response: res, json: body });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => console.log(`  pageerror (${user}): ${String(e).split('\n')[0]}`));
  // The app asks the browser to confirm some steps (e.g. sending material to the AI): the person agrees.
  page.on('dialog', (d) => { void d.accept(); });
  return { context, page, token: fresh.token };
}

export async function go(page, hash) {
  await page.goto(`${WEB}/${hash}`);
  await page.locator('header').first().waitFor();
  await page.waitForLoadState('networkidle').catch(() => {});
  await sleep(800);
}

/** The newest mail to `to` in local's Mailpit, with its text and attachments. */
export async function latestMail(to) {
  const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
  const msg = list.messages?.[0];
  if (!msg) throw new Error(`no mail to ${to}`);
  return (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json();
}

/** A mail attachment's bytes. */
export async function mailPart(mail, part) {
  return Buffer.from(await (await fetch(`${MAILPIT}/api/v1/message/${mail.ID}/part/${part.PartID}`)).arrayBuffer());
}

/** The mail labels of the mail card. */
const MAIL_LABELS = { de: { to: 'An' }, fr: { to: 'À' }, it: { to: 'A' }, en: { to: 'To' } };

/**
 * A mail as the client reads it (Mailpit's own view is English and shows the test sender): to, subject, text and
 * attachments, labelled in the story's language; the card is `#mail`.
 */
export function mailHtml(mail, lang) {
  const h = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<html><body style="margin:0;background:#f5f7fc;font-family:-apple-system,Helvetica,Arial,sans-serif;color:#111a33">
<div id="mail" style="margin:24px;background:#fff;border:1px solid #e3e7f0;border-radius:12px;padding:24px 28px;max-width:820px">
<div style="font-size:20px;font-weight:700;margin-bottom:14px">${h(mail.Subject)}</div>
<div style="font-size:14px;color:#5b6474;margin-bottom:18px">${MAIL_LABELS[lang].to}: ${h((mail.To ?? []).map((x) => x.Address).join(', '))}</div>
<div style="white-space:pre-wrap;font-size:15px;line-height:1.55;border-top:1px solid #e3e7f0;padding-top:16px">${h(mail.Text)}</div>
<div style="margin-top:18px;display:flex;gap:10px">${(mail.Attachments ?? []).map((x) => `<span style="display:inline-flex;align-items:center;gap:8px;border:1px solid #e3e7f0;border-radius:8px;padding:8px 12px;font-size:14px">📄 ${h(x.FileName)}</span>`).join('')}</div>
</div></body></html>`;
}

/**
 * A PDF's pages as pictures (pdf.js from the web app's node_modules, in the page): `<out>/<prefix>-p<n>-<lang>.png`.
 * Returns the number of pages.
 */
export async function pdfPages(page, file, prefix, lang, out) {
  const pdfjs = join(REPO, 'node_modules', 'pdfjs-dist', 'legacy', 'build');
  copyFileSync(join(pdfjs, 'pdf.mjs'), join(out, 'pdf.mjs'));
  copyFileSync(join(pdfjs, 'pdf.worker.mjs'), join(out, 'pdf.worker.mjs'));
  writeFileSync(join(out, 'pdf.html'), `<!doctype html><html><body style="margin:0;background:#888"><div id="pages"></div><script type="module">
import * as pdfjs from './pdf.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = './pdf.worker.mjs';
const data = Uint8Array.from(atob(window.PDF), (c) => c.charCodeAt(0));
const doc = await pdfjs.getDocument({ data }).promise;
for (let n = 1; n <= doc.numPages; n++) {
  const p = await doc.getPage(n); const vp = p.getViewport({ scale: 2 });
  const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.id = 'p' + n; c.style.display = 'block'; c.style.margin = '0 0 10px';
  document.getElementById('pages').appendChild(c);
  await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
}
window.done = doc.numPages;
</script></body></html>`);
  await page.addInitScript((b64) => { window.PDF = b64; }, readFileSync(file).toString('base64'));
  // Module scripts do not load from file://: a small server for the folder.
  const server = createServer((req, res) => {
    const name = decodeURIComponent((req.url ?? '/').split('?')[0].slice(1));
    try { res.writeHead(200, { 'Content-Type': name.endsWith('.mjs') ? 'text/javascript' : 'text/html' }); res.end(readFileSync(join(out, name))); }
    catch { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  await page.goto(`http://127.0.0.1:${server.address().port}/pdf.html`);
  await page.waitForFunction(() => window.done, null, { timeout: 30000 });
  const n = await page.evaluate(() => window.done);
  for (let i = 1; i <= n; i++) await page.locator('#p' + i).screenshot({ path: join(out, `${prefix}-p${i}-${lang}.png`) });
  server.close();
  console.log(`  pdf ${prefix}: ${n} pages`);
  return n;
}
