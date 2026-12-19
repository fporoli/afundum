import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_PICTURE_CAPTION } from '@apensum/shared/website';
import { cleanCaptions } from '../../apps/api/src/website.controller';
import { picturePageHtml } from '../../apps/api/src/website';

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';

test('cleanCaptions: one line per picture of the album, empty ones out, too long refused', () => {
  assert.deepEqual(cleanCaptions({ [A]: '  Der Grill\n am  Abend ', [B]: '   ', other: 'x' }, [A, B]), { [A]: 'Der Grill am Abend' });
  assert.deepEqual(cleanCaptions(null, [A]), {});
  assert.deepEqual(cleanCaptions([A], [A]), {});
  assert.deepEqual(cleanCaptions({ [A]: 3 }, [A]), {});
  assert.equal(cleanCaptions({ [A]: 'x'.repeat(MAX_PICTURE_CAPTION + 1) }, [A]), null);
  assert.deepEqual(cleanCaptions({ [A]: 'x'.repeat(MAX_PICTURE_CAPTION) }, [A]), { [A]: 'x'.repeat(MAX_PICTURE_CAPTION) });
});

test('picturePageHtml: the big picture, its text behind an info button, the way back and on', () => {
  const page = { lang: 'de', base: '/s', album: { title: 'Grillfest <2026>', day: '2026-06-20' }, id: B, caption: 'Anna am "Grill"', index: 1, count: 3, prev: A, next: null, back: '/s/galerie', from: 'galerie' };
  const html = picturePageHtml(page);
  assert.match(html, /<a href="\/s\/galerie">‹ Grillfest &lt;2026&gt;<\/a>/);
  assert.match(html, /2 \/ 3/);
  assert.match(html, new RegExp(`<img src="/s/images/${B}" alt="Anna am &quot;Grill&quot;">`));
  assert.match(html, /<details class="picture-info"><summary title="Zu diesem Bild">[\s\S]*<p>Anna am &quot;Grill&quot;<\/p><\/details>/);
  assert.match(html, new RegExp(`<a rel="prev" href="/s/_picture/${A}\\?from=galerie">‹ Vorheriges</a>`));
  assert.ok(!html.includes('rel="next"'));
  assert.ok(!html.includes('<script'));
  // Without a text: no info button.
  assert.ok(!picturePageHtml({ ...page, caption: '' }).includes('<details'));
});
