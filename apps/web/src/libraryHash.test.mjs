import { test } from 'node:test';
import assert from 'node:assert/strict';
import { libraryPublicUrl, parseLibraryHash } from './libraryHash.ts';

test('a public library link names the organization; the page inside the app does not', () => {
  assert.deepEqual(parseLibraryHash('#/library/social'), { slug: 'social' });
  assert.deepEqual(parseLibraryHash('#/library/FC-Muster/'), { slug: 'fc-muster' });
  assert.equal(parseLibraryHash('#/library'), null);
  assert.equal(parseLibraryHash('#/library/'), null);
  assert.equal(parseLibraryHash('#/library/a/b'), null);
  assert.equal(parseLibraryHash('#/library/..'), null);
  assert.equal(parseLibraryHash('#/news'), null);
});

test('the public link is on the app\'s address', () => {
  assert.equal(libraryPublicUrl({ origin: 'https://app.example.ch', pathname: '/' }, 'social'), 'https://app.example.ch/#/library/social');
});
