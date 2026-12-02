import { BROCHURE_AUDIENCES, BROCHURE_FILES } from '../brochures/files.mjs';
import { CANTONS, HOLIDAY_NAMES, cantonHolidays } from '../../../packages/shared/src/worktime.ts';
import { githubMark, icon } from './icons.mjs';
import { MODULE_PAGES, esc, layout, newsletterForm, pagePath } from './layout.mjs';

/** The canton each language's holiday example shows. */
const EXAMPLE_CANTON = { de: 'ZH', fr: 'VD', it: 'TI', en: 'BE' };

const PILLARS = [
  ['attendance', 'clock'],
  ['project', 'briefcase'],
  ['absences', 'calendar'],
  ['balances', 'scale'],
  ['expenses', 'receipt'],
  ['approvals', 'inbox'],
];
const ROLES = [
  ['employee', 'user'],
  ['manager', 'users'],
  ['hr', 'shield'],
  ['admin', 'sliders'],
];
const MORE = [
  ['requests', 'chat'],
  ['directory', 'pin'],
  ['documents', 'doc'],
  ['notes', 'tag'],
  ['assistant', 'sparkle'],
  ['notifications', 'bell'],
  ['orgs', 'building'],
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
  ['hosting', 'cross'],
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
export const CONTACT_TOPICS = ['general', 'demo', 'pilot', 'pricing', 'invest'];

const checklist = (items) => `<ul class="checklist">${items.map((i) => `<li>${icon('check')}<span>${i}</span></li>`).join('')}</ul>`;

function ctaBand(ctx) {
  const { t } = ctx;
  return `<section class="section">
  <div class="wrap">
    <div class="cta-band">
      <div>
        <h2>${t('cta.title')}</h2>
        <p>${t('cta.text')}</p>
      </div>
      <div class="actions">
        <a class="btn btn-light" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
        <a class="btn btn-outline-light" href="${ctx.contactLink()}">${icon('mail')}${t('cta.contact')}</a>
      </div>
    </div>
  </div>
</section>`;
}

/** A stylised screen of the app (not a screenshot), localized. */
function mockup(ctx) {
  const { t, locale, number } = ctx;
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  // 2026-11-09 is a Monday.
  const days = [0, 1, 2, 3, 4].map((i) => weekday.format(new Date(Date.UTC(2026, 10, 9 + i, 12))));
  const heights = [82, 95, 0, 88, 40];
  const bars = days
    .map((d, i) => `<div class="day${i === 2 ? ' off' : ''}${i === 4 ? ' now' : ''}"><span style="height:${heights[i] || 8}%"></span><small>${esc(d)}</small></div>`)
    .join('');
  return `<div class="mock" aria-hidden="true">
  <div class="mock-bar"><i></i><i></i><i></i><span>apensum</span></div>
  <div class="mock-body">
    <div class="mock-card">
      <div class="mock-row"><strong>${t('mock.today')}</strong><span class="chip chip-ok"><b></b>${t('mock.checkedIn', { time: '07:58' })}</span></div>
      <div class="mock-week">${bars}</div>
      <div class="mock-row small"><span>${t('mock.week')}</span><span><strong>27:40</strong> / 32:00 h</span></div>
    </div>
    <div class="mock-tiles">
      <div class="mock-tile"><small>${t('mock.pensum')}</small><strong>${number(80)}&nbsp;%</strong></div>
      <div class="mock-tile"><small>${t('mock.vacation')}</small><strong>${number(14.5)}</strong><em>${t('mock.days')}</em></div>
      <div class="mock-tile"><small>${t('mock.overtime')}</small><strong>+6:45</strong><em>h</em></div>
    </div>
    <div class="mock-toast">${icon('check')}<span>${t('mock.approved')}</span></div>
  </div>
</div>`;
}

/**
 * The modules under the hero (`home.mods.<id>`): each links to its page and, on hover or focus, shows its screen
 * in the hero (static/assets/hero.js). Screens are media/<shot>-<lang>.jpg (else German), a phone beside some.
 */
const HOME_MODULES = [
  { id: 'time', icon: 'clock', page: 'features', shot: 'feature-time-1', phone: 'feature-mobile-1' },
  { id: 'expenses', icon: 'receipt', page: 'expenses', shot: 'feature-expenses-1', phone: 'feature-mobile-2' },
  { id: 'hr', icon: 'users', page: 'hr', shot: 'feature-hr-1' },
  { id: 'cases', icon: 'lock', page: 'cases', shot: 'story-case' },
  { id: 'clubs', icon: 'calendar', page: 'clubs', shot: 'feature-club-1' },
  { id: 'platform', icon: 'layers', page: 'platform', shot: 'feature-support-flowdesigner-1' },
];

/** A recorded picture in the page's language, else German: its url and size, or null. */
function mediaShot(ctx, base) {
  const name = [`${base}-${ctx.lang}.jpg`, `${base}-de.jpg`].find((n) => ctx.assets.media?.[n]);
  if (!name) return null;
  const size = ctx.assets.mediaSize?.[name];
  return { url: ctx.assets.media[name], dims: size ? ` width="${size.width}" height="${size.height}"` : '' };
}

/** The hero's picture: the modules' real screens in a browser window (one shown), a phone beside; the mock-up without them. */
function heroShowcase(ctx) {
  const shown = HOME_MODULES.map((m) => ({ ...m, screen: mediaShot(ctx, m.shot), mobile: m.phone ? mediaShot(ctx, m.phone) : null })).filter((m) => m.screen);
  if (!shown.length || shown[0].id !== 'time') return mockup(ctx);
  const img = (m, pic, first) =>
    `<img data-id="${m.id}"${first ? ' class="on" fetchpriority="high"' : ' loading="lazy"'} src="${pic.url}" alt=""${pic.dims} decoding="async">`;
  return `<div class="showcase has-phone" data-showcase aria-hidden="true">
      <div class="sc-window"><div class="sc-screens">${shown.map((m, i) => img(m, m.screen, i === 0)).join('')}</div></div>
      <div class="sc-phone">${shown.filter((m) => m.mobile).map((m, i) => img(m, m.mobile, i === 0)).join('')}</div>
    </div>`;
}

/** The six tiles under the hero: what Apensum has, each to its page. */
function moduleTiles(ctx) {
  const { t, link } = ctx;
  const tiles = HOME_MODULES.map((m) => `<a class="mod-tile" href="${link(m.page)}" data-shot="${m.id}">
        <span class="feature-icon">${icon(m.icon)}</span>
        <span class="mod-text"><strong>${t(`home.mods.${m.id}.title`)}</strong><span>${t(`home.mods.${m.id}.text`)}</span></span>
        ${icon('arrow', 'icon mod-arrow')}
      </a>`);
  return `<section class="mods" aria-label="${t('home.mods.label')}">
  <div class="wrap mods-grid">
      ${tiles.join('\n      ')}
  </div>
</section>`;
}

function holidayCard(ctx) {
  const { t, lang, locale } = ctx;
  const now = new Date();
  const year = now.getUTCMonth() >= 9 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
  const canton = EXAMPLE_CANTON[lang];
  const list = cantonHolidays(year, canton);
  const shown = list.slice(0, 7);
  const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'UTC' });
  const rows = shown
    .map((h) => `<li><span>${esc(HOLIDAY_NAMES[h.key]?.[lang] ?? h.key)}</span><time datetime="${h.date}">${esc(fmt.format(new Date(`${h.date}T12:00:00Z`)))}</time></li>`)
    .join('');
  const chips = ['ZH', 'BE', 'VD', 'GE', 'TI', 'VS', 'GR']
    .map((c) => `<span class="canton${c === canton ? ' on' : ''}">${c}</span>`)
    .join('');
  return `<div class="card holiday-card">
  <div class="holiday-head">
    <strong>${t('swiss.cardTitle', { year: String(year) })}</strong>
    <span class="muted">${t('swiss.cardCanton', { canton })}</span>
  </div>
  <div class="cantons" aria-hidden="true">${chips}<span class="canton more">+${CANTONS.length - 7}</span></div>
  <ul class="holidays">${rows}</ul>
  ${list.length > shown.length ? `<p class="muted small">${t('swiss.more', { n: String(list.length - shown.length) })}</p>` : ''}
  <p class="muted small">${t('swiss.cardNote')}</p>
</div>`;
}

/**
 * One row per role with its demo video (apps/site/media/demo-<role>.mp4, recorded by
 * videos/record.mjs), alternating sides. Null when the videos are not there: the cards are shown.
 */
function roleVideos(ctx) {
  const { t, lang, assets } = ctx;
  const video = (key) => assets.media?.[`demo-${key}.mp4`];
  if (!ROLES.every(([key]) => video(key))) return null;
  const rows = ROLES.map(([key, ic], i) => {
    const poster = assets.media[`demo-${key}.jpg`];
    const title = t(`roles.${key}.title`);
    return `<div class="role-row${i % 2 ? ' flip' : ''}">
      <div class="role-text">
        <div class="feature-icon">${icon(ic)}</div>
        <h3>${title}</h3>
        <p>${t(`roles.${key}.text`)}</p>
        ${lang === 'de' ? '' : `<p class="muted small">${icon('globe')}${t('roles.videoNote')}</p>`}
      </div>
      <figure class="role-video">
        <div class="frame"><div class="window"><video controls preload="none" playsinline${poster ? ` poster="${poster}"` : ''} aria-label="${t('roles.videoLabel', { role: title })}" width="1440" height="900">
          <source src="${video(key)}" type="video/mp4">
        </video></div></div>
      </figure>
    </div>`;
  });
  return `<div class="role-rows">\n    ${rows.join('\n    ')}\n    </div>`;
}

export function home(ctx) {
  const { t, link } = ctx;
  const card = (prefix, [key, ic]) => `<article class="card feature">
      <div class="feature-icon">${icon(ic)}</div>
      <h3>${t(`${prefix}.${key}.title`)}</h3>
      <p>${t(`${prefix}.${key}.text`)}</p>
    </article>`;
  const body = `
<section class="hero">
  <div class="wrap hero-grid">
    <div class="hero-text">
      <p class="eyebrow">${t('hero.eyebrow')}</p>
      <h1>${t('hero.title')}</h1>
      <p class="lead">${t('hero.lead')}</p>
      <div class="actions">
        <a class="btn btn-primary" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
        <a class="btn btn-accent" href="${link('story')}" title="${t('showcases.story.hint')}">${icon('sparkle')}${t('nav.showcase')}</a>
        <a class="btn btn-ghost" href="${link('features')}">${t('hero.secondary')}</a>
      </div>
      <p class="hero-showcase"><b>${t('nav.showcase')}:</b> ${t('showcases.story.hint')}</p>
      <p class="note">${icon('globe')}${t('hero.note')}</p>
    </div>
    ${heroShowcase(ctx)}
  </div>
</section>

${moduleTiles(ctx)}

<section class="section" id="pillars">
  <div class="wrap">
    <div class="section-head">
      <h2>${t('pillars.title')}</h2>
      <p class="lead">${t('pillars.lead')}</p>
    </div>
    <div class="grid grid-3">
    ${PILLARS.map((p) => card('pillars', p)).join('\n    ')}
    </div>
  </div>
</section>

<section class="section band">
  <div class="wrap split">
    <div>
      <p class="eyebrow">${icon('cross')}${t('swiss.eyebrow')}</p>
      <h2>${t('swiss.title')}</h2>
      <p class="lead">${t('swiss.lead')}</p>
      ${checklist(t.list('swiss.items'))}
    </div>
    ${holidayCard(ctx)}
  </div>
</section>

<section class="facts facts-small" aria-label="${t('facts.label')}">
  <div class="wrap facts-grid">
    <div><strong>26</strong><span>${t('facts.cantons')}</span></div>
    <div><strong>4</strong><span>${t('facts.languages')}</span></div>
    <div><strong>AES-256</strong><span>${t('facts.encryption')}</span></div>
    <div><strong>1</strong><span>${t('facts.approvals')}</span></div>
  </div>
</section>

<section class="section" id="roles">
  <div class="wrap">
    <div class="section-head">
      <h2>${t('roles.title')}</h2>
      <p class="lead">${t('roles.lead')}</p>
    </div>
    ${roleVideos(ctx) ?? `<div class="grid grid-4">\n    ${ROLES.map((r) => card('roles', r)).join('\n    ')}\n    </div>`}
  </div>
</section>

<section class="section band">
  <div class="wrap">
    <div class="section-head">
      <h2>${t('more.title')}</h2>
    </div>
    <div class="grid grid-3 compact">
    ${MORE.map(([key, ic]) => `<div class="mini">${icon(ic)}<div><h3>${t(`more.${key}.title`)}</h3><p>${t(`more.${key}.text`)}</p></div></div>`).join('\n    ')}
    </div>
  </div>
</section>

<section class="section tight-bottom">
  <div class="wrap">
    <div class="card pricing-teaser">
      <div>
        <p class="eyebrow">${icon('tag')}${t('nav.pricing')}</p>
        <h2>${t('home.pricing.title')}</h2>
        <p class="lead">${t('home.pricing.text')}</p>
        <a class="link-arrow" href="${link('pricing')}">${t('home.pricing.link')}${icon('arrow')}</a>
      </div>
      <div class="price-badge"><strong>CHF&nbsp;0</strong><span>${t('pricing.app.period')}</span></div>
    </div>
  </div>
</section>
<section class="section tight-bottom">
  <div class="wrap">
    <div class="card pricing-teaser">
      <div>
        <p class="eyebrow">${icon('layers')}${t('nav.platform')}</p>
        <h2>${t('home.platform.title')}</h2>
        <p class="lead">${t('home.platform.text')}</p>
      </div>
      <div class="actions"><a class="btn btn-ghost" href="${ctx.link('platform')}">${icon('arrow')}${t('home.platform.link')}</a></div>
    </div>
  </div>
</section>
${
  ctx.config.sourceUrl
    ? `
<section class="section tight-bottom">
  <div class="wrap">
    <div class="card">
      <p class="eyebrow">${icon('code')}${t('home.oss.eyebrow')}</p>
      <h2>${t('home.oss.title')}</h2>
      <p class="lead">${t('home.oss.text')}</p>
      <p><a class="link-arrow" href="${ctx.link('opensource')}">${t('opensource.title')}${icon('arrow')}</a></p>
      ${githubButton(ctx, t('home.oss.link'))}
    </div>
  </div>
</section>`
    : ''
}

<section class="section">
  <div class="wrap split">
    <div>
      <p class="eyebrow">${icon('shield')}${t('nav.security')}</p>
      <h2>${t('secTeaser.title')}</h2>
      <p class="lead">${t('secTeaser.lead')}</p>
      <a class="link-arrow" href="${link('security')}">${t('secTeaser.link')}${icon('arrow')}</a>
    </div>
    <div class="card">${checklist(t.list('secTeaser.items'))}</div>
  </div>
</section>
${ctaBand(ctx)}`;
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
          <figcaption>${t(`features.${group}.video`)}${lang === 'de' ? '' : ` · ${t('roles.videoNote')}`}</figcaption>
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

/** A button to the public repository: GitHub's mark, the label and the repository's address. */
function githubButton(ctx, label) {
  const url = ctx.config.sourceUrl;
  const repo = url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  return `<a class="btn btn-ghost github-link" href="${esc(url)}" rel="noopener">${githubMark()}<span>${label}</span><span class="muted github-repo">${esc(repo)}</span></a>`;
}

/** What Apensum does for the Working Hours Act (page `law`): each card a claim the app keeps. */
const LAW = [
  ['recording', 'clock'],
  ['mobile', 'phone'],
  ['retention', 'history'],
  ['entry', 'check'],
  ['checks', 'scale'],
  ['overtime', 'sliders'],
  ['night', 'calendar'],
  ['timesheets', 'check'],
  ['simplified', 'doc'],
];

export function law(ctx) {
  const { t } = ctx;
  const source = ctx.config.lawSourceUrl;
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow"><a href="${ctx.link('security')}">${t('nav.security')}</a> › ${t('nav.law')}</p>
    <h1>${t('law.title')}</h1>
    <p class="lead">${t('law.lead')}</p>
  </div>
</section>
<section class="section tight">
  <div class="wrap">
    <h2>${t('law.rules.title')}</h2>
    <div class="card">${checklist(t.list('law.rules.items'))}</div>
    <p class="muted small">${t('law.rules.source')}${source ? ` <a href="${esc(source)}" rel="noopener">${t('law.rules.sourceLink')}</a>` : ''}</p>
  </div>
</section>
<section class="section tight">
  <div class="wrap">
    <h2>${t('law.app.title')}</h2>
  </div>
  <div class="wrap grid grid-2">
  ${LAW.map(
    ([k, ic]) => `<article class="card feature">
      <div class="feature-icon">${icon(ic)}</div>
      <h3 class="h3">${t(`law.${k}.title`)}</h3>
      <p>${t(`law.${k}.text`)}</p>
    </article>`,
  ).join('\n  ')}
  </div>
  <div class="wrap"><p class="muted small note-block">${t('law.note')}</p></div>
</section>
${ctaBand(ctx)}`;
  return layout(ctx, { title: t('law.meta.title'), description: t('law.meta.description'), body });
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
    <a class="card feature law-teaser" href="${ctx.link('law')}">
      <div class="feature-icon">${icon('scale')}</div>
      <div>
        <h2 class="h3">${t('security.law.title')}</h2>
        <p>${t('security.law.text')}</p>
        <span class="link-arrow">${t('security.law.link')}${icon('arrow')}</span>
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

/**
 * Open-source time recording for Switzerland (page `opensource`): what of Apensum is open (the core, AGPL-3.0) and
 * what is not (the module pages' modules, named from them), running it oneself or hosted in Switzerland, and questions
 * people search for (also as FAQPage structured data). Claims must match the repository and the app.
 */
/**
 * Apensum as a framework: what the core already solves for a business application of one's own, how modules plug in,
 * and the licence choice (AGPL or an enterprise licence). Linked from Home, "Build a module" and the footer.
 */
const PLATFORM_CARDS = [['base', 'layers'], ['flows', 'sync'], ['modules', 'plug'], ['sso', 'key'], ['integrate', 'globe'], ['run', 'sliders']];
export function platform(ctx) {
  const { t, link } = ctx;
  const cards = PLATFORM_CARDS.map(([k, ic]) => `<article class="card feature">
      <div class="feature-icon">${icon(ic)}</div>
      <h2 class="h3">${t(`platform.cards.${k}.title`)}</h2>
      <p>${t(`platform.cards.${k}.text`)}</p>
    </article>`).join('\n    ');
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${icon('layers')}${t('nav.platform')}</p>
    <h1>${t('platform.title')}</h1>
    <p class="lead">${t('platform.lead')}</p>
    <p class="actions"><a class="btn btn-ghost" href="${link('plugins')}">${icon('plug')}${t('platform.docs')}</a>${ctx.config.sourceUrl ? githubButton(ctx, t('home.oss.link')) : ''}</p>
  </div>
</section>
<section class="section tight">
  <div class="wrap grid grid-3">
    ${cards}
  </div>
</section>
<section class="section tight-bottom">
  <div class="wrap">
    <div class="card invest">
      <div class="feature-icon">${icon('handshake')}</div>
      <div>
        <h2>${t('platform.license.title')}</h2>
        <p>${t('platform.license.text')}</p>
        <p class="actions"><a class="btn btn-primary" href="${ctx.contactLink('pricing')}">${icon('mail')}${t('platform.license.cta')}</a><a class="btn btn-ghost" href="${link('opensource')}">${icon('code')}${t('nav.opensource')}</a></p>
      </div>
    </div>
  </div>
</section>
${ctaBand(ctx)}`;
  return layout(ctx, { title: t('platform.meta.title'), description: t('platform.meta.description'), body });
}

export function opensource(ctx) {
  const { t } = ctx;
  // The module names as written (t() escapes them; t.list escapes the filled-in text once more).
  const unescape = (x) => x.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const modules = MODULE_PAGES.filter((p) => p !== 'plugins').map((p) => unescape(t(`nav.${p}`))).join(', ');
  const answers = t.list('opensource.faq.a', { modules });
  const faq = t.list('opensource.faq.q').map((q, i) => [q, answers[i]]);
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${icon('code')}${t('nav.opensource')}</p>
    <h1>${t('opensource.title')}</h1>
    <p class="lead">${t('opensource.lead')}</p>
    ${ctx.config.sourceUrl ? githubButton(ctx, t('home.oss.link')) : ''}
  </div>
</section>
<section class="section tight">
  <div class="wrap grid grid-2">
    <article class="card feature">
      <div class="feature-icon">${icon('code')}</div>
      <h2 class="h3">${t('opensource.open.title')}</h2>
      ${checklist(t.list('opensource.open.items'))}
    </article>
    <article class="card feature">
      <div class="feature-icon">${icon('lock')}</div>
      <h2 class="h3">${t('opensource.closed.title')}</h2>
      <p>${t('opensource.closed.text', { modules })}</p>
    </article>
    <article class="card feature">
      <div class="feature-icon">${icon('layers')}</div>
      <h2 class="h3">${t('opensource.self.title')}</h2>
      <p>${t('opensource.self.text')}</p>
    </article>
    <article class="card feature">
      <div class="feature-icon">${icon('shield')}</div>
      <h2 class="h3">${t('opensource.hosted.title')}</h2>
      <p>${t('opensource.hosted.text')}</p>
      <a class="link-arrow" href="${ctx.link('security')}">${t('opensource.hosted.link')}${icon('arrow')}</a>
    </article>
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
  return layout(ctx, { title: `${t(ok ? 'contact.thanks.title' : 'contact.failed.title')} – Apensum`, description: t('contact.meta.description'), body, noindex: true, reveal: false });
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
        <a class="btn btn-ghost" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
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

export const PRIVACY_SECTIONS = ['controller', 'visit', 'contact', 'newsletter', 'chat', 'app', 'rights', 'changes'];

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

export function pricing(ctx) {
  const { t } = ctx;
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('nav.pricing')}</p>
    <h1>${t('pricing.title')}</h1>
    <p class="lead">${t('pricing.lead')}</p>
  </div>
</section>
<section class="section tight">
  <div class="wrap grid grid-3 plans">
    <article class="card plan plan-main">
      <h2 class="h3">${t('pricing.app.name')}</h2>
      <p class="muted">${t('pricing.app.text')}</p>
      <p class="price"><strong>CHF&nbsp;0</strong><span>${t('pricing.app.period')}</span></p>
      <ul class="price-tiers">${t.list('pricing.app.tiers').map((x) => `<li>${x}</li>`).join('')}</ul>
      ${checklist(t.list('pricing.app.items'))}
      <a class="btn btn-primary" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
    </article>
    <article class="card plan">
      <h2 class="h3">${t('pricing.self.name')}</h2>
      <p class="muted">${t('pricing.self.text')}</p>
      <p class="price"><strong>CHF&nbsp;0</strong><span>${t('pricing.self.period')}</span></p>
      ${checklist(t.list('pricing.self.items'))}
      <a class="btn btn-ghost" href="${ctx.link('opensource')}">${icon('code')}${t('pricing.self.cta')}</a>
    </article>
    <article class="card plan">
      <h2 class="h3">${t('pricing.custom.name')}</h2>
      <p class="muted">${t('pricing.custom.text')}</p>
      <p class="price"><button type="button" class="rate-button" popovertarget="rate">${icon('tag')}${t('pricing.custom.show')}</button></p>
      <div id="rate" popover class="rate-popover" role="dialog" aria-labelledby="rate-title">
        <h3 id="rate-title">${t('pricing.custom.rateTitle')}</h3>
        <p class="price"><span>${t('pricing.custom.rateFrom')}</span><strong>CHF&nbsp;120.–</strong><span>${t('pricing.custom.period')}</span></p>
        <p>${t('pricing.custom.rateText')}</p>
        <div class="actions">
          <a class="btn btn-primary" href="${ctx.contactLink('pricing')}">${icon('mail')}${t('pricing.custom.cta')}</a>
          <button type="button" class="btn btn-ghost" popovertarget="rate" popovertargetaction="hide">${t('pricing.custom.close')}</button>
        </div>
      </div>
      ${checklist(t.list('pricing.custom.items'))}
      <a class="btn btn-ghost" href="${ctx.contactLink('pricing')}">${icon('mail')}${t('pricing.custom.cta')}</a>
    </article>
  </div>
  <div class="wrap"><p class="muted small note-block">${t('pricing.note')}</p></div>
</section>
${brochures(ctx)}
${ctaBand(ctx)}`;
  return layout(ctx, { title: t('pricing.meta.title'), description: t('pricing.meta.description'), body });
}

/**
 * The brochures to download, in the page's language (static/downloads, the online version of the printed one: without
 * the investment box and the phone number; made from apps/site/brochures by `npm run site:brochures`). Shown on
 * Pricing; all three with a preview of their first page (the .jpg beside each PDF) on the Brochures page.
 */
const brochureFile = (ctx, audience) => (BROCHURE_FILES[ctx.lang] ?? BROCHURE_FILES.de)[audience];
function brochures(ctx) {
  const { t } = ctx;
  return `<section class="section tight">
  <div class="wrap">
    <div class="card invest brochure">
      <div class="feature-icon">${icon('doc')}</div>
      <div>
        <h2>${t('brochure.title')}</h2>
        <p>${t('brochure.text')}</p>
        <div class="brochure-links">
          ${BROCHURE_AUDIENCES.map((k) => `<a class="btn btn-ghost btn-sm" href="/downloads/${brochureFile(ctx, k)}" download>${icon('arrow')}${t(`brochure.${k}`)}</a>`).join('\n          ')}
        </div>
        <p class="muted small">${t('brochure.format')}</p>
      </div>
    </div>
  </div>
</section>`;
}

/** The three brochures: who each is for, what it says, a preview of its first page, the PDF. Footer and Support link here. */
const BROCHURE_ORDER = ['customers', 'trustees', 'partners'];
export function brochuresPage(ctx) {
  const { t } = ctx;
  const cards = BROCHURE_ORDER.map((k) => {
    const pdf = `/downloads/${brochureFile(ctx, k)}`;
    const name = t(`brochure.${k}`);
    return `<article class="card brochure-card">
      <a class="brochure-preview" href="${pdf}" download><img src="${pdf.replace(/\.pdf$/, '.jpg')}" alt="${esc(t('brochures.preview', { name }))}" width="476" height="674" loading="lazy"></a>
      <h2 class="h3">${name}</h2>
      <p class="muted">${t(`brochures.${k}.text`)}</p>
      <a class="btn btn-primary btn-sm" href="${pdf}" download>${icon('doc')}${t('brochures.download')}</a>
      <p class="muted small">${t('brochure.format')}</p>
    </article>`;
  }).join('\n    ');
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('nav.brochures')}</p>
    <h1>${t('brochures.title')}</h1>
    <p class="lead">${t('brochures.lead')}</p>
  </div>
</section>
<section class="section tight">
  <div class="wrap grid grid-3 brochure-grid">
    ${cards}
  </div>
</section>
${ctaBand(ctx)}`;
  return layout(ctx, { title: t('brochures.meta.title'), description: t('brochures.meta.description'), body });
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
        <a class="btn btn-primary" href="${ctx.contactLink('invest')}">${icon('mail')}${t('about.invest.cta')}</a>
      </div>
    </div>
  </div>
</section>`;
  return layout(ctx, { title: t('about.meta.title'), description: t('about.meta.description'), body, reveal: true });
}

export function cases(ctx) {
  const { t, assets, lang } = ctx;
  // The licensed module: price on request; free to try on the demo (made-up data, Acme's passphrase).
  const steps = [['s1', 'doc'], ['s2', 'chat'], ['s3', 'sparkle'], ['s4', 'check'], ['s5', 'receipt']];
  const cards = [
    ['e2e', 'lock'],
    ['evidence', 'sparkle'],
    ['interviews', 'chat'],
    ['templates', 'layers'],
    ['sharing', 'key'],
    ['billing', 'receipt'],
  ];

  const video = assets.media?.['demo-cases.mp4'];
  const poster = assets.media?.['demo-cases.jpg'];
  const videoBlock = video
    ? `<figure class="shot feature-video">
        <div class="frame"><div class="window"><video controls preload="none" playsinline${poster ? ` poster="${poster}"` : ''} width="1440" height="900" aria-label="${t('cases.videoTitle')}">
          <source src="${video}" type="video/mp4">
        </video></div></div>
        <figcaption>${t('cases.videoTitle')}${lang === 'de' ? '' : ` · ${t('roles.videoNote')}`}</figcaption>
      </figure>`
    : '';

  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('cases.hero.eyebrow')} · <span class="chip chip-brand"><b></b>${t('common.onRequestBadge')}</span></p>
    <h1>${t('cases.hero.title')}</h1>
    <p class="lead">${t('cases.hero.lead')}</p>
    <div class="actions" style="margin-top: 24px; display: flex; gap: 12px; flex-wrap: wrap;">
      <a class="btn btn-primary" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
      <a class="btn btn-ghost" href="${ctx.contactLink('demo')}">${icon('mail')}${t('cta.contact')}</a>
    </div>
    <p style="margin-top: 16px;"><a class="link-arrow" href="${ctx.link('story')}">${t('cases.storyLink')}${icon('arrow')}</a></p>
  </div>
</section>

<section class="section tight">
  <div class="wrap">
    ${videoBlock}
    <div class="grid grid-2" style="margin-bottom: 40px;">
      <div class="card pricing-teaser">
        <div>
          <p class="eyebrow">${icon('tag')}${t('nav.cases')}</p>
          <h2>${t('cases.price.title')}</h2>
          <p class="lead">${t('cases.price.text')}</p>
        </div>
        <div class="price-badge word"><strong>${t('cases.price.badge')}</strong></div>
      </div>
      <div class="card">
        <p class="eyebrow">${icon('sparkle')}${t('cta.demo')}</p>
        <h3>${t('cases.demo.title')}</h3>
        <p>${t('cases.demo.text')}</p>
        <div class="actions" style="margin-top: 16px;">
          <a class="btn btn-primary btn-sm" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
        </div>
      </div>
    </div>
  </div>

  <div class="wrap">
    <div class="section-head">
      <h2>${t('cases.steps.title')}</h2>
      <p class="lead">${t('cases.steps.lead')}</p>
    </div>
    <ol class="case-steps">
    ${steps.map(([k, ic], i) => `<li class="card feature">
        <div class="plugin-step-head"><span class="step-no">${i + 1}</span><div class="feature-icon">${icon(ic)}</div></div>
        <h3>${t(`cases.steps.${k}.title`)}</h3>
        <p>${t(`cases.steps.${k}.text`)}</p>
      </li>`).join('\n    ')}
    </ol>
  </div>

  <div class="wrap" style="margin-top: 56px;">
    <div class="section-head">
      <h2>${t('cases.features.title')}</h2>
      <p class="lead">${t('cases.features.lead')}</p>
    </div>
    <div class="grid grid-3">
    ${cards.map(([k, ic]) => `<article class="card feature">
        <div class="feature-icon">${icon(ic)}</div>
        <h3>${t(`cases.cards.${k}.title`)}</h3>
        <p>${t(`cases.cards.${k}.text`)}</p>
      </article>`).join('\n    ')}
    </div>
  </div>
</section>

<section class="section band">
  <div class="wrap split">
    <div>
      <p class="eyebrow">${icon('shield')}${t('cases.cards.e2e.title')}</p>
      <h2>${t('cases.security.title')}</h2>
      <p class="lead">${t('cases.security.lead')}</p>
      ${checklist(t.list('cases.security.items'))}
    </div>
    <div class="card">
      <div class="feature-icon">${icon('users')}</div>
      <h3>${t('cases.who.title')}</h3>
      <p class="muted" style="margin-bottom: 20px;">${t('cases.who.text')}</p>
      <div class="actions">
        <a class="btn btn-primary btn-sm" href="${ctx.contactLink('demo')}">${icon('mail')}${t('cta.contact')}</a>
      </div>
    </div>
  </div>
</section>
${ctaBand(ctx)}`;

  return layout(ctx, { title: t('cases.meta.title'), description: t('cases.meta.description'), body });
}


export function expenses(ctx) {
  const { t } = ctx;
  const cards = [
    ['mobile', 'phone'],
    ['ocr', 'sparkle'],
    ['currencies', 'scale'],
    ['mileage', 'briefcase'],
    ['approval', 'inbox'],
    ['payroll', 'sync'],
  ];

  const shotExpenses = shot(ctx, 'expenses-1', t('features.shot.expenses-1'));
  const shotMobile = shot(ctx, 'mobile-2', t('features.shot.mobile-2'));
  const shots = [shotExpenses, shotMobile].filter(Boolean);
  const shotsBlock = shots.length
    ? `<div class="shots${shots.length > 1 ? ' two' : ''}" style="margin-bottom: 40px;">
        ${shots.join('\n        ')}
      </div>`
    : '';

  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('expenses.hero.eyebrow')} · <span class="chip chip-ok"><b></b>${t('common.freeBadge')}</span></p>
    <h1>${t('expenses.hero.title')}</h1>
    <p class="lead">${t('expenses.hero.lead')}</p>
    <div class="actions" style="margin-top: 24px; display: flex; gap: 12px; flex-wrap: wrap;">
      <a class="btn btn-primary" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
      <a class="btn btn-ghost" href="${ctx.contactLink('demo')}">${icon('mail')}${t('cta.contact')}</a>
    </div>
  </div>
</section>

<section class="section tight">
  <div class="wrap">
    ${shotsBlock}
    <div class="card pricing-teaser" style="margin-bottom: 40px;">
      <div>
        <p class="eyebrow">${icon('receipt')}${t('common.includedInFramework')}</p>
        <h2>${t('expenses.freeBox.title')}</h2>
        <p class="lead">${t('expenses.freeBox.text')}</p>
      </div>
      <div class="price-badge"><strong>CHF&nbsp;0</strong><span>${t('common.freeBadge')}</span></div>
    </div>
  </div>

  <div class="wrap">
    <div class="section-head">
      <h2>${t('expenses.features.title')}</h2>
      <p class="lead">${t('expenses.features.lead')}</p>
    </div>
    <div class="grid grid-3">
    ${cards.map(([k, ic]) => `<article class="card feature">
        <div class="feature-icon">${icon(ic)}</div>
        <h3>${t(`expenses.cards.${k}.title`)}</h3>
        <p>${t(`expenses.cards.${k}.text`)}</p>
      </article>`).join('\n    ')}
    </div>
  </div>
</section>

<section class="section band">
  <div class="wrap split">
    <div>
      <p class="eyebrow">${icon('receipt')}${t('expenses.hero.eyebrow')}</p>
      <h2>${t('expenses.features.title')}</h2>
      <p class="lead">${t('expenses.features.lead')}</p>
      ${checklist(t.list('expenses.checkItems'))}
    </div>
    <div class="card">
      <div class="feature-icon">${icon('sync')}</div>
      <h3>${t('expenses.cards.payroll.title')}</h3>
      <p class="muted" style="margin-bottom: 20px;">${t('expenses.cards.payroll.text')}</p>
      <div class="actions">
        <a class="btn btn-primary btn-sm" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
      </div>
    </div>
  </div>
</section>
${ctaBand(ctx)}`;

  return layout(ctx, { title: t('expenses.meta.title'), description: t('expenses.meta.description'), body });
}

/** The plugin page's steps: icon, and a short code example (the same in every language). */
export function roster(ctx) {
  const { t, assets, lang } = ctx;
  const cards = [
    ['grid', 'calendar'],
    ['rules', 'shield'],
    ['auto', 'sparkle'],
    ['wishes', 'chat'],
    ['publish', 'clock'],
    ['rights', 'users'],
  ];
  const video = assets.media?.['demo-roster.mp4'];
  const poster = assets.media?.['demo-roster.jpg'];
  const videoBlock = video
    ? `<figure class="shot feature-video">
        <div class="frame"><div class="window"><video controls preload="none" playsinline${poster ? ` poster="${poster}"` : ''} width="1440" height="900" aria-label="${t('roster.videoTitle')}">
          <source src="${video}" type="video/mp4">
        </video></div></div>
        <figcaption>${t('roster.videoTitle')}${lang === 'de' ? '' : ` · ${t('roles.videoNote')}`}</figcaption>
      </figure>`
    : '';

  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('roster.hero.eyebrow')} · <span class="chip chip-ok"><b></b>${t('common.freeBadge')}</span></p>
    <h1>${t('roster.hero.title')}</h1>
    <p class="lead">${t('roster.hero.lead')}</p>
    <div class="actions" style="margin-top: 24px; display: flex; gap: 12px; flex-wrap: wrap;">
      <a class="btn btn-primary" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
      <a class="btn btn-ghost" href="${ctx.contactLink('demo')}">${icon('mail')}${t('cta.contact')}</a>
    </div>
  </div>
</section>

<section class="section tight">
  <div class="wrap">
    ${videoBlock}
    <div class="card pricing-teaser" style="margin-bottom: 40px;">
      <div>
        <p class="eyebrow">${icon('calendar')}${t('common.includedInFramework')}</p>
        <h2>${t('roster.freeBox.title')}</h2>
        <p class="lead">${t('roster.freeBox.text')}</p>
      </div>
      <div class="price-badge"><strong>CHF&nbsp;0</strong><span>${t('common.freeBadge')}</span></div>
    </div>
  </div>

  <div class="wrap">
    <div class="section-head">
      <h2>${t('roster.features.title')}</h2>
      <p class="lead">${t('roster.features.lead')}</p>
    </div>
    <div class="grid grid-3">
    ${cards.map(([k, ic]) => `<article class="card feature">
        <div class="feature-icon">${icon(ic)}</div>
        <h3>${t(`roster.cards.${k}.title`)}</h3>
        <p>${t(`roster.cards.${k}.text`)}</p>
      </article>`).join('\n    ')}
    </div>
  </div>
</section>

<section class="section band">
  <div class="wrap split">
    <div>
      <p class="eyebrow">${icon('calendar')}${t('roster.hero.eyebrow')}</p>
      <h2>${t('roster.check.title')}</h2>
      ${checklist(t.list('roster.checkItems'))}
    </div>
    <div class="card">
      <div class="feature-icon">${icon('doc')}</div>
      <h3>${t('roster.setup.title')}</h3>
      <p class="muted" style="margin-bottom: 20px;">${t('roster.setup.text')}</p>
      <div class="actions">
        <a class="btn btn-primary btn-sm" href="${ctx.link('support')}#roster">${t('roster.setup.link')}${icon('arrow')}</a>
      </div>
    </div>
  </div>
</section>
${ctaBand(ctx)}`;

  return layout(ctx, { title: t('roster.meta.title'), description: t('roster.meta.description'), body });
}

/** Apensum for a club (Verein): an organization of the kind `club` (docs/dev/FEATURES.md, the demo's Social). */
export function clubs(ctx) {
  const { t } = ctx;
  const cards = [
    ['members', 'users'],
    ['events', 'calendar'],
    ['hours', 'clock'],
    ['expenses', 'receipt'],
    ['roster', 'check'],
    ['news', 'bell'],
  ];
  const shots = [shot(ctx, 'club-1', t('clubs.shot.events')), shot(ctx, 'club-2', t('clubs.shot.hours'))].filter(Boolean);
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('clubs.hero.eyebrow')} · <span class="chip chip-ok"><b></b>${t('common.freeBadge')}</span></p>
    <h1>${t('clubs.hero.title')}</h1>
    <p class="lead">${t('clubs.hero.lead')}</p>
    <div class="actions" style="margin-top: 24px; display: flex; gap: 12px; flex-wrap: wrap;">
      <a class="btn btn-primary" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
      <a class="btn btn-ghost" href="${ctx.contactLink('demo')}">${icon('mail')}${t('cta.contact')}</a>
    </div>
    <p class="muted small" style="margin-top: 14px;">${t('clubs.demoHint')}</p>
  </div>
</section>

<section class="section tight">
  <div class="wrap">
    ${shots.length ? `<div class="shots${shots.length > 1 ? ' two' : ''}" style="margin-bottom: 48px;">\n        ${shots.join('\n        ')}\n      </div>` : ''}
    <div class="section-head">
      <h2>${t('clubs.features.title')}</h2>
      <p class="lead">${t('clubs.features.lead')}</p>
    </div>
    <div class="grid grid-3">
    ${cards.map(([k, ic]) => `<article class="card feature">
        <div class="feature-icon">${icon(ic)}</div>
        <h3>${t(`clubs.cards.${k}.title`)}</h3>
        <p>${t(`clubs.cards.${k}.text`)}</p>
      </article>`).join('\n    ')}
    </div>
  </div>
</section>

<section class="section band">
  <div class="wrap split">
    <div>
      <p class="eyebrow">${icon('calendar')}${t('nav.clubs')}</p>
      <h2>${t('module.glance')}</h2>
      ${checklist(t.list('clubs.checkItems'))}
    </div>
    <div class="card">
      <div class="feature-icon">${icon('building')}</div>
      <h3>${t('clubs.switch.title')}</h3>
      <p class="muted">${t('clubs.switch.text')}</p>
    </div>
  </div>
</section>
${ctaBand(ctx)}`;

  return layout(ctx, { title: t('clubs.meta.title'), description: t('clubs.meta.description'), body });
}

/**
 * The licensed modules without a video or guide of their own (private plugins hr, hrplus, billing, whistle): one
 * page each, the same layout, texts `<id>.*` (hero, six cards, a checklist and who sees what). They must stay true
 * to the plugins' READMEs.
 */
const LICENSED_MODULES = {
  hr: ['briefcase', [['deadlines', 'calendar'], ['salary', 'scale'], ['dashboard', 'user'], ['reviews', 'chat'], ['monthClose', 'clock'], ['statements', 'doc']]],
  hrplus: ['users', [['onboarding', 'handshake'], ['offboarding', 'key'], ['certificates', 'tag'], ['reminders', 'bell'], ['inventory', 'briefcase'], ['loans', 'sync']]],
  billing: ['receipt', [['customers', 'building'], ['hours', 'clock'], ['draft', 'sliders'], ['qr', 'receipt'], ['export', 'sync'], ['once', 'lock']]],
  whistle: ['shield', [['public', 'globe'], ['anonymous', 'lock'], ['confidential', 'user'], ['deadlines', 'clock'], ['conversation', 'chat'], ['privacy', 'shield']]],
};

function licensedModule(ctx, id) {
  const { t } = ctx;
  const [mainIcon, cards] = LICENSED_MODULES[id];
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('module.eyebrow')} · <span class="chip chip-ok"><b></b>${t('common.freeBadge')}</span></p>
    <h1>${t(`${id}.hero.title`)}</h1>
    <p class="lead">${t(`${id}.hero.lead`)}</p>
    <div class="actions" style="margin-top: 24px; display: flex; gap: 12px; flex-wrap: wrap;">
      <a class="btn btn-primary" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
      <a class="btn btn-ghost" href="${ctx.contactLink('demo')}">${icon('mail')}${t('cta.contact')}</a>
    </div>
    ${id === 'billing' ? `<p style="margin-top: 16px;"><a class="link-arrow" href="${ctx.link('story')}">${t('billing.storyLink')}${icon('arrow')}</a></p>
    <p><a class="link-arrow" href="${ctx.link('fixed')}">${t('billing.fixedLink')}${icon('arrow')}</a></p>` : ''}
  </div>
</section>

<section class="section tight">
  <div class="wrap">
    <div class="card pricing-teaser" style="margin-bottom: 40px;">
      <div>
        <p class="eyebrow">${icon(mainIcon)}${t('common.includedInFramework')}</p>
        <h2>${t('module.freeTitle')}</h2>
        <p class="lead">${t('module.freeText', { name: t(`nav.${id}`) })}</p>
      </div>
      <div class="price-badge"><strong>CHF&nbsp;0</strong><span>${t('common.freeBadge')}</span></div>
    </div>
  </div>

  <div class="wrap">
    <div class="section-head">
      <h2>${t(`${id}.features.title`)}</h2>
      <p class="lead">${t(`${id}.features.lead`)}</p>
    </div>
    <div class="grid grid-3">
    ${cards.map(([k, ic]) => `<article class="card feature">
        <div class="feature-icon">${icon(ic)}</div>
        <h3>${t(`${id}.cards.${k}.title`)}</h3>
        <p>${t(`${id}.cards.${k}.text`)}</p>
      </article>`).join('\n    ')}
    </div>
  </div>
</section>

<section class="section band">
  <div class="wrap split">
    <div>
      <p class="eyebrow">${icon(mainIcon)}${t(`nav.${id}`)}</p>
      <h2>${t('module.glance')}</h2>
      ${checklist(t.list(`${id}.checkItems`))}
    </div>
    <div class="card">
      <div class="feature-icon">${icon('users')}</div>
      <h3>${t(`${id}.rights.title`)}</h3>
      <p class="muted">${t(`${id}.rights.text`)}</p>
    </div>
  </div>
</section>
${ctaBand(ctx)}`;

  return layout(ctx, { title: t(`${id}.meta.title`), description: t(`${id}.meta.description`), body });
}

export const hr = (ctx) => licensedModule(ctx, 'hr');
export const hrplus = (ctx) => licensedModule(ctx, 'hrplus');
export const billing = (ctx) => licensedModule(ctx, 'billing');
export const whistle = (ctx) => licensedModule(ctx, 'whistle');

/**
 * Support: how-to articles, one section each (an anchor per article, `#<id>`), listed at the top. Each article has
 * an introduction, numbered steps and notes (`support.<id>.*`); its texts must stay true to the app.
 */
export const SUPPORT_ARTICLES = [
  ['staticData', 'sliders', ['support-staticdata-1', 'support-staticdata-2']],
  ['flowDesigner', 'layers', ['support-flowdesigner-1', 'support-flowdesigner-2']],
  ['notes', 'tag', ['support-notes-1']],
  ['caseBilling', 'scale', []],
  ['invoiceFlow', 'receipt', []],
  ['roster', 'calendar', ['support-roster-1', 'support-roster-2']],
  ['operator', 'key', ['support-operator-1', 'support-operator-2', 'support-operator-3']],
  ['chatbot', 'chat', []],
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
        <h2>${t('support.brochures.title')}</h2>
        <p class="lead">${t('support.brochures.text')}</p>
      </div>
      <div class="actions"><a class="btn btn-ghost" href="${ctx.link('brochures')}">${icon('doc')}${t('support.brochures.cta')}</a></div>
    </div>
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

const PLUGIN_STEPS = [
  ['folder', 'layers', `node scripts/plugins.mjs new demo   # a working plugin to start from

plugins/demo/package.json
{
  "name": "@acme/demo",
  "apensum": {
    "id": "demo",
    "apensumApi": 3,
    "dbSchema": "demo",
    "permissions": [
      { "id": "nav.demo", "kind": "nav",
        "scopes": ["own", "all"], "caption": "nav.demo" }
    ],
    "module": { "id": "demo", "caption": "modules.demo",
                "defaultEnabled": false, "objects": ["nav.demo"] },
    "api": "dist/api/index.js",
    "web": "web/index.tsx"
  }
}`],
  ['api', 'sync', `// plugins/demo/api/index.ts
import { defineApiPlugin } from '@worktime3/api/plugin';
import { DemoController } from './demo.controller';

export default defineApiPlugin({
  id: 'demo',
  controllers: [DemoController],
});`],
  ['web', 'phone', `// plugins/demo/web/index.tsx
import { defineWebPlugin, FolderSharedIcon } from '@worktime3/web/plugin';

export default defineWebPlugin({
  id: 'demo',
  texts: DEMO_TEXTS, // en, de, fr, it
  pages: [{
    section: 'demo', hash: '#/demo', object: 'nav.demo',
    nav: { group: 'myWork', label: 'nav.demo', icon: <FolderSharedIcon /> },
    render: (ctx) => <DemoPage orgId={ctx.orgId} authHeaders={ctx.authHeaders} />,
  }],
});`],
  ['database', 'doc', `plugins/demo/changelog/db.changelog-master.xml
plugins/demo/changelog/001-demo-schema.sql

npm run dev:migrate      # the core's changelog, then every plugin's
npm run dev:introspect   # writes plugins/demo/api/db/schema.ts`],
  ['run', 'check', `git clone <your repository> plugins/demo
npm run build --workspace=@worktime3/api
npm run dev:api          # log: "Loaded plugins: ..., demo"
npm run dev:web
npm test                 # the core's tests, then the plugin's`],
  ['ship', 'lock', `plugins/demo/   -> built into the API and web images
                   the core keeps working without it`],
];

/** What a plugin can add to the core (docs/PLUGINS.md). */
const PLUGIN_POINTS = [
  ['pages', 'layers'],
  ['data', 'doc'],
  ['approvals', 'inbox'],
  ['reports', 'scale'],
  ['documents', 'receipt'],
  ['ai', 'sparkle'],
  ['history', 'history'],
  ['jobs', 'clock'],
  ['triggers', 'bell'],
];

export function plugins(ctx) {
  const { t, config } = ctx;
  const docs = config.sourceUrl ? `${config.sourceUrl.replace(/\/$/, '')}/blob/main/docs/PLUGINS.md` : null;
  const steps = PLUGIN_STEPS.map(([k, ic, code], i) => `<li class="card plugin-step">
        <div class="plugin-step-head"><span class="step-no">${i + 1}</span><div class="feature-icon">${icon(ic)}</div></div>
        <div>
          <h3>${t(`plugins.steps.${k}.title`)}</h3>
          <p>${t(`plugins.steps.${k}.text`)}</p>
        </div>
        <pre class="code"><code>${esc(code)}</code></pre>
      </li>`).join('\n      ');
  const points = PLUGIN_POINTS.map(([k, ic]) => `<article class="card feature">
        <div class="feature-icon">${icon(ic)}</div>
        <h3>${t(`plugins.points.${k}.title`)}</h3>
        <p>${t(`plugins.points.${k}.text`)}</p>
      </article>`).join('\n    ');

  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${icon('code')}${t('plugins.hero.eyebrow')}</p>
    <h1>${t('plugins.hero.title')}</h1>
    <p class="lead">${t('plugins.hero.lead')}</p>
    <div class="actions" style="margin-top: 24px; display: flex; gap: 12px; flex-wrap: wrap;">
      ${docs ? `<a class="btn btn-primary" href="${esc(docs)}" rel="noopener">${t('plugins.docsCta')}${icon('arrow')}</a>` : ''}
      <a class="btn btn-ghost" href="${ctx.contactLink('general')}">${icon('mail')}${t('cta.contact')}</a>
    </div>
    <p><a class="link-arrow" href="${ctx.link('platform')}">${t('home.platform.link')}${icon('arrow')}</a></p>
  </div>
</section>

<section class="section tight">
  <div class="wrap">
    <div class="section-head">
      <h2>${t('plugins.steps.title')}</h2>
      <p class="lead">${t('plugins.steps.lead')}</p>
    </div>
    <ol class="plugin-steps">
      ${steps}
    </ol>
  </div>
</section>

<section class="section band">
  <div class="wrap">
    <div class="section-head">
      <h2>${t('plugins.points.title')}</h2>
      <p class="lead">${t('plugins.points.lead')}</p>
    </div>
    <div class="grid grid-3">
    ${points}
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap split">
    <div>
      <p class="eyebrow">${icon('shield')}${t('plugins.rules.eyebrow')}</p>
      <h2>${t('plugins.rules.title')}</h2>
      <p class="lead">${t('plugins.rules.lead')}</p>
    </div>
    <div>${checklist(t.list('plugins.rules.items'))}</div>
  </div>
</section>
${ctaBand(ctx)}`;

  return layout(ctx, { title: t('plugins.meta.title'), description: t('plugins.meta.description'), body });
}


/**
 * News: subscribe (a confirmation link by e-mail; only a confirmed address counts) and unsubscribe
 * (a link by e-mail). The forms post to the API (site-newsletter.controller.ts); without a contact
 * URL there is no API, and the page says how to ask by e-mail instead.
 */
export function references(ctx) {
  const { t } = ctx;
  const steps = t.list('references.steps.items');
  const body = `
<section class="page-head">
  <div class="wrap narrow">
    <p class="eyebrow">${icon('handshake')}${t('nav.references')}</p>
    <h1>${t('references.title')}</h1>
    <p class="lead">${t('references.lead')}</p>
  </div>
</section>
<section class="section tight">
  <div class="wrap grid grid-2">
    <article class="card">
      <div class="feature-icon">${icon('building')}</div>
      <h2 class="h3">${t('references.offer.title')}</h2>
      ${checklist(t.list('references.offer.items'))}
      <p class="muted small">${t('references.offer.note')} <a href="${ctx.link('pricing')}">${t('references.pricingLink')}</a></p>
    </article>
    <article class="card">
      <div class="feature-icon">${icon('chat')}</div>
      <h2 class="h3">${t('references.feedback.title')}</h2>
      <p>${t('references.feedback.text')}</p>
      ${checklist(t.list('references.feedback.items'))}
    </article>
  </div>
</section>
<section class="section tight">
  <div class="wrap narrow">
    <h2>${t('references.steps.title')}</h2>
    <ol class="plugin-steps references-steps">
      ${steps.map((s, i) => `<li><span class="step-no">${i + 1}</span><p>${s}</p></li>`).join('\n      ')}
    </ol>
    <p class="actions">
      <a class="btn btn-primary" href="${ctx.contactLink('pilot')}">${icon('mail')}${t('cta.contact')}</a>
      <a class="btn btn-ghost" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
    </p>
  </div>
</section>`;
  return layout(ctx, { title: t('references.meta.title'), description: t('references.meta.description'), body });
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
  return layout(ctx, { title: `${t(`news.${kind}.title`)} – Apensum`, description: t('news.meta.description'), body, noindex: true });
}

/** Praxisbeispiele: the showcases, one card each, with a screen of it when there is one. */
export function showcases(ctx) {
  const { t } = ctx;
  const card = (page, shot, key) => {
    const { assets, lang } = ctx;
    const prefix = SHOWCASE_STORIES[key].shots;
    const name = [`${prefix}-${shot}-${lang}.jpg`, `${prefix}-${shot}-de.jpg`].find((n) => assets.media?.[n]);
    const picture = name ? `<a class="frame showcase-picture" href="${ctx.link(page)}" tabindex="-1" aria-hidden="true"><span class="window"><img src="${assets.media[name]}" alt="" loading="lazy" decoding="async"></span></a>` : '';
    return `<article class="card showcase-card">
        ${picture}
        <div>
          <p class="eyebrow">${t(`showcases.${key}.eyebrow`)}</p>
          <h2><a href="${ctx.link(page)}">${t(`showcases.${key}.title`)}</a></h2>
          <p>${t(`showcases.${key}.text`)}</p>
          <a class="btn btn-accent" href="${ctx.link(page)}">${t('showcases.open')}${icon('arrow')}</a>
        </div>
      </article>`;
  };
  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow">${t('nav.showcases')}</p>
    <h1>${t('showcases.title')}</h1>
    <p class="lead">${t('showcases.lead')}</p>
  </div>
</section>

<section class="section tight">
  <div class="wrap">
    ${card('story', 'draft', 'story')}
    ${card('fixed', 'final-what', 'fixed')}
    <p class="story-note">${t('showcases.more')}</p>
  </div>
</section>
${ctaBand(ctx)}`;
  return layout(ctx, { title: t('showcases.meta.title'), description: t('showcases.meta.description'), body });
}

// ---------------------------------------------------------------------------------------------
/**
 * The Praxisbeispiele's pages: one case told step by step, who does what (a row per role, a dot per step that links to
 * it), each step with its screens in the page's language, else German (text only without them).
 * The story page (`story`): one assessment from the mandate to the invoice and the archive, its screens
 * media/story-<shot>-<lang>.jpg (videos/story.mjs) and the source material (the school report and the interview,
 * story-report-<lang>.pdf / story-interview-<lang>.m4a).
 * The fixed-price page (`fixed`): a customer project at a Pauschale with an Akonto invoice, its video
 * media/demo-fixed-<lang>.mp4 and its screens media/story-fixed-<shot>-<lang>.jpg (both videos/fixed.mjs).
 */
const STORY_ROLES = ['owner', 'marta', 'marco', 'ueli', 'adam', 'fido', 'client', 'customer'];
const SHOWCASE_STORIES = {
  story: {
    shots: 'story',
    steps: [
      ['owner', ['trigger']], ['owner', ['client']], ['owner', ['template']], ['marta', ['case', 'case-created']], ['fido', ['rate']],
      ['marta', ['document']], ['marta', ['interview', 'transcript']], ['marta', ['assessment-new', 'draft']], ['marta', ['questions']],
      ['marta', ['time']], ['marta', ['expense']], ['marta', ['expense-report', 'project-report']], ['adam', ['approve']],
      ['marta', ['flow']], ['marta', ['invoice-what', 'invoice-check']], ['fido', ['invoice-pdf', 'invoice-send']],
      ['client', ['mail', 'invoice-0-p1', 'invoice-0-p2', 'invoice-0-p3']], ['marta', ['flow-done']], ['marta', ['archive']],
      ['owner', ['register']], ['owner', ['client-overview']],
    ],
    /** The steps with points under their text (story.s<n>.points). */
    points: [1, 3, 4, 7, 8, 19],
    /** The second chapter starts with this step (1-based): the work done, on to the invoice. */
    chapter2: 10,
    material: (ctx, n) => (n === 6 ? storyMaterial(ctx, 'report') : n === 7 ? storyMaterial(ctx, 'interview') : ''),
  },
  fixed: {
    shots: 'story-fixed',
    steps: [
      ['owner', ['client']], ['owner', ['project']], ['fido', ['deposit', 'deposit-send']], ['customer', ['deposit-mail', 'deposit-pdf-p1']],
      ['ueli', ['time']], ['ueli', ['expense']], ['marco', ['approve']], ['fido', ['to-bill']], ['fido', ['final-what']],
      ['fido', ['final-check', 'final-send']], ['customer', ['final-mail', 'final-pdf-p1', 'final-pdf-p2']], ['owner', ['client-overview']],
    ],
    points: [2],
    /** The second chapter starts with this step: the work, on to the final invoice. */
    chapter2: 5,
    video: 'demo-fixed',
  },
};

/** A showcase's screen in the page's language, else German; null when not taken. */
function storyShot(ctx, prefix, id, alt) {
  const { assets, lang } = ctx;
  const name = [`${prefix}-${id}-${lang}.jpg`, `${prefix}-${id}-de.jpg`].find((n) => assets.media?.[n]);
  if (!name) return null;
  const size = assets.mediaSize?.[name];
  const dims = size ? ` width="${size.width}" height="${size.height}"` : '';
  return `<figure class="shot">
            <a href="${assets.media[name]}" title="${ctx.t('features.shot.enlarge')}" class="frame"><span class="window"><img src="${assets.media[name]}" alt="${alt}" loading="lazy" decoding="async"${dims}></span></a>
          </figure>`;
}

/** A showcase's video in the page's language, else German; '' when not recorded. */
function storyVideo(ctx, key, label) {
  const { assets, lang } = ctx;
  const name = [`${key}-${lang}`, `${key}-de`].find((n) => assets.media?.[`${n}.mp4`]);
  if (!name) return '';
  const poster = assets.media[`${name}.jpg`];
  return `<div class="frame story-video"><div class="window"><video controls preload="none" playsinline${poster ? ` poster="${poster}"` : ''} aria-label="${label}" width="1440" height="900">
          <source src="${assets.media[`${name}.mp4`]}" type="video/mp4">
        </video></div></div>`;
}

function showcasePage(ctx, key) {
  const { t } = ctx;
  const spec = SHOWCASE_STORIES[key];
  const steps = spec.steps.map(([role, shots], i) => {
    const n = i + 1;
    const points = spec.points.includes(n) ? t.list(`${key}.s${n}.points`) : [];
    const figures = shots.map((id) => storyShot(ctx, spec.shots, id, t(`${key}.s${n}.title`))).filter(Boolean);
    const many = figures.length > 2 ? ' three' : figures.length > 1 ? ' two' : '';
    const material = spec.material ? spec.material(ctx, n) : '';
    const chapter = n === 1 || n === spec.chapter2
      ? `<h2 class="story-chapter">${t(`${key}.chapter.${n === 1 ? 1 : 2}`)}</h2>`
      : '';
    return `${chapter}
      <article class="story-step" id="s${n}">
        <div class="story-text">
          <p class="story-who story-${role}"><b>${n}</b>${t(`story.role.${role}`)}</p>
          <h3>${t(`${key}.s${n}.title`)}</h3>
          <p>${t(`${key}.s${n}.text`)}</p>
          ${points.length ? checklist(points) : ''}
          ${material}
        </div>
        ${figures.length ? `<div class="shots${many}">${figures.join('')}</div>` : ''}
      </article>`;
  }).join('\n');

  // Who does what: one row per role, a dot (link to the step) in the column of each of its steps.
  const roles = STORY_ROLES.filter((role) => spec.steps.some(([r]) => r === role));
  const lanes = `<div class="story-lanes" role="table" aria-label="${t('story.lanes.title')}" style="--steps: ${spec.steps.length}">
      ${roles.map((role) => `<div class="story-lane" role="row">
        <span class="story-lane-name story-${role}" role="rowheader">${t(`story.role.${role}`)}</span>
        ${spec.steps.map(([r], i) => `<span role="cell">${r === role ? `<a class="story-dot story-${role}" href="#s${i + 1}" aria-label="${t('story.lanes.step')} ${i + 1}: ${t(`${key}.s${i + 1}.title`)}">${i + 1}</a>` : ''}</span>`).join('')}
      </div>`).join('\n      ')}
    </div>`;
  const video = spec.video ? storyVideo(ctx, spec.video, t(`${key}.video.label`)) : '';

  const body = `
<section class="page-head">
  <div class="wrap">
    <p class="eyebrow"><a href="${ctx.link('showcases')}">${t('nav.showcases')}</a> › ${t(`showcases.${key}.eyebrow`)}</p>
    <h1>${t(`${key}.hero.title`)}</h1>
    <p class="lead">${t(`${key}.hero.lead`)}</p>
    <p class="story-note">${t('story.note')}</p>
  </div>
</section>

<section class="section tight">
  <div class="wrap">
    ${video}
    <h2 class="story-lanes-title">${t('story.lanes.title')}</h2>
    ${lanes}
    ${steps}
    <div class="card story-try">
      <h2>${t('story.try.title')}</h2>
      <p>${t('story.try.text')}</p>
      <div class="actions"><a class="btn btn-primary" href="${ctx.demo}">${t('cta.demo')}${icon('arrow')}</a>
      <a class="btn btn-ghost" href="${ctx.link(key === 'fixed' ? 'billing' : 'cases')}">${t(key === 'fixed' ? 'nav.billing' : 'nav.cases')}${icon('arrow')}</a></div>
    </div>
  </div>
</section>
${ctaBand(ctx)}`;
  return layout(ctx, { title: t(`${key}.meta.title`), description: t(`${key}.meta.description`), body });
}

export const story = (ctx) => showcasePage(ctx, 'story');
export const fixed = (ctx) => showcasePage(ctx, 'fixed');

/** The source material beside its step: the school report to open, the interview to play. */
function storyMaterial(ctx, kind) {
  const { t, assets, lang } = ctx;
  const ext = kind === 'report' ? 'pdf' : 'm4a';
  const name = [`story-${kind}-${lang}.${ext}`, `story-${kind}-de.${ext}`].find((n) => assets.media?.[n]);
  if (!name) return '';
  const label = t(`story.material.${kind}`);
  return kind === 'report'
    ? `<p class="story-material">${icon('doc')}<a href="${assets.media[name]}" target="_blank" rel="noopener">${label}</a></p>`
    : `<div class="story-material"><p>${icon('chat')}${label}</p><audio controls preload="none" src="${assets.media[name]}"></audio></div>`;
}

export const RENDER = { home, showcases, features, platform, opensource, cases, story, fixed, expenses, roster, clubs, hr, hrplus, billing, whistle, plugins, brochures: brochuresPage, support, pricing, security, law, about, references, contact, news, impressum, privacy };
