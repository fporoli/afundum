import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { SupportController } from '../../apps/api/src/support.controller';
import {
  cleanSupportText, cleanSupportToken, firstName, hashSupportToken, operatorNoticeTitle, supportLang, supportReplyMail, supportToken,
  MAX_SUPPORT_MESSAGE, SUPPORT_CONVERSATIONS_PER_HOUR,
} from '../../apps/api/src/support.service';
import { SiteChatController } from '../../apps/api/src/site-chat.controller';

// Talking to a person: the website's chatbot and the app's assistant hand questions over to the operators, who answer
// on Super Admin -> Support (support.service.ts, support.controller.ts).

const ORG = '00000000-0000-4000-8000-00000000000c';
const OTHER_ORG = '00000000-0000-4000-8000-00000000000d';
const CONV = '0f8fad5b-d9cb-469f-a165-70867728950e';
const as = (sub: string) => ({ user: { kind: 'local' as const, sub }, headers: {} }) as any;

function sqlText(query: any): string {
  return (query.queryChunks ?? []).map((c: any) => (Array.isArray(c?.value) ? c.value.join('') : '?')).join('');
}

test('the visitor\'s token: random, checked by its form, stored only as its hash', () => {
  const a = supportToken();
  const b = supportToken();
  assert.notEqual(a.token, b.token);
  assert.equal(cleanSupportToken(a.token), a.token);
  assert.equal(a.hash, hashSupportToken(a.token));
  assert.notEqual(a.hash, a.token);
  assert.equal(cleanSupportToken('short'), null);
  assert.equal(cleanSupportToken(`${a.token.slice(0, 31)}!`), null);
  assert.equal(cleanSupportToken(42), null);
});

test('messages are trimmed and cut, languages fall back to German, the signature is the first name', () => {
  assert.equal(cleanSupportText('  Hallo\r\nWelt  '), 'Hallo\nWelt');
  assert.equal(cleanSupportText('   '), null);
  assert.equal(cleanSupportText(5), null);
  assert.equal(cleanSupportText('x'.repeat(MAX_SUPPORT_MESSAGE + 10))!.length, MAX_SUPPORT_MESSAGE);
  assert.equal(supportLang('fr-CH'), 'fr');
  assert.equal(supportLang('es'), 'de');
  assert.equal(firstName('  Fabio Poroli '), 'Fabio');
  assert.equal(firstName(''), null);
  assert.equal(operatorNoticeTitle('de', 'website', true), 'Support: neue Frage über den Website-Chat');
  assert.equal(operatorNoticeTitle('en', 'assistant', false), 'Support: new message');
});

test('the answer by mail: in the person\'s language, Reply-To the operators, the website\'s says to reply by mail', () => {
  const web = supportReplyMail({ channel: 'website', name: 'Anna\nMuster', email: 'anna@example.ch', lang: 'de' }, 'Gerne!', 'Fabio', 'Offerte?', 'info@afundum.com');
  assert.equal(web.to, 'anna@example.ch');
  assert.equal(web.replyTo, 'info@afundum.com');
  assert.equal(web.subject, 'Antwort von afundum');
  assert.match(web.text, /^Grüezi Anna Muster,\n\nGerne!\n\nFabio, afundum/);
  assert.match(web.text, /Antworten Sie einfach auf diese E-Mail/);
  assert.match(web.text, /--- Ihre Nachricht ---\nOfferte\?/);
  const app = supportReplyMail({ channel: 'assistant', name: 'Luc', email: 'luc@example.ch', lang: 'fr' }, 'Oui.', null, null, 'info@afundum.com');
  assert.equal(app.subject, 'Réponse d’afundum');
  assert.match(app.text, /l’assistant d’afundum/);
  assert.doesNotMatch(app.text, /---/);
});

function setup(opts: { members?: string[]; operators?: string[]; started?: number; conversation?: Record<string, unknown> | null } = {}) {
  const members = opts.members ?? ['u1', 'u2'];
  const operators = opts.operators ?? ['op'];
  const db = {
    execute: async (q: any) => {
      const text = sqlText(q);
      const values = q.queryChunks.filter((c: any) => typeof c === 'string');
      if (text.includes('is_operator')) return { rows: [{ is_operator: operators.some((o) => values.includes(o)) }] };
      if (text.includes('FROM organization_memberships m')) {
        return { rows: values.includes(ORG) && members.some((m) => values.includes(m)) ? [{ name: 'member' }] : [] };
      }
      return { rows: [] };
    },
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ name: 'Ueli Muster', email: 'ueli@acme.com', locale: 'de' }] }) }) }),
  };
  const calls: { method: string; args: unknown[] }[] = [];
  const conversation = opts.conversation === undefined ? { id: CONV, user_id: 'u1', organization_id: ORG } : opts.conversation;
  const support = {
    start: async (...args: unknown[]) => { calls.push({ method: 'start', args }); return { id: CONV, token: null }; },
    startedLastHour: async () => opts.started ?? 0,
    conversation: async () => conversation,
    requesterWrites: async (...args: unknown[]) => { calls.push({ method: 'requesterWrites', args }); return 'ok'; },
    operatorReplies: async (...args: unknown[]) => { calls.push({ method: 'operatorReplies', args }); return true; },
    setStatus: async (...args: unknown[]) => { calls.push({ method: 'setStatus', args }); return true; },
    list: async () => [],
    mine: async () => [],
    messages: async () => new Map(),
    touchRequester: async () => {},
    markOperatorRead: async () => {},
  };
  return { api: new SupportController({ getDb: () => db } as any, support as any), calls };
}

test('the assistant asks as the signed-in person, only in an organization they belong to, with a limit per hour', async () => {
  const { api, calls } = setup();
  assert.deepEqual(await api.start({ orgId: ORG, message: 'Wie exportiere ich Lohndaten?' }, as('stranger')), { ok: false, error: 'forbidden' });
  assert.deepEqual(await api.start({ orgId: OTHER_ORG, message: 'Hallo' }, as('u1')), { ok: false, error: 'forbidden' });
  assert.deepEqual(await api.start({ orgId: ORG, message: ' ' }, as('u1')), { ok: false, error: 'invalid-message' });
  assert.deepEqual(await api.start({ orgId: ORG, message: 'Wie exportiere ich Lohndaten?' }, as('u1')), { ok: true, id: CONV });
  const input = calls[0].args[0] as Record<string, unknown>;
  // Name and address from the account, never from the body; no conversation with the assistant goes with it.
  assert.deepEqual([input.channel, input.name, input.email, input.userId, input.orgId, input.transcript], ['assistant', 'Ueli Muster', 'ueli@acme.com', 'u1', ORG, undefined]);
  const limited = setup({ started: SUPPORT_CONVERSATIONS_PER_HOUR });
  assert.deepEqual(await limited.api.start({ orgId: ORG, message: 'Noch eine Frage' }, as('u1')), { ok: false, error: 'rate-limited' });
});

test('a person writes only into their own conversation, in the organization it belongs to', async () => {
  const { api, calls } = setup();
  assert.deepEqual(await api.write(CONV, { orgId: ORG, body: 'Danke!' }, as('u2')), { ok: false, error: 'not-found' });
  assert.deepEqual(await api.write('not-a-uuid', { orgId: ORG, body: 'Danke!' }, as('u1')), { ok: false, error: 'not-found' });
  assert.deepEqual(await api.read(CONV, { orgId: ORG }, as('u2')), { ok: false, error: 'not-found' });
  assert.equal(calls.length, 0);
  assert.deepEqual(await api.write(CONV, { orgId: ORG, body: 'Danke!' }, as('u1')), { ok: true });
  assert.deepEqual(calls[0], { method: 'requesterWrites', args: [CONV, 'Danke!'] });
});

test('only operators list, read, answer and close conversations', async () => {
  const { api, calls } = setup();
  assert.deepEqual(await api.list(as('u1')), { ok: false, error: 'forbidden', conversations: [] });
  assert.deepEqual(await api.thread(CONV, as('u1')), { ok: false, error: 'forbidden' });
  assert.deepEqual(await api.reply(CONV, { body: 'Hallo' }, as('u1')), { ok: false, error: 'forbidden' });
  assert.deepEqual(await api.status(CONV, { status: 'closed' }, as('u1')), { ok: false, error: 'forbidden' });
  assert.equal(calls.length, 0);
  assert.deepEqual(await api.list(as('op')), { ok: true, conversations: [] });
  assert.deepEqual(await api.reply(CONV, { body: '  ' }, as('op')), { ok: false, error: 'invalid-message' });
  assert.deepEqual(await api.reply(CONV, { body: 'Gerne helfe ich.' }, as('op')), { ok: true });
  assert.deepEqual(calls[0], { method: 'operatorReplies', args: [CONV, 'op', 'Gerne helfe ich.'] });
  assert.deepEqual(await api.status(CONV, { status: 'gone' }, as('op')), { ok: false, error: 'invalid-status' });
  assert.deepEqual(await api.status(CONV, { status: 'closed' }, as('op')), { ok: true });
});

test('the website\'s hand-over keeps a conversation and gives the chat its token; the chat asks with it', async () => {
  const budget = { orgMonthlyLimitChf: async () => 10, reserve: async () => 'u', finish: async () => {} };
  const started: Record<string, unknown>[] = [];
  const written: string[] = [];
  const support = {
    start: async (input: Record<string, unknown>) => { started.push(input); return { id: CONV, token: 'T'.repeat(32) }; },
    byToken: async (token: string) => (token === 'T'.repeat(32) ? { id: CONV, status: 'open' } : null),
    touchRequester: async () => {},
    messages: async () => new Map([[CONV, [{ id: 'm1', author: 'operator', body: 'Gerne!', at: '2026-11-29T10:00:00Z', by: 'Fabio' }]]]),
    requesterWrites: async (_id: string, body: string) => { written.push(body); return 'ok'; },
  };
  const c = new SiteChatController(budget as never, support as never);
  const mails: { text: string }[] = [];
  const pushes: unknown[] = [];
  c.send = async (m) => { mails.push(m); };
  c.push = async (p) => { pushes.push(p); return true; };
  const req = { headers: { origin: 'https://afundum.com' }, ip: '1.2.3.4', socket: {} } as never;
  process.env.CONTACT_SITE_ORIGINS = 'https://afundum.com';
  const answer = await c.handover({ lang: 'de', name: 'Anna', email: 'anna@example.ch', message: 'Offerte bitte', messages: [{ role: 'user', content: 'Preis?' }] }, req);
  assert.deepEqual(answer, { ok: true, token: 'T'.repeat(32) });
  assert.deepEqual([started[0].channel, started[0].name, started[0].transcript], ['website', 'Anna', [{ role: 'user', content: 'Preis?' }]]);
  assert.match(mails[0].text, /#\/super-admin\/support\?id=0f8fad5b/);
  // SupportService pushes for a kept conversation; the controller does not push twice.
  assert.equal(pushes.length, 0);
  assert.deepEqual(await c.conversation({ token: 'x'.repeat(32) }, req), { ok: false, error: 'not-found' });
  assert.deepEqual(await c.conversation({ token: 'T'.repeat(32) }, req), {
    ok: true, status: 'open', messages: [{ id: 'm1', author: 'operator', body: 'Gerne!', at: '2026-11-29T10:00:00Z', by: 'Fabio' }],
  });
  assert.deepEqual(await c.write({ token: 'T'.repeat(32), body: 'Danke' }, req), { ok: true });
  assert.deepEqual(written, ['Danke']);
  const foreign = { headers: { origin: 'https://evil.example' }, ip: '1.2.3.4', socket: {} } as never;
  assert.deepEqual(await c.conversation({ token: 'T'.repeat(32) }, foreign), { ok: false, error: 'forbidden' });
});
