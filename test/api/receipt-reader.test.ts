import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildReceiptMessages, isHeic, parseReceiptAnswer, receiptImageMime } from '../../apps/api/src/receipt-reader';
import { ReceiptReaderService } from '../../apps/api/src/receipt-reader.service';

// Receipt reading (receipt-reader.ts), the modules' (the expense form, a club's outlays).

test('receipt formats are told by their bytes', () => {
  assert.equal(receiptImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'image/jpeg');
  assert.equal(receiptImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), 'image/png');
  assert.equal(receiptImageMime(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
  assert.equal(receiptImageMime(Buffer.from('%PDF-1.7')), null);
  assert.equal(isHeic(Buffer.from('\0\0\0\x18ftypheic\0\0')), true);
  assert.equal(isHeic(Buffer.from('\0\0\0\x18ftypM4A \0\0')), false);
});

test('receipt messages: category list, then the image or the PDF text', () => {
  const m = buildReceiptMessages({ imageDataUrl: 'data:image/jpeg;base64,AAAA' }, { meals: 'Verpflegung' });
  assert.equal(m[0].role, 'system');
  assert.match(m[0].content, /Rate nicht/);
  const parts = m[1].content;
  assert.deepEqual(parts[0], { type: 'text', text: 'Kategorien (Schlüssel: Bezeichnung):\nmeals: Verpflegung' });
  assert.deepEqual(parts[1], { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA', detail: 'high' } });
  assert.equal(buildReceiptMessages({ text: 'Total 12.00' }, {})[1].content[1].type, 'text');
  assert.match(buildReceiptMessages({ text: 'Total 12.00' }, {})[1].content[0].text, /category ist immer null/, 'no list: no category');
});

test('receipt answer: only plainly valid values are taken, the rest stays empty', () => {
  const keys = ['meals', 'travel'];
  assert.deepEqual(parseReceiptAnswer('{"date":"2026-11-14","amount":"1\'234,50","currency":"chf","merchant":" Bahnhofbuffet Olten ","category":"meals","vatRate":"8,1 %","description":"  Mittagessen   Bahnhofbuffet Olten "}', keys, '2026-11-19'),
    { expenseDate: '2026-11-14', originalValue: 1234.5, originalCurrency: 'CHF', merchant: 'Bahnhofbuffet Olten', category: 'meals', vatRate: 8.1, description: 'Mittagessen Bahnhofbuffet Olten' });
  assert.deepEqual(parseReceiptAnswer('```json\n{"date":"2027-01-01","amount":12,"currency":"Fr.","category":"hotel"}\n```', keys, '2026-11-19'),
    { expenseDate: null, originalValue: 12, originalCurrency: null, merchant: null, category: null, vatRate: null, description: null }, 'future date, odd currency and unknown category dropped');
  assert.equal(parseReceiptAnswer('{"date":"2026-11-14","amount":12,"vatRate":77}', keys, '2026-11-19').vatRate, null, 'no rate of 77 %');
  assert.throws(() => parseReceiptAnswer('no json', keys, '2026-11-19'), /receipt-unreadable/);
  assert.throws(() => parseReceiptAnswer('{"date":null,"amount":null}', keys, '2026-11-19'), /receipt-unreadable/);
});

test('receipt scan: unreadable formats are refused before anything is reserved or sent', async () => {
  const saved = { ...process.env };
  Object.assign(process.env, {
    AI_MONTHLY_BUDGET_CHF: '5', AZURE_TRANSCRIBE_CHF_PER_HOUR: '1', AZURE_OPENAI_CHF_PER_1M_INPUT: '0.5', AZURE_OPENAI_CHF_PER_1M_OUTPUT: '2',
    AZURE_OPENAI_ENDPOINT: 'https://apensum-openai-ch.openai.azure.com', AZURE_OPENAI_KEY: 'k', AZURE_OPENAI_DEPLOYMENT: 'gpt-4.1-mini',
  });
  delete process.env.AI_AZURE_ENABLED;
  try {
    let reserved = 0;
    const service = new ReceiptReaderService({ reserve: async () => { reserved++; return 'x'; }, orgMonthlyLimitChf: async () => 10 } as never);
    assert.equal(service.available(), true);
    await assert.rejects(service.scan('o', 'u', Buffer.from('\0\0\0\x18ftypheic\0\0'), {}, '2026-11-19'), /receipt-heic/);
    await assert.rejects(service.scan('o', null, Buffer.from('plain text'), {}, '2026-11-19'), /receipt-format/);
    assert.equal(reserved, 0);
    process.env.AI_AZURE_ENABLED = 'false';
    assert.equal(service.available(), false);
    await assert.rejects(service.scan('o', 'u', Buffer.from([0xff, 0xd8, 0xff]), {}, '2026-11-19'), /ai-provider-not-configured/);
  } finally {
    process.env = saved;
  }
});
