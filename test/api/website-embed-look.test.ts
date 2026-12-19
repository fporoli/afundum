import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SITE_FONTS, embedLookSegment, readEmbedLook } from '@apensum/shared/website';
import { embedHtml, embedLookCss } from '../../apps/api/src/website';

test('embedLookSegment and readEmbedLook: a look as one address segment and back, the site\'s own as none', () => {
  assert.equal(embedLookSegment({ accent: null, font: null, light: false }), '');
  assert.equal(embedLookSegment({ accent: '#2B6CB0', font: 'source-sans-3', light: true }), 'look-2b6cb0-source-sans-3-l');
  assert.equal(embedLookSegment({ accent: null, font: null, light: true }), 'look-x-x-l');
  assert.equal(embedLookSegment({ accent: '#2b6cb0', font: null, light: false }), 'look-2b6cb0-x-d');
  // Anything not a color or a font of the sites is left out.
  assert.equal(embedLookSegment({ accent: 'red', font: 'comic' as never, light: false }), '');
  for (const font of [...SITE_FONTS, null]) {
    for (const light of [false, true]) {
      const look = { accent: '#123abc', font, light };
      assert.deepEqual(readEmbedLook(embedLookSegment(look)), look);
    }
  }
  assert.deepEqual(readEmbedLook('look-x-x-l'), { accent: null, font: null, light: true });
});

test('readEmbedLook: only exactly a look; no free CSS through the address', () => {
  for (const no of [undefined, null, 3, '', 'site', 'look', 'look-x-x', 'look-x-x-q', 'look-2B6CB0-x-d', 'look-12345-x-d', 'look-x-comic-sans-d',
    'look-x-x-l;color:red', 'look-x-x-l/', 'look-x-lato-x-d', 'block', 'events', `look-x-${'a'.repeat(30)}-d`]) {
    assert.equal(readEmbedLook(no), null, String(no));
  }
});

test('embedHtml: the stylesheet asks for the piece\'s look (the site\'s own: "site")', () => {
  const page = { lang: 'de', title: 'T', siteTitle: 'S', base: 'https://x.example', styleVersion: 'v1', bodyHtml: '<p>x</p>' };
  assert.match(embedHtml(page), /href="https:\/\/x\.example\/style\.css\?v=v1&amp;embed=site"/);
  assert.match(embedHtml({ ...page, look: 'look-x-lato-l' }), /href="https:\/\/x\.example\/style\.css\?v=v1&amp;embed=look-x-lato-l"/);
});

test('embedLookCss: light text outside the cards, the cards and fields keep their dark text and the accent\'s links', () => {
  assert.equal(embedLookCss({ accent: null, font: null, light: false }, '#2b6cb0'), '');
  const css = embedLookCss({ accent: null, font: null, light: true }, '#2b6cb0');
  assert.match(css, /^body\.embed\{color:#f3f5f7\}/);
  assert.match(css, /body\.embed :is\(\.events li,\.board div,[^)]*\)\{color:#1d232b\}/);
  assert.match(css, /body\.embed :is\(\.events li,[^)]*\) a:not\(\.button\)\{color:#2b6cb0\}/);
  assert.match(css, /\.contact input,[^}]*\{color:#1d232b\}/);
});
