import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { emailVerifyOff } from '../../apps/api/src/auth.controller';

// EMAIL_VERIFY=off (test and demo, whose mail goes to Mailpit): addresses are not proven by a link. Only the exact
// word turns it off; anything else (unset, typos) keeps the proof.
test('emailVerifyOff: only "off" turns the address proof off', () => {
  const before = process.env.EMAIL_VERIFY;
  try {
    for (const [value, off] of [['off', true], [' OFF ', true], ['', false], ['on', false], ['of', false], [undefined, false]] as const) {
      if (value === undefined) delete process.env.EMAIL_VERIFY;
      else process.env.EMAIL_VERIFY = value;
      assert.equal(emailVerifyOff(), off, String(value));
    }
  } finally {
    if (before === undefined) delete process.env.EMAIL_VERIFY;
    else process.env.EMAIL_VERIFY = before;
  }
});
