import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SITE_BACKGROUNDS, SITE_PHOTOS, cleanSiteBackground, isSitePhoto, siteBackgroundCss, siteBackgroundRules, siteBackgroundStyle } from '@apensum/shared/website';
import { backgroundCss, siteCss } from '../../apps/api/src/website';

test('cleanSiteBackground: only the known ones', () => {
  for (const b of SITE_BACKGROUNDS) assert.equal(cleanSiteBackground(b), b);
  for (const no of [null, undefined, '', 'Mountains', 'url(x)', 3]) assert.equal(cleanSiteBackground(no), null);
});

test('siteBackgroundStyle: every background draws in the color, as one CSS rule that cannot be left', () => {
  for (const kind of SITE_BACKGROUNDS) {
    for (const dark of [false, true]) {
      const style = siteBackgroundStyle(kind, '#2B6CB0', { dark, picture: 'images/11111111-1111-1111-1111-111111111111' });
      const css = siteBackgroundCss(style);
      assert.ok(!/[{};]\s*}|<|\n/.test(css), `${kind}: ${css.slice(0, 80)}`);
      assert.ok(!css.includes('}'), kind);
      // As many sizes, positions and repeats as pictures.
      const images = style.layers.filter((l) => l.image !== 'none').length;
      if (images) assert.equal(/background-size:([^;]*)/.exec(css)?.[1].split(/,(?![^(]*\))/).length, images, kind);
    }
  }
  // The drawn ones take the color (encoded in the picture), the pitch and stripes stand on it.
  assert.match(siteBackgroundCss(siteBackgroundStyle('mountains', '#2b6cb0')), /%232b6cb0/);
  assert.equal(siteBackgroundStyle('stripes', '#2b6cb0').color, '#2b6cb0');
  assert.ok(siteBackgroundStyle('pitch', '#2b6cb0').darkGround);
});

test('siteBackgroundStyle: a color or picture address that is not one stays out of the CSS', () => {
  const style = siteBackgroundStyle('dots', 'red;}body{display:none');
  assert.ok(!siteBackgroundCss(style).includes('display:none'));
  assert.equal(siteBackgroundStyle('stripes', '#zzz').color, '#1a7f6e');
  const pic = siteBackgroundCss(siteBackgroundStyle('picture', '#2b6cb0', { picture: 'images/x")}body{color:red' }));
  assert.ok(!pic.includes('")}'), pic);
  // The own picture without one yet: the ground alone.
  assert.equal(siteBackgroundStyle('picture', '#2b6cb0').layers.length, 0);
});

test('backgroundCss and siteCss: the page on a card, the footer on a sheet, bands within the card', () => {
  const modern = backgroundCss('modern', { kind: 'waves', picture: null }, '#2b6cb0');
  assert.match(modern, /body\{min-height:100vh;background-color:/);
  assert.match(modern, /main\.wrap\{background:#fff/);
  assert.match(modern, /footer \.wrap\{background:rgba\(255,255,255/);
  // The card designs have a card already; sporty's footer its own ground; the dark design a dark card.
  assert.ok(!backgroundCss('classic', { kind: 'dots', picture: null }, '#2b6cb0').includes('main.wrap{'));
  assert.ok(!backgroundCss('sporty', { kind: 'dots', picture: null }, '#2b6cb0').includes('footer .wrap'));
  assert.match(backgroundCss('dark', { kind: 'dots', picture: null }, '#2b6cb0'), /main\.wrap\{background:#171b21/);
  // The own picture on a layer behind the page, gliding up slower than the page where the browser can, the ground on html.
  const photo = backgroundCss('modern', { kind: 'picture', picture: 'images/11111111-1111-1111-1111-111111111111' }, '#2b6cb0');
  assert.match(photo, /body::before\{content:"";position:fixed;z-index:-1;[^}]*background:url\("images\/11111111-1111-1111-1111-111111111111"\) center\/cover/);
  assert.match(photo, /@supports \(animation-timeline:scroll\(\)\)\{@media \(prefers-reduced-motion:no-preference\)/);
  assert.match(photo, /@keyframes site-photo-glide\{to\{transform:translateY\(-25vh\)\}\}/);
  assert.match(photo, /html\{min-height:100%;background:#e9edf0\}\nbody\{min-height:100vh;background:transparent\}/);
  assert.ok(!photo.includes('background-attachment'));
  // Another selector for the members' page (above the app's own body rule).
  assert.match(siteBackgroundRules(siteBackgroundStyle('picture', '#2b6cb0', { picture: '/images/x' }), 'html body'), /html body::before\{/);
  const branding = { headerColor: '#2b6cb0' };
  assert.ok(!siteCss(branding, 'modern').includes('main .band{margin-left:-20px'));
  assert.ok(siteCss(branding, 'modern', '', undefined, { kind: 'waves', picture: null }).includes('main .band{margin-left:-20px'));
  assert.ok(!siteCss(branding, 'modern').includes('min-height:100vh'));
});

test('the photos that come with the sites: from the site\'s own _photos/, a file for each, the parallax layer', async () => {
  const { readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const dir = join(__dirname, '..', '..', 'apps', 'api', 'site-photos');
  const sources = readFileSync(join(dir, 'SOURCES.md'), 'utf8');
  for (const p of SITE_PHOTOS) {
    assert.ok(isSitePhoto(p));
    assert.ok(SITE_BACKGROUNDS.includes(p), p);
    // Each photo and its small one are there, not too heavy for a background; its source is named, CC0.
    assert.ok(statSync(join(dir, `${p}.jpg`)).size < 520_000, p);
    assert.ok(statSync(join(dir, `${p}-small.jpg`)).size < 120_000, p);
    assert.match(sources, new RegExp(`\\| \`${p}\` \\|[^\\n]*\\| CC0 \\| https://commons\\.wikimedia\\.org/`), p);
    const style = siteBackgroundStyle(p, '#2b6cb0');
    assert.equal(style.photo, `url("_photos/${p}.jpg")`);
    assert.match(backgroundCss('modern', { kind: p, picture: null }, '#2b6cb0'), new RegExp(`body::before\\{[^}]*url\\("_photos/${p}\\.jpg"\\)`));
  }
  assert.ok(!isSitePhoto('picture') && !isSitePhoto('mountains'));
  // Elsewhere (the editor, the members' page) from the API; an address cannot leave the url().
  assert.equal(siteBackgroundStyle('alps', '#2b6cb0', { photoUrl: (p) => `https://api.example/_photos/${p}-small.jpg` }).photo, 'url("https://api.example/_photos/alps-small.jpg")');
  assert.ok(!siteBackgroundStyle('alps', '#2b6cb0', { photoUrl: () => 'x")}body{color:red' }).photo!.includes('")}'));
});
