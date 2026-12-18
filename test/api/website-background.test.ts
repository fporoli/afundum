import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SITE_BACKGROUNDS, cleanSiteBackground, siteBackgroundCss, siteBackgroundStyle } from '@apensum/shared/website';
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
  // The own picture stays while the page scrolls on a computer.
  assert.match(backgroundCss('modern', { kind: 'picture', picture: 'images/11111111-1111-1111-1111-111111111111' }, '#2b6cb0'), /background-attachment:fixed/);
  const branding = { headerColor: '#2b6cb0' };
  assert.ok(!siteCss(branding, 'modern').includes('main .band{margin-left:-20px'));
  assert.ok(siteCss(branding, 'modern', '', undefined, { kind: 'waves', picture: null }).includes('main .band{margin-left:-20px'));
  assert.ok(!siteCss(branding, 'modern').includes('min-height:100vh'));
});
