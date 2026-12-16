import { test } from 'node:test';
import assert from 'node:assert/strict';
import { embedCode } from './embedSnippet.ts';

test('the embed code: an iframe over the whole width, its address and title escaped', () => {
  const code = embedCode('https://fc.example.ch/_embed/signup/1?a=1&b="x"', 'Anmeldung: <Grill>', 900);
  assert.equal(code, '<iframe src="https://fc.example.ch/_embed/signup/1?a=1&amp;b=&quot;x&quot;" title="Anmeldung: &lt;Grill>" style="width:100%;height:900px;border:0" loading="lazy"></iframe>');
});
