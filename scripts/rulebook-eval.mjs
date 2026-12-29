// How reliably does the AI read the circumstances of a rulebook (docs/dev/AI.md "Rulebooks")? Asks the configured Azure
// OpenAI deployment with the made-up cases of test/rulebooks/*.mjs, exactly the messages the app sends, and says which
// verdicts come out wrong because of it, what it read differently from a person, and what it cost. No database, no real data. Costs a few centimes, so it is run by hand:
//   node scripts/with-env.mjs dev node --conditions=source scripts/rulebook-eval.mjs [--country AT] [--book maternity] [--runs 3] [--held-out] [--case text] [--json file]
import { writeFileSync } from 'node:fs';
import OpenAI from 'openai';
import { azureOpenAiConfig } from '../apps/api/src/ai-client.ts';
import { rulebooks } from '../packages/shared/src/country/index.ts';
import { RULEBOOK_MAX_TOKENS, circumstanceMessages, parseCircumstances, rulebookFacts, rulebookVerdicts } from '../packages/shared/src/rulebook.ts';
import * as young from '../test/rulebooks/young-workers.mjs';
import * as maternity from '../test/rulebooks/maternity.mjs';
import * as youngAt from '../test/rulebooks/young-workers-at.mjs';
import * as maternityAt from '../test/rulebooks/maternity-at.mjs';
import * as youngDe from '../test/rulebooks/young-workers-de.mjs';
import * as maternityDe from '../test/rulebooks/maternity-de.mjs';

const arg = (name, fallback) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : fallback);
const country = arg('country', 'CH');
const wantedBook = arg('book', 'young') === 'maternity' ? 'maternity' : 'youngWorkers';
const cases = { CH: { youngWorkers: young, maternity }, AT: { youngWorkers: youngAt, maternity: maternityAt }, DE: { youngWorkers: youngDe, maternity: maternityDe } }[country][wantedBook];
const book = rulebooks(country).find((b) => b.key === wantedBook);
const { CASES, HELD_OUT, MONTH } = cases;
const { mistakes, sessionsOf } = young;
const monthOf = (c) => (c.month?.from ?? MONTH.from).slice(0, 7);
const config = azureOpenAiConfig();
if (!config) throw new Error('AZURE_OPENAI_ENDPOINT, _KEY and _DEPLOYMENT are not set');
const price = { input: Number(process.env.AZURE_OPENAI_CHF_PER_1M_INPUT) || 0, output: Number(process.env.AZURE_OPENAI_CHF_PER_1M_OUTPUT) || 0 };
const reasoning = process.env.AZURE_OPENAI_REASONING?.trim();
const client = new OpenAI({ apiKey: config.key, baseURL: config.baseURL, defaultHeaders: { 'api-key': config.key }, maxRetries: 6, timeout: 180_000 });

const wanted = arg('case', '');
const all = process.argv.includes('--held-out') ? HELD_OUT : CASES;
const jobs = Array.from({ length: Number(arg('runs', '1')) }, (_, run) => all.filter((c) => c.name.includes(wanted)).map((c) => ({ c, run }))).flat();
const results = [];
let chf = 0;
async function worker() {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const { c, run } = job;
    const facts = rulebookFacts(book, sessionsOf(c), { ...MONTH, ...c.month, birthDate: c.birthDate ?? null });
    if (!c.context) {
      // Nothing written, nothing to read: the app asks no AI either.
      results.push({ name: c.name, run, wrong: mistakes(c, rulebookVerdicts(book, facts, {})), other: [], seconds: 0, asked: false });
      continue;
    }
    const started = Date.now();
    let wrong;
    let other = [];
    try {
      const done = await client.chat.completions.create({
        model: config.deployment, max_completion_tokens: RULEBOOK_MAX_TOKENS * (reasoning ? 3 : 1), ...(reasoning ? { reasoning_effort: reasoning } : {}),
        messages: circumstanceMessages(book, c.context, monthOf(c)), response_format: { type: 'json_object' },
      });
      chf += ((done.usage?.prompt_tokens ?? 0) * price.input + (done.usage?.completion_tokens ?? 0) * price.output) / 1e6;
      const known = parseCircumstances(done.choices[0]?.message?.content, book, c.context, monthOf(c));
      wrong = mistakes(c, rulebookVerdicts(book, facts, known));
      if (!c.known) other = [Object.entries(known).map(([key, k]) => `${key}=${JSON.stringify(k.value)}`).join(' ')];
      else other = book.circumstances.filter(({ key }) => JSON.stringify(known[key]?.value) !== JSON.stringify(c.known[key]))
        .map(({ key }) => `${key}: ${JSON.stringify(known[key]?.value)} instead of ${JSON.stringify(c.known[key])} (${known[key]?.quote ?? ''})`);
    } catch (error) {
      // As in the app: without an answer nothing is known.
      wrong = mistakes(c, rulebookVerdicts(book, facts, {}));
      other = [`failed: ${error.message.slice(0, 90)}`];
    }
    results.push({ name: c.name, run, wrong, other, seconds: (Date.now() - started) / 1000, asked: true });
  }
}
await Promise.all(Array.from({ length: 10 }, worker));

results.sort((a, b) => a.name.localeCompare(b.name) || a.run - b.run);
for (const r of results.filter((x) => x.wrong.length)) console.log(`WRONG  ${r.name}\n${r.wrong.map((w) => `       ${w}`).join('\n')}`);
for (const r of results.filter((x) => x.other.length)) console.log(`read   ${r.name}\n${r.other.map((w) => `       ${w}`).join('\n')}`);
const asked = results.filter((r) => r.asked);
const right = asked.filter((r) => !r.wrong.length).length;
const seconds = asked.map((r) => r.seconds).sort((a, b) => a - b);
console.log(`${right} of ${asked.length} cases with an AI answer right in every rule (${results.length - asked.length} without text, ${results.filter((r) => !r.asked && r.wrong.length).length} of them wrong); CHF ${chf.toFixed(4)} in all, ${(chf / (asked.length || 1)).toFixed(4)} an answer; ${seconds[Math.floor(seconds.length / 2)]?.toFixed(1)} s (median)`);
if (arg('json')) writeFileSync(arg('json'), JSON.stringify(results, null, 1));
