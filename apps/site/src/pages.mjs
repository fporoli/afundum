import { COUNTRY_PACKS, packText, regionName } from '../../../packages/shared/src/country/index.ts';
import { githubMark, icon } from './icons.mjs';
import { esc, layout, newsletterForm, pagePath } from './layout.mjs';

const PILLARS = [
  ['attendance', 'clock'],
  ['project', 'briefcase'],
  ['absences', 'calendar'],
  ['balances', 'scale'],
  ['approvals', 'inbox'],
  ['reports', 'scale'],
];
export const FEATURE_GROUPS = [
  ['time', 'clock'],
  ['mobile', 'phone'],
  ['project', 'briefcase'],
  ['absences', 'calendar'],
  ['balances', 'scale'],
  ['timesheets', 'check'],
  ['importexport', 'sync'],
  ['requests', 'chat'],
  ['documents', 'doc'],
  ['admin', 'sliders'],
  ['tenants', 'building'],
  ['access', 'key'],
  ['customize', 'layers'],
  ['languages', 'globe'],
];
/**
 * Screenshots per feature group (media/feature-<shot>-<lang>.jpg, taken by videos/screens.mjs).
 * The languages group shows the dashboard in two other languages; customize and cases have their video.
 */
export const FEATURE_SHOTS = {
  time: ['time-1', 'time-2', 'time-3'],
  mobile: ['mobile-1', 'mobile-2'],
  project: ['project-1'],
  absences: ['absences-1'],
  balances: ['balances-1', 'balances-2', 'balances-3'],
  timesheets: ['timesheets-1'],
  expenses: ['expenses-1'],
  requests: ['requests-1'],
  documents: ['documents-1'],
  admin: ['admin-1', 'admin-2'],
  tenants: ['tenants-1'],
  access: ['access-1', 'access-2'],
};
const OTHER_LANGS = { de: ['fr', 'it'], fr: ['de', 'it'], it: ['de', 'fr'], en: ['de', 'fr'] };
const SECURITY = [
  ['encryption', 'lock'],
  ['transit', 'key'],
  ['twofactor', 'phone'],
  ['permissions', 'shield'],
  ['traceability', 'history'],
  ['separation', 'layers'],
  ['assistant', 'sparkle'],
  ['website', 'globe'],
  ['opensource', 'code'],
];

/**
 * The phone number behind a "Show phone number" button: in the page only reversed and base64
 * encoded, decoded on click by static/assets/reveal.js (pages using it pass `reveal: true`).
 */
export function phoneReveal(ctx) {
  const phone = ctx.config.operator.phone;
  if (!phone) return '';
  const v = Buffer.from([...phone].reverse().join(''), 'utf8').toString('base64');
  return `<span data-nosnippet><button type="button" class="reveal" data-v="${v}">${icon('phone')}${ctx.t('contact.showPhone')}</button></span>`;
}

/** What a contact message is about: the form's dropdown, preselected by `?topic=` (contact.js). */
export const CONTACT_TOPICS = ['general', 'modules', 'partner'];

const checklist = (items) => `<ul class="checklist">${items.map((i) => `<li>${icon('check')}<span>${i}</span></li>`).join('')}</ul>`;

function ctaBand() {
  // A technical site: no call-to-action band at the end of the pages.
  return '';
}

/** The country and region each language's holiday example shows (country packs, packages/shared/src/country). */
const EXAMPLE_REGION = { de: ['DE', 'BY'], fr: ['CH', 'VD'], it: ['CH', 'TI'], en: ['CH', 'ZH'] };

/** A region's public holidays of the coming year from its country pack, with the countries that have one. */
function countryCard(ctx) {
  const { t, lang, locale } = ctx;
  const now = new Date();
  const year = now.getUTCMonth() >= 9 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
  const [code, region] = EXAMPLE_REGION[lang];
  const pack = COUNTRY_PACKS[code];
  const list = pack.holidays(year, region);
  const shown = list.slice(0, 7);
  const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'UTC' });
  const rows = shown
    .map((h) => `<li><span>${esc(packText(pack.holidayNames[h.key], lang))}</span><time datetime="${h.date}">${esc(fmt.format(new Date(`${h.date}T12:00:00Z`)))}</time></li>`)
    .join('');
  const chips = Object.keys(COUNTRY_PACKS).map((c) => `<span class="canton${c === code ? ' on' : ''}">${c}</span>`).join('');
  return `<div class="card holiday-card">
  <div class="holiday-head">
    <strong>${t('countries.card.title', { year: String(year) })}</strong>
    <span class="muted">${esc(packText(pack.name, lang))} · ${esc(regionName(pack, region, lang))}</span>
  </div>
  <div class="cantons" aria-hidden="true">${chips}<span class="canton more">${t('countries.card.next')}</span></div>
  <ul class="holidays">${rows}</ul>
  ${list.length > shown.length ? `<p class="muted small">${t('countries.card.more', { n: String(list.length - shown.length) })}</p>` : ''}
  <p class="muted small">${t('countries.card.note')}</p>
</div>`;
}

/** The commands that run afundum on a developer machine (README "Dev and Local deployment"); the clone URL from config. */
function quickStart(ctx) {
  const repo = ctx.config.sourceUrl ? `${ctx.config.sourceUrl}.git` : 'https://github.com/fporoli/afundum.git';
  return [
    `git clone ${repo}`,
    'cd afundum',
    'cp env.example.dev.cfg .env.dev',
    'npm install',
    'npm run dev:up      # Postgres and Mailpit in Docker',
    'npm run dev:seed    # demo organizations and people',
    'npm run dev:api     # API on http://localhost:8003',
    'npm run dev:web     # web app on http://localhost:3003',
  ].join('\n');
}

/** The parts afundum is built from (README "Architecture"), each a card: `stack.<key>.title|text`. */
const STACK = [['plugins', 'plug'], ['api', 'layers'], ['web', 'phone'], ['db', 'sync'], ['auth', 'key'], ['countries', 'globe'], ['tests', 'check']];

/** How afundum is put together from parts (docs/dev/MODULES.md, docs/PLUGINS.md): `modular.<key>.title|text`. */
const MODULAR = [['core'], ['modules'], ['plugins'], ['countries']];

/** Making and running a plugin (docs/PLUGINS.md "A new plugin"). */
const PLUGIN_COMMANDS = [
  'node scripts/plugins.mjs new timeoff   # plugins/timeoff from the template',
  'node scripts/plugins.mjs build         # plugins/*/api -> dist/api',
  'node scripts/plugins.mjs test          # every plugin\'s tests',
  'npm run dev:migrate                    # the plugin\'s own tables',
];

export function home(ctx) {
  const { t, link, config } = ctx;
  const items = (prefix, list) => `<ul class="doc-list">
      ${list.map(([key]) => `<li><strong>${t(`${prefix}.${key}.title`)}</strong> – ${t(`${prefix}.${key}.text`)}</li>`).join('\n      ')}
    </ul>`;
  const links = [
    [link('opensource'), t('nav.opensource')],
    ...(config.demoUrl ? [[esc(config.demoUrl), t('cta.demo')]] : []),
    [link('features'), t('nav.features')],
    [link('countries'), t('nav.countries')],
    [link('security'), t('nav.security')],
    ...(config.sourceUrl ? [[esc(config.sourceUrl), 'GitHub']] : []),
  ];
  const body = `
<section class="doc">
  <div class="wrap narrow">
    <h1>afundum</h1>
    <p class="lead">${t('hero.lead')}</p>
    <p class="doc-links">${links.map(([href, label]) => `<a href="${href}">${label}</a>`).join(' · ')}</p>

    <h2>${t('home.quickstart.title')}</h2>
    <pre class="code">${esc(quickStart(ctx))}</pre>
    <p>${t('home.quickstart.after')}</p>

    <h2>${t('home.does.title')}</h2>
    ${items('pillars', PILLARS)}

    <h2>${t('home.modular.title')}</h2>
    <p>${t('home.modular.lead')}</p>
    ${items('modular', MODULAR)}
    <pre class="code">${esc(PLUGIN_COMMANDS.join('\n'))}</pre>
    <p><a href="${link('opensource')}#plugin">${t('home.modular.link')}</a>${tutorialUrl(ctx) ? ` · <a href="${esc(tutorialUrl(ctx))}" rel="noopener">${t('home.modular.tutorial')}</a>` : ''}</p>
    <p>${t('home.apensum.text')} <a href="${ctx.contactLink('modules')}">${t('home.apensum.link')}</a></p>

    <h2>${t('countries.home.eyebrow')}</h2>
    <p>${t('countries.home.lead')}</p>
    ${countryCard(ctx)}
    <p><a href="${link('countries')}">${t('countries.home.link')}</a></p>

    <h2>${t('stack.title')}</h2>
    ${items('stack', STACK)}

    <h2>${t('home.license.title')}</h2>
    <p>${t('home.oss.text')}</p>
  </div>
</section>`;
  return layout(ctx, { title: t('home.meta.title'), description: t('home.meta.description'), body });
}

/** A screenshot that opens full size; the page's language, else German. Null when not recorded. */
function shot(ctx, id, caption, lang = ctx.lang) {
  const { assets } = ctx;
  const name = [`feature-${id}-${lang}.jpg`, `feature-${id}-de.jpg`].find((n) => assets.media?.[n]);
  if (!name) return null;
  const size = assets.mediaSize?.[name];
  const dims = size ? ` width="${size.width}" height="${size.height}"` : '';
  return `<figure class="shot">
          <a href="${assets.media[name]}" title="${ctx.t('features.shot.enlarge')}" class="frame"><span class="window"><img src="${assets.media[name]}" alt="${caption}" loading="lazy" decoding="async"${dims}></span></a>
          <figcaption>${caption}</figcaption>
        </figure>`;
}

/** Feature groups shown with a demo video (media/demo-<id>.mp4, videos/record.mjs) instead of screenshots. */
const FEATURE_VIDEOS = { customize: 'developer' };

/** The pictures (or the video) of one feature group, between its intro and its list. */
function featureMedia(ctx, group) {
  const { t, lang, assets } = ctx;
  if (FEATURE_VIDEOS[group]) {
    const video = assets.media?.[`demo-${FEATURE_VIDEOS[group]}.mp4`];
    if (!video) return '';
    const poster = assets.media[`demo-${FEATURE_VIDEOS[group]}.jpg`];
    return `<figure class="shot feature-video">
          <div class="frame"><div class="window"><video controls preload="none" playsinline${poster ? ` poster="${poster}"` : ''} width="1440" height="900" aria-label="${t(`features.${group}.video`)}">
            <source src="${video}" type="video/mp4">
          </video></div></div>
          <figcaption>${t(`features.${group}.video`)}</figcaption>
        </figure>`;
  }
  const figures =
    group === 'languages'
      ? OTHER_LANGS[lang].map((l) => shot(ctx, 'time-1', t('features.shot.languages'), l))
      : (FEATURE_SHOTS[group] ?? []).map((id) => shot(ctx, id, t(`features.shot.${id}`)));
  const shown = figures.filter(Boolean);
  if (!shown.length) return '';
  // Phone screenshots are tall: shown side by side at phone size, not across the column.
  return `<div class="shots${shown.length > 1 ? ' two' : ''}${group === 'mobile' ? ' phones' : ''}">
        ${shown.join('\n        ')}
      </div>`;
}

export function features(ctx) {
  const { t } = ctx;
  const toc = FEATURE_GROUPS.map(([g, ic]) => `<a href="#${g}">${icon(ic)}${t(`features.${g}.title`)}</a>`).join('');
  const groups = FEATURE_GROUPS.map(
    ([g, ic]) => `<section class="feature-group" id="${g}">
      <div class="feature-group-head">
        <div class="feature-icon">${icon(ic)}</div>
        <div>
          <h2>${t(`features.${g}.title`)}</h2>
          <p class="lead">${t(`features.${g}.lead`)}</p>
        </div>
      </div>
      ${featureMedia(ctx, g)}
      ${checklist(t.list(`features.${g}.items`))}
      ${g === 'mobile' ? `<div class="feature-action" style="margin-top: 18px;"><a class="btn btn-primary btn-sm" href="${ctx.demo}">${icon('phone')}${t('features.mobile.demoCta')}</a></div>` : ''}
    </section>`,
  ).join('\n');
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('nav.features')}</p>
    <h1>${t('features.title')}</h1>
    <p class="lead">${t('features.lead')}</p>
  </div>
</section>
<div class="wrap with-toc">
  <nav class="toc" aria-label="${t('features.toc')}">${toc}</nav>
  <div class="feature-groups">
${groups}
  </div>
</div>
${ctaBand(ctx)}`;
  return layout(ctx, { title: t('features.meta.title'), description: t('features.meta.description'), body });
}

/** The plugin tutorial in the public repository (docs/TUTORIAL.md), or null without one. */
function tutorialUrl(ctx) {
  return ctx.config.sourceUrl ? `${ctx.config.sourceUrl.replace(/\/$/, '')}/blob/main/docs/TUTORIAL.md` : null;
}

/** A button to the public repository: GitHub's mark, the label and the repository's address. */
function githubButton(ctx, label) {
  const url = ctx.config.sourceUrl;
  const repo = url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  return `<a class="btn btn-ghost github-link" href="${esc(url)}" rel="noopener">${githubMark()}<span>${label}</span><span class="muted github-repo">${esc(repo)}</span></a>`;
}

/**
 * Countries (page `countries`): what a country pack holds and what each pack sets, read from the packs themselves
 * (packages/shared/src/country), so the table is what the app does; a country without a pack, and adding one.
 */
const COUNTRY_PARTS = [['holidays', 'calendar'], ['extraTime', 'scale'], ['checks', 'check'], ['records', 'history'], ['vacation', 'calendar'], ['personal', 'key'], ['local', 'globe'], ['payroll', 'layers']];
/** The payroll formats' names (a pack's `payrollExports`). */
const PAYROLL_NAMES = { abacus: 'Abacus', bexio: 'Bexio' };
export function countries(ctx) {
  const { t, lang } = ctx;
  const yes = (on) => (on ? icon('check') : '—');
  const rows = Object.values(COUNTRY_PACKS).map((pack) => {
    const law = pack.laborLaw ?? {};
    const keeping = law.recordKeeping;
    const vacation = law.vacation;
    const ssn = pack.personalData?.socialSecurityNumber;
    return `<tr>
          <th scope="row">${esc(packText(pack.name, lang))}</th>
          <td>${t('countries.table.regionsValue', { n: String(pack.regions.length), label: esc(packText(pack.regionLabel, lang)) })}</td>
          <td>${law.extraTime ? law.extraTime.weeklyMaximums.map((m) => esc(packText(m.label, lang))).join('<br>') : '—'}</td>
          <td>${yes(law.workingTimeChecks)}</td>
          <td>${keeping ? t('countries.table.years', { n: String(keeping.retentionYears) }) : '—'}</td>
          <td>${keeping?.lateAfterDays !== undefined ? t('countries.table.days', { n: String(keeping.lateAfterDays) }) : '—'}</td>
          <td>${keeping?.exemptions.length ? keeping.exemptions.map((e) => esc(packText(e.label, lang))).join('<br>') : '—'}</td>
          <td>${vacation ? esc(packText(vacation.summary, lang)) : '—'}</td>
          <td>${vacation ? t('countries.table.months', { n: String(vacation.probation.maxMonths) }) : '—'}</td>
          <td>${ssn ? esc(packText(ssn.label, lang)) : '—'}</td>
          <td>${(pack.payrollExports ?? []).map((f) => esc(PAYROLL_NAMES[f] ?? f)).join(', ') || '—'}</td>
          <td>${esc(pack.defaults.timeZone)}<br>${esc(pack.defaults.currency)}</td>
        </tr>`;
  });
  rows.push(`<tr class="muted">
          <th scope="row">${t('countries.table.other')}</th>
          <td>${t('countries.table.ownDays')}</td><td>—</td><td>—</td><td>—</td><td>—</td><td>${t('countries.table.everyone')}</td>
          <td>${t('countries.table.ownRules')}</td><td>${t('countries.table.months', { n: '12' })}</td><td>—</td><td>—</td><td>${t('countries.table.chosen')}</td>
        </tr>`);
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${icon('globe')}${t('nav.countries')}</p>
    <h1>${t('countries.title')}</h1>
    <p class="lead">${t('countries.lead')}</p>
  </div>
</section>
<section class="section tight">
  <div class="wrap grid grid-2">
  ${COUNTRY_PARTS.map(([k, ic]) => `<article class="card feature">
      <div class="feature-icon">${icon(ic)}</div>
      <h2 class="h3">${t(`countries.parts.${k}.title`)}</h2>
      <p>${t(`countries.parts.${k}.text`)}</p>
    </article>`).join('\n  ')}
  </div>
</section>
<section class="section tight">
  <div class="wrap">
    <div class="section-head">
      <h2>${t('countries.table.title')}</h2>
      <p class="lead">${t('countries.table.lead')}</p>
    </div>
    <div class="table-scroll">
      <table class="compare">
        <thead><tr>
          <th scope="col">${t('countries.table.country')}</th>
          <th scope="col">${t('countries.table.regions')}</th>
          <th scope="col">${t('countries.table.extraTime')}</th>
          <th scope="col">${t('countries.table.checks')}</th>
          <th scope="col">${t('countries.table.retention')}</th>
          <th scope="col">${t('countries.table.deadline')}</th>
          <th scope="col">${t('countries.table.exemptions')}</th>
          <th scope="col">${t('countries.table.vacation')}</th>
          <th scope="col">${t('countries.table.probation')}</th>
          <th scope="col">${t('countries.table.ssn')}</th>
          <th scope="col">${t('countries.table.payroll')}</th>
          <th scope="col">${t('countries.table.startsWith')}</th>
        </tr></thead>
        <tbody>
        ${rows.join('\n        ')}
        </tbody>
      </table>
    </div>
  </div>
</section>
<section class="section band">
  <div class="wrap split">
    <div>
      <p class="eyebrow">${icon('history')}${t('countries.records.eyebrow')}</p>
      <h2>${t('countries.records.title')}</h2>
      <p class="lead">${t('countries.records.lead')}</p>
    </div>
    <div class="card">${checklist(t.list('countries.records.items'))}</div>
  </div>
</section>
<section class="section tight-bottom">
  <div class="wrap">
    <div class="card invest">
      <div class="feature-icon">${icon('plug')}</div>
      <div>
        <h2>${t('countries.add.title')}</h2>
        <p>${t('countries.add.text')}</p>
        <p class="actions"><a class="btn btn-primary" href="${ctx.contactLink('partner')}">${icon('mail')}${t('countries.add.cta')}</a>${ctx.config.sourceUrl ? githubButton(ctx, t('home.oss.link')) : ''}</p>
      </div>
    </div>
  </div>
  <div class="wrap"><p class="muted small note-block">${t('countries.note')}</p></div>
</section>
${ctaBand(ctx)}`;
  return layout(ctx, { title: t('countries.meta.title'), description: t('countries.meta.description'), body });
}

export function security(ctx) {
  const { t } = ctx;
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('nav.security')}</p>
    <h1>${t('security.title')}</h1>
    <p class="lead">${t('security.lead')}</p>
  </div>
</section>
<section class="section tight">
  <div class="wrap">
    <a class="card feature law-teaser" href="${ctx.link('countries')}">
      <div class="feature-icon">${icon('scale')}</div>
      <div>
        <h2 class="h3">${t('security.countries.title')}</h2>
        <p>${t('security.countries.text')}</p>
        <span class="link-arrow">${t('security.countries.link')}${icon('arrow')}</span>
      </div>
    </a>
  </div>
  <div class="wrap grid grid-2">
  ${SECURITY.filter(([k]) => k !== 'opensource' || ctx.config.sourceUrl).map(
    ([k, ic]) => `<article class="card feature">
      <div class="feature-icon">${k === 'opensource' ? githubMark() : icon(ic)}</div>
      <h2 class="h3">${t(`security.${k}.title`)}</h2>
      <p>${t(`security.${k}.text`)}</p>${k === 'opensource' ? `\n      ${githubButton(ctx, t('home.oss.link'))}` : ''}
    </article>`,
  ).join('\n  ')}
  </div>
  <div class="wrap"><p class="muted small note-block">${t('security.note')}</p></div>
</section>
${ctaBand(ctx)}`;
  return layout(ctx, { title: t('security.meta.title'), description: t('security.meta.description'), body });
}

export function opensource(ctx) {
  const { t, link } = ctx;
  const answers = t.list('opensource.faq.a');
  const faq = t.list('opensource.faq.q').map((q, i) => [q, answers[i]]);
  const code = (lines) => `<pre class="code">${esc(lines.join('\n'))}</pre>`;
  const steps = [
    ['requirements', null],
    ['run', code(quickStart(ctx).split('\n'))],
    ['signin', code(['Admin      admin@acme.com / admin', 'Manager    marta@acme.com / marta', 'Employee   ueli@acme.com  / ueli'])],
    ['docker', code(['cp env.example.local.cfg .env.local', 'npm run local:up      # API, web, Postgres, Mailpit behind Caddy', 'npm run local:seed    # web on http://localhost:3004'])],
    ['server', code(['compose/docker-compose.vps.yml   # one stack per instance', 'infra/vps/remote.sh              # what a deploy runs on the server', '.github/workflows/vps.yml        # deploy, seed, reset from GitHub'])],
    ['plugin', code(PLUGIN_COMMANDS)],
    ['country', code(['packages/shared/src/country/ch.ts   # Switzerland', 'packages/shared/src/country/de.ts   # Germany', 'packages/shared/src/country/<cc>.ts # yours'])],
  ];
  const body = `
<section class="page-head" id="start">
  <div class="wrap">
    <p class="eyebrow">${icon('code')}${t('nav.opensource')}</p>
    <h1>${t('opensource.title')}</h1>
    <p class="lead">${t('opensource.lead')}</p>
    ${ctx.config.sourceUrl ? githubButton(ctx, t('home.oss.link')) : ''}
  </div>
</section>
<section class="section tight">
  <div class="wrap">
    <ol class="plugin-steps">
    ${steps.map(([k, example], i) => `<li class="plugin-step" id="${k}">
        <div class="plugin-step-head"><span class="step-no">${i + 1}</span></div>
        <div><h2 class="h3">${t(`opensource.steps.${k}.title`)}</h2><p>${t(`opensource.steps.${k}.text`)}</p>${k === 'plugin' && tutorialUrl(ctx) ? `<p><a href="${esc(tutorialUrl(ctx))}" rel="noopener">${icon('code')}${t('opensource.steps.plugin.tutorial')}</a></p>` : ''}</div>
        <div>${example ?? ''}</div>
      </li>`).join('\n    ')}
    </ol>
  </div>
</section>
<section class="section band">
  <div class="wrap">
    <div class="section-head">
      <h2>${t('stack.title')}</h2>
      <p class="lead">${t('opensource.stackLead')}</p>
    </div>
    <div class="grid grid-3">
    ${STACK.map(([k, ic]) => `<article class="card feature">
      <div class="feature-icon">${icon(ic)}</div>
      <h3>${t(`stack.${k}.title`)}</h3>
      <p>${t(`stack.${k}.text`)}</p>
    </article>`).join('\n    ')}
    </div>
  </div>
</section>
<section class="section tight">
  <div class="wrap">
    <div class="card invest">
      <div class="feature-icon">${icon('handshake')}</div>
      <div>
        <h2>${t('opensource.contribute.title')}</h2>
        <p>${t('opensource.contribute.text')}</p>
        <p class="actions">${ctx.config.sourceUrl ? githubButton(ctx, t('home.oss.link')) : ''}<a class="btn btn-ghost" href="${link('countries')}">${icon('globe')}${t('nav.countries')}</a></p>
      </div>
    </div>
  </div>
</section>
<section class="section tight-bottom">
  <div class="wrap narrow">
    <h2>${t('opensource.faqTitle')}</h2>
    ${faq.map(([q, a]) => `<h3 class="h3">${q}</h3>\n    <p>${a}</p>`).join('\n    ')}
  </div>
</section>
${ctaBand(ctx)}`;
  return layout(ctx, { title: t('opensource.meta.title'), description: t('opensource.meta.description'), body, faq });
}

/** Paths of the pages the contact form's server sends the visitor back to. */
export function contactResultPath(dicts, lang, kind) {
  return `${pagePath(dicts, lang, 'contact')}${dicts[lang][kind === 'thanks' ? 'slug.contactThanks' : 'slug.contactFailed']}/`;
}

/**
 * A plain HTML form posted to the API, which mails it and redirects back to the thank-you or error
 * page. `website` is a honeypot: hidden from people, filled in by bots. contact.js sends it in the
 * background (showing that it is sending) and adds a time trap (`elapsed`); without JavaScript the
 * form works the same.
 */
function contactForm(ctx) {
  const { t, config, lang, dicts } = ctx;
  const field = (name, label, attrs) => `<label class="field"><span>${t(label)}</span>${attrs}</label>`;
  const topics = CONTACT_TOPICS.map((k) => `<option value="${k}">${t(`contact.topic.${k}`)}</option>`).join('');
  return `<form id="contact-form" class="card contact-card contact-form" method="post" action="${esc(config.contactUrl)}">
        <div class="feature-icon">${icon('mail')}</div>
        <h2 class="h3">${t('contact.form.title')}</h2>
        <p>${t('contact.form.text')}</p>
        ${field('topic', 'contact.form.topic', `<select name="topic">${topics}</select>`)}
        ${field('name', 'contact.form.name', '<input name="name" required maxlength="120" autocomplete="name">')}
        ${field('email', 'contact.form.email', '<input name="email" type="email" required maxlength="200" autocomplete="email">')}
        ${field('organization', 'contact.form.organization', '<input name="organization" maxlength="200" autocomplete="organization">')}
        ${field('message', 'contact.form.message', '<textarea name="message" required minlength="2" maxlength="5000" rows="6"></textarea>')}
        <label class="hp" aria-hidden="true">${t('contact.form.honeypot')}<input name="website" tabindex="-1" autocomplete="off"></label>
        <input type="hidden" name="lang" value="${lang}">
        <input type="hidden" name="elapsed" value="">
        <input type="hidden" name="ok" value="${contactResultPath(dicts, lang, 'thanks')}">
        <input type="hidden" name="fail" value="${contactResultPath(dicts, lang, 'failed')}">
        <button class="btn btn-primary" type="submit" data-sending="${esc(t('contact.form.sending'))}">${t('contact.form.send')}</button>
        <p class="muted small">${t('contact.form.note')}</p>
        <p class="muted small">${t('contact.emailLabel')} ${ctx.email}</p>
        ${config.operator.phone ? `<p class="small">${phoneReveal(ctx)}</p>` : ''}
      </form>`;
}

/** The page after sending: thanks, or what to do when it failed. */
export function contactResult(ctx, kind) {
  const { t, config } = ctx;
  const ok = kind === 'thanks';
  const body = `
<section class="page-head">
  <div class="wrap narrow">
    <p class="eyebrow">${t('nav.contact')}</p>
    <h1>${t(ok ? 'contact.thanks.title' : 'contact.failed.title')}</h1>
    <p class="lead">${ok ? t('contact.thanks.text') : t('contact.failed.text', { email: ctx.config.email })}</p>
    <p class="actions">${ok ? '' : `<a class="btn btn-primary" href="${ctx.link('contact')}">${t('contact.retry')}</a>`}<a class="btn btn-ghost" href="${ctx.link('home')}">${t('contact.back')}</a></p>
  </div>
</section>`;
  return layout(ctx, { title: `${t(ok ? 'contact.thanks.title' : 'contact.failed.title')} – afundum`, description: t('contact.meta.description'), body, noindex: true, reveal: false });
}

export function contact(ctx) {
  const { t, config } = ctx;
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('nav.contact')}</p>
    <h1>${t('contact.title')}</h1>
    <p class="lead">${t('contact.lead')}</p>
  </div>
</section>
<section class="section tight">
  <div class="wrap split top">
    <div class="stack">
      ${config.contactUrl ? contactForm(ctx) : `<div class="card contact-card">
        <div class="feature-icon">${icon('mail')}</div>
        <h2 class="h3">${t('contact.mailTitle')}</h2>
        <p>${t('contact.mailText')}</p>
        <p class="contact-address">${icon('mail')}${ctx.email}</p>
        ${config.operator.phone ? `<p class="small">${phoneReveal(ctx)}</p>` : ''}
      </div>`}
      <div class="card contact-card">
        <div class="feature-icon">${icon('sparkle')}</div>
        <h2 class="h3">${t('contact.demoTitle')}</h2>
        <p>${t('contact.demoText')}</p>
        <a class="btn btn-ghost" href="${ctx.demo}">${ctx.demoLabel}${icon('arrow')}</a>
      </div>
    </div>
    <div>
      <h2 class="h3">${t('contact.includeTitle')}</h2>
      ${checklist(t.list('contact.include'))}
      ${
        config.appUrl
          ? `<div class="card subtle"><h2 class="h3">${t('contact.customerTitle')}</h2><p>${t('contact.customerText')}</p><a class="link-arrow" href="${esc(config.appUrl)}">${t('nav.login')}${icon('arrow')}</a></div>`
          : ''
      }
    </div>
  </div>
</section>`;
  return layout(ctx, { title: t('contact.meta.title'), description: t('contact.meta.description'), body, reveal: true, form: !!config.contactUrl });
}

export function impressum(ctx) {
  const { t, config } = ctx;
  const c = config.operator;
  const missing = `<em class="todo">${t('impressum.missing')}</em>`;
  const v = (x) => (x ? esc(x) : missing);
  const row = (label, value) => `<dt>${label}</dt><dd>${value}</dd>`;
  const body = `
<section class="page-head">
  <div class="wrap narrow">
    <h1>${t('impressum.title')}</h1>
  </div>
</section>
<section class="section tight">
  <div class="wrap narrow prose">
    <dl class="facts-list">
      ${row(t('impressum.company'), v(c.name))}
      ${row(t('impressum.address'), `${v(c.street)}<br>${v(c.city)}<br>${esc(c.country)}`)}
      ${c.responsible ? row(t('impressum.responsible'), esc(c.responsible)) : ''}
      ${row(t('impressum.email'), ctx.email)}
      ${c.phone ? row(t('impressum.phone'), phoneReveal(ctx)) : ''}
      ${c.uid ? row(t('impressum.uid'), esc(c.uid)) : ''}
    </dl>
    <h2>${t('impressum.liabilityTitle')}</h2>
    ${t.list('impressum.liability').map((p) => `<p>${p}</p>`).join('\n    ')}
  </div>
</section>`;
  return layout(ctx, { title: t('impressum.meta.title'), description: t('impressum.meta.description'), body, reveal: true });
}

export const PRIVACY_SECTIONS = ['controller', 'visit', 'contact', 'newsletter', 'app', 'rights', 'changes'];

export function privacy(ctx) {
  const { t, config, locale } = ctx;
  const updated = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 26)));
  const sections = PRIVACY_SECTIONS.map(
    (s) => `<h2 id="${s}">${t(`privacy.${s}.title`)}</h2>
    ${t.list(`privacy.${s}.text`).map((p) => `<p>${p.replace('{{email}}', ctx.email)}</p>`).join('\n    ')}`,
  ).join('\n    ');
  const body = `
<section class="page-head">
  <div class="wrap narrow">
    <h1>${t('privacy.title')}</h1>
    <p class="muted">${t('privacy.updated', { date: updated })}</p>
  </div>
</section>
<section class="section tight">
  <div class="wrap narrow prose">
    <p class="lead">${t('privacy.lead')}</p>
    ${sections}
  </div>
</section>`;
  return layout(ctx, { title: t('privacy.meta.title'), description: t('privacy.meta.description'), body });
}

export function about(ctx) {
  const { t, config } = ctx;
  const name = config.operator.name;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase())
    .slice(0, 2)
    .join('');
  const portrait = config.about?.photo
    ? `<img class="portrait" src="${esc(config.about.photo)}" alt="${esc(name)}" width="160" height="160">`
    : `<div class="portrait initials" aria-hidden="true">${esc(initials)}</div>`;
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('nav.about')}</p>
    <h1>${t('about.title')}</h1>
    <p class="lead">${t('about.lead')}</p>
  </div>
</section>
<section class="section tight">
  <div class="wrap about-grid">
    <div class="card profile">
      ${portrait}
      <h2 class="h3">${esc(name)}</h2>
      <p class="muted">${t('about.role')}</p>
      <p class="muted small">${t('about.degree')}</p>
      <div class="profile-links">
        <a href="${ctx.contactLink()}">${icon('mail')}${t('cta.contact')}</a>
        ${phoneReveal(ctx)}
        ${config.about?.linkedin ? `<a href="${esc(config.about.linkedin)}" rel="me noopener">${icon('linkedin')}${t('about.linkedin')}</a>` : ''}
      </div>
    </div>
    <div class="prose">
      ${t.list('about.bio', { name }).map((p) => `<p>${p}</p>`).join('\n      ')}
      <h2>${t('about.status.title')}</h2>
      ${checklist(t.list('about.status.items'))}
    </div>
  </div>
</section>
<section class="section tight">
  <div class="wrap">
    <div class="card invest">
      <div class="feature-icon">${icon('handshake')}</div>
      <div>
        <h2>${t('about.invest.title')}</h2>
        <p>${t('about.invest.text')}</p>
        <a class="btn btn-primary" href="${ctx.contactLink('partner')}">${icon('mail')}${t('about.invest.cta')}</a>
      </div>
    </div>
  </div>
</section>`;
  return layout(ctx, { title: t('about.meta.title'), description: t('about.meta.description'), body, reveal: true });
}

/**
 * Support: how-to articles, one section each (an anchor per article, `#<id>`), listed at the top. Each article has
 * an introduction, numbered steps and notes (`support.<id>.*`); its texts must stay true to the app.
 */
export const SUPPORT_ARTICLES = [
  ['staticData', 'sliders', ['support-staticdata-1', 'support-staticdata-2']],
  ['flowDesigner', 'layers', ['support-flowdesigner-1', 'support-flowdesigner-2']],
  ['notes', 'tag', ['support-notes-1']],
  ['operator', 'key', ['support-operator-1', 'support-operator-2', 'support-operator-3']],
];

export function support(ctx) {
  const { t } = ctx;
  const toc = SUPPORT_ARTICLES.map(([id, ic]) => `<a class="card feature" href="#${id}">
        <div class="feature-icon">${icon(ic)}</div>
        <h3>${t(`support.${id}.title`)}</h3>
        <p>${t(`support.${id}.summary`)}</p>
      </a>`).join('\n    ');
  // The article's screenshots (feature-<shot>-<lang>.jpg, videos/screens.mjs), after its introduction; none = no block.
  const pictures = (ids) => {
    const shown = ids.map((s) => shot(ctx, s, t(`support.shot.${s}`))).filter(Boolean);
    // One per row: the articles' column is narrow, two side by side would be too small to read.
    return shown.length ? `<div class="shots">${shown.join('')}</div>` : '';
  };
  const articles = SUPPORT_ARTICLES.map(([id, ic, shots]) => `<article class="support-article" id="${id}">
    <p class="eyebrow">${icon(ic)}${t('support.eyebrow')}</p>
    <h2>${t(`support.${id}.title`)}</h2>
    <p class="lead">${t(`support.${id}.intro`)}</p>
    ${pictures(shots)}
    <h3>${t('support.steps')}</h3>
    <ol class="support-steps">${t.list(`support.${id}.steps`).map((x) => `<li>${x}</li>`).join('')}</ol>
    <h3>${t('support.notes')}</h3>
    ${checklist(t.list(`support.${id}.notes`))}
  </article>`).join('\n  ');

  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('support.eyebrow')}</p>
    <h1>${t('support.title')}</h1>
    <p class="lead">${t('support.lead')}</p>
  </div>
</section>

<section class="section tight">
  <div class="wrap">
    <div class="grid grid-3">
    ${toc}
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap support">
  ${articles}
    <div class="card pricing-teaser">
      <div>
        <h2>${t('support.contact.title')}</h2>
        <p class="lead">${t('support.contact.text')}</p>
      </div>
      <div class="actions"><a class="btn btn-primary" href="${ctx.contactLink('general')}">${icon('mail')}${t('cta.contact')}</a></div>
    </div>
  </div>
</section>`;

  return layout(ctx, { title: t('support.meta.title'), description: t('support.meta.description'), body });
}

export function news(ctx) {
  const { t, lang, locale } = ctx;
  // The posts come from the API when the page opens (assets/news.js): written in the app as public
  // product news, so a new one is here without a deploy. `?post=<id>` shows one post.
  const list = ctx.newsApiUrl
    ? `<section class="section tight">
  <div class="wrap narrow">
    <div id="news-posts" class="news-posts" data-api="${esc(ctx.newsApiUrl)}" data-lang="${lang}" data-locale="${locale}"
      data-back="${t('news.post.back')}" data-empty="${t('news.posts.empty')}" data-failed="${t('news.posts.failed')}"
      data-only-german="${t('news.post.onlyGerman')}" data-read="${t('news.posts.read')}" aria-live="polite"></div>
    <noscript><p class="muted">${t('news.posts.noscript')}</p></noscript>
  </div>
</section>`
    : '';
  const forms = ctx.newsletterUrl('subscribe')
    ? `<div class="grid grid-2">
      <div class="card">
        <h2>${t('news.subscribe.title')}</h2>
        <p class="muted">${t('news.subscribe.text')}</p>
        ${newsletterForm(ctx, 'subscribe')}
      </div>
      <div class="card">
        <h2>${t('news.unsubscribe.title')}</h2>
        <p class="muted">${t('news.unsubscribe.text')}</p>
        ${newsletterForm(ctx, 'unsubscribe')}
      </div>
    </div>`
    : `<div class="card"><p>${t('news.noForm', { email: ctx.config.email })}</p></div>`;
  const body = `
<section class="page-head">
  <div class="wrap narrow">
    <p class="eyebrow">${icon('mail')}${t('nav.news')}</p>
    <h1>${t('news.title')}</h1>
    <p class="lead">${t('news.lead')}</p>
  </div>
</section>
${list}
<section class="section tight" id="subscribe">
  <div class="wrap">
    ${forms}
    <p class="muted news-privacy">${t('news.privacy')} <a href="${ctx.link('privacy')}#newsletter">${t('nav.privacy')}</a></p>
  </div>
</section>`;
  return layout(ctx, { title: t('news.meta.title'), description: t('news.meta.description'), body, news: !!ctx.newsApiUrl });
}

/** Where the news forms send the visitor back to: check your inbox, unsubscribe link sent, or an error. */
export function newsResult(ctx, kind) {
  const { t } = ctx;
  const body = `
<section class="page-head">
  <div class="wrap narrow">
    <p class="eyebrow">${t('nav.news')}</p>
    <h1>${t(`news.${kind}.title`)}</h1>
    <p class="lead">${t(`news.${kind}.text`, { email: ctx.config.email })}</p>
    <p class="actions">${kind === 'failed' ? `<a class="btn btn-primary" href="${ctx.link('news')}">${t('contact.retry')}</a>` : ''}<a class="btn btn-ghost" href="${ctx.link('home')}">${t('contact.back')}</a></p>
  </div>
</section>`;
  return layout(ctx, { title: `${t(`news.${kind}.title`)} – afundum`, description: t('news.meta.description'), body, noindex: true });
}

export const RENDER = { home, features, countries, opensource, security, support, about, contact, news, impressum, privacy };
