import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanSiteLook, readSiteDesign, siteFontFaces } from '@apensum/shared/website';
import { isLightSvg, logoRatio, mediaHolds, nearestFont, parseColor, readDesign, stylesheetsOf, withLogo } from '../../apps/api/src/website-look';
import { lookCss, siteCss, siteFontFile } from '../../apps/api/src/website';
import { withLook } from '../../apps/api/src/public-site.controller';

const U = 'https://www.verein.example/';
const hex = (s: string) => { const c = parseColor(s); return c && `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}/${Math.round(c[3] * 100)}`; };

test('colors in every usual notation', () => {
  assert.deepEqual(['#abc', '#11223380', 'rgb(0 100 53)', 'rgba(255, 0, 0, .5)', 'hsl(120, 100%, 25%)', 'oklch(100% 0 0)', 'white', 'transparent'].map(hex),
    ['#aabbcc/100', '#112233/50', '#006435/100', '#ff0000/50', '#008000/100', '#ffffff/100', '#ffffff/100', '#000000/0']);
  assert.equal(hex('oklch(62.8% .2577 29.23)'), '#ff0000/100');
  assert.equal(hex('color-mix(in srgb, #ff0000 50%, transparent)'), '#ff0000/50');
  assert.deepEqual(['currentColor', 'none', '#12345', 'url(x)'].map(parseColor), [null, null, null, null]);
});

test('the media queries that hold on a computer', () => {
  assert.deepEqual(['screen', 'all and (min-width: 64rem)', '(width >= 48rem)', '(40rem <= width <= 90rem)', 'print, screen'].map(mediaHolds), [true, true, true, true, true]);
  assert.deepEqual(['print', '(max-width: 768px)', '(prefers-color-scheme: dark)', '(width < 40rem)', 'not all'].map(mediaHolds), [false, false, false, false, false]);
});

test('the nearest typeface: its own name, one like it, its kind; the system\'s is none', () => {
  assert.deepEqual(['"Archivo",sans-serif', '__Inter_a1b2c3, __Inter_Fallback_a1b2c3', '"Roboto Serif",serif', '"Open Sans"', '"Somewhat Grotesk", sans-serif', '"Quaint Antiqua", serif'].map(nearestFont),
    ['archivo', 'inter', 'source-serif-4', 'open-sans', 'inter', 'source-serif-4']);
  assert.deepEqual(['Arial, sans-serif', 'system-ui', undefined].map(nearestFont), [null, null, null]);
});

const PAGE = `<html><head><link rel="stylesheet" href="/a.css"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=X"><link rel="stylesheet" media="print" href="/p.css"><style>p{color:red}</style></head>
  <body><header class="top"><a class="logo" href="/"><img src="/logo.png" alt="Verein"></a><nav><a href="/x">X</a></nav></header>
  <main><h1>Hallo</h1><p>Ein Satz, der lang genug ist, um als Text der Seite zu gelten.</p><a class="btn" href="/los">Jetzt los</a>
  <article class="card"><h2>A</h2></article><article class="card"><h2>B</h2></article><article class="card"><h2>C</h2></article></main><footer><p>Ende</p></footer></body></html>`;
const CSS = `@layer base, late;
  @layer late{.btn{background:var(--main);border-radius:calc(infinity * 1px)}}
  @layer base{.btn{background:gray}}
  :root{--main:oklch(44% .113 155);--dark:#102030} body{background:#fafaf8;color:#111;font-family:"Lato",sans-serif}
  h1,h2{font-family:Oswald;font-weight:800;text-transform:uppercase;letter-spacing:-.03em} .top{background:var(--dark)} .btn:hover{background:red}
  @media print{body{background:black}} @media (max-width:600px){.top{background:red}} .card{border-radius:12px} footer{background:var(--missing,#222)} .btn{text-transform:uppercase;font-style:normal}
  .broken{{ } a[href{color:blue}`;

test('stylesheets of a page: its own in order, none for print or of typeface services', () => {
  assert.deepEqual(stylesheetsOf(PAGE, U), [{ url: `${U}a.css` }, { css: 'p{color:red}' }]);
});

test('an old site\'s look: layers, variables, media queries, typefaces, titles, buttons, corners and logo', () => {
  const found = readDesign(PAGE, [CSS], U);
  assert.deepEqual(found?.logo, { url: `${U}logo.png`, svg: null });
  assert.deepEqual(found?.design, { template: 'modern', font: 'lato', headingFont: 'oswald', look: { accent: '#006435', ground: '#fafaf8', ink: '#111111', title: '#111111', bar: '#102030', foot: '#222222',
    weight: 'heavy', caps: true, italic: false, tight: true, buttonCaps: true, radius: 12, button: 999 } });
  assert.equal(readDesign('<html><body><p>Nur Text</p></body></html>', [], U), null);
  assert.equal(readDesign(PAGE, ['body{background:#111;color:#eee}'], U)?.design.template, 'dark');
});

test('a hostile stylesheet neither throws nor takes long', () => {
  const began = performance.now();
  for (const css of ['{'.repeat(20_000), 'a{'.repeat(5_000), ':root{--a:var(--b);--b:var(--a)}body{color:var(--a)}', `:root{${Array.from({ length: 30 }, (_, i) => `--x${i}:var(--x${i + 1}) var(--x${i + 1})`).join(';')};--x30:1}body{color:var(--x0)}`, '('.repeat(50_000), `body{color:${'color-mix(in srgb,'.repeat(500)}`]) {
    assert.doesNotThrow(() => readDesign(PAGE, [css], U));
  }
  assert.ok(performance.now() - began < 5_000, `${performance.now() - began} ms`);
});

test('a light logo gets a dark bar, a wide one names the site itself', () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100"><path fill="#fff" d="M0 0h9"/></svg>');
  assert.equal(isLightSvg(svg.toString()), true);
  assert.equal(logoRatio(svg, 'image/svg+xml'), 3);
  const d = withLogo({ template: 'modern', font: null, headingFont: null, look: { bar: '#ffffff', foot: '#222222' } }, svg, 'image/svg+xml');
  assert.deepEqual([d.look?.bar, d.look?.logoOnly, d.look?.logo?.slice(0, 26)], ['#222222', true, 'data:image/svg+xml;base64,']);
});

test('a look is checked, drawn over the design and only on the website', () => {
  assert.equal(cleanSiteLook({ accent: 'red', logo: 'javascript:x', bar: '#12' }), null);
  assert.deepEqual(cleanSiteLook({ accent: '#AABBCC', radius: 900, button: -3, logo: 'data:text/html;base64,AA==' }), { accent: '#aabbcc', radius: 40, button: 0 });
  assert.equal(readSiteDesign({ template: 'nope', font: 'x', look: { accent: '#112233' } })?.template, 'classic');
  const css = siteCss({ headerColor: '#ff0000' }, 'modern', '', { text: 'inter', heading: 'archivo' }, null, { accent: '#006435', bar: '#102030', weight: 'heavy' });
  assert.ok(css.includes('background:#006435') && !css.includes('#ff0000') && css.includes('header{background:#102030;color:#ffffff') && css.includes('archivo-800.woff2'));
  // A dark ground hides no text of a light design.
  assert.ok(!lookCss({ ground: '#000000', ink: '#ffffff' }, 'modern', null).includes('body'));
  const site = withLook({ branding: { headerColor: '#ff0000', font: 'lato' } }, { accent: '#006435' });
  assert.deepEqual([site.branding, site.orgBranding, withLook(site, null).branding], [{ headerColor: '#006435', font: 'lato' }, { headerColor: '#ff0000', font: 'lato' }, { headerColor: '#ff0000', font: 'lato' }]);
  assert.ok(siteFontFile('archivo-800.woff2') && !siteFontFile('archivo-500.woff2'));
  assert.equal(siteFontFaces(['oswald'], '').length, 2);
});

test('buttons in an old site\'s accent: white text while it is readable, else dark', () => {
  const button = (accent: string) => /\.button\{[^}]*?;color:(#\w+)/.exec(siteCss({}, 'modern', '', undefined, null, { accent }))?.[1];
  assert.equal(button('#f40643'), '#ffffff');
  assert.equal(button('#ffd200'), '#111111');
});
