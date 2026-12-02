// Plays the website's story "Vom Auftrag zur Rechnung" through the app, in each of the site's four languages, and
// takes its pictures (story-<shot>-<lang>.jpg in apps/site/media, not in git; the page: src/pages.mjs STORY).
// A KESB assessor's case from the order to the archived case: the owner sets things up, the assessor uploads the
// school report and the interview, the AI drafts the assessment with evidence, she records time and expenses, her
// manager approves the expenses, completing the case opens the flow "Kundenrechnung", she prepares the invoice,
// Finance issues and sends it, the client gets mail and PDF, the case is archived, the owner sees it on the client.
//
//   npm run local:up                                   # the local stack (Docker): web :3002, API :8002, Mailpit :8026
//   npm run site:story [-- de fr] [--no-reset] [--from <step>] [--to <step>] [--export]
//   (--export only turns the pictures already taken into the website's media)
//
// Before each language it resets the local database (local:resetdb: migrate + seed), so the story starts on the
// demo data as it is; --no-reset with --from continues a run. It uses the AI (Azure, local's own budget): a
// transcription, a summary and a draft per language. The texts it clicks come from the app's dictionaries.
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { REPO, ORG, LANGS, sleep, esc, appTexts, api, session, storyMonth, resetLocal, open as openAs, go, latestMail, mailPart, mailHtml, pdfPages } from './story-lib.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const MEDIA = join(ROOT, '..', 'media');
const OUT = join(ROOT, 'out', 'story');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1]; };
const noReset = args.includes('--no-reset') ? (args.splice(args.indexOf('--no-reset'), 1), true) : false;
const exportOnly = args.includes('--export') ? (args.splice(args.indexOf('--export'), 1), true) : false;
const FROM = flag('--from');
const TO = flag('--to');
const langs = args.length ? args : LANGS;

// The app's texts (the same dictionaries the app uses), so the story clicks the same labels in every language.
const TEXTS = await appTexts();

// ---------------------------------------------------------------------------------------------
// What the story says in each language: the client, the case, the work and the expenses.
const DATA = {
  de: {
    client: { name: 'KESB Musterstadt', street: 'Hauptstrasse', no: '12', zip: '8999', city: 'Musterstadt', mail: 'rechnungen@kesb-musterstadt.example', phone: '044 000 00 00', contact: 'Frau Sandra Beispiel', role: 'Behördenmitglied' },
    caseRef: 'KESB-MS-2026-031', caseTitle: 'Abklärung Erziehungsfähigkeit', subject: 'Lena Keller',
    interviewee: 'Frau Keller', docTitle: 'Schulbericht',
    template: { name: 'Gutachten Kindesschutz (Musterstadt)', description: 'Abklärung im Auftrag der KESB', sections: [
      ['auftrag', 'Auftrag und Fragestellung', 'Fasse den Auftrag der Behörde und die Fragen an die Gutachterin zusammen.'],
      ['grundlagen', 'Grundlagen', 'Nenne die Unterlagen und Gespräche, auf die sich das Gutachten stützt.'],
      ['befund', 'Befund', 'Beschreibe die Situation des Kindes in Schule und Familie, nur aus den Akten und Gesprächen.'],
      ['beurteilung', 'Beurteilung', 'Würdige die Befunde fachlich: Was belastet das Kind, was stützt es?'],
      ['empfehlung', 'Empfehlung', 'Formuliere konkrete, umsetzbare Empfehlungen an die Behörde.'],
    ] },
    question: 'Wie verlässlich hält der Vater die Abholzeiten ein?',
    time: [['04', '3h', 'Aktenstudium'], ['11', '2h', 'Gespräch mit der Mutter'], ['13', '2h 30m', 'Hausbesuch'], ['20', '6h', 'Gutachten verfassen']],
    expenses: [
      { day: '13', amount: '46.80', text: 'Bahnbillett Zürich–Musterstadt retour (Hausbesuch)', receipt: ['Bahnreise', [['Zürich HB – Musterstadt', ''], ['retour, 2. Klasse', '46.80']], 'Beispielquittung', 'MWST inkl. · Vielen Dank'] },
      { day: '13', amount: '9.00', text: 'Parkgebühr Hausbesuch', receipt: ['Parkhaus Zentrum', [['Parkieren 14:05–17:10', '9.00']], 'Beispielquittung', 'MWST inkl. · Vielen Dank'] },
    ],
  },
  fr: {
    client: { name: 'APEA Littoral', street: 'Rue du Musée', no: '3', zip: '2000', city: 'Neuchâtel', mail: 'factures@apea-littoral.example', phone: '032 000 00 00', contact: 'Madame Nathalie Exemple', role: 'Membre de l’autorité' },
    caseRef: 'APEA-LI-2026-031', caseTitle: 'Évaluation des compétences parentales', subject: 'Léa Favre',
    interviewee: 'Madame Favre', docTitle: 'Rapport scolaire',
    template: { name: 'Expertise protection de l’enfant (Littoral)', description: 'Évaluation sur mandat de l’APEA', sections: [
      ['mandat', 'Mandat et questions', 'Résume le mandat de l’autorité et les questions posées à l’experte.'],
      ['bases', 'Bases', 'Cite les documents et entretiens sur lesquels repose l’expertise.'],
      ['constats', 'Constats', 'Décris la situation de l’enfant à l’école et en famille, uniquement d’après le dossier et les entretiens.'],
      ['appreciation', 'Appréciation', 'Apprécie les constats d’un point de vue professionnel : qu’est-ce qui pèse sur l’enfant, qu’est-ce qui le soutient ?'],
      ['recommandation', 'Recommandations', 'Formule des recommandations concrètes et applicables à l’autorité.'],
    ] },
    question: 'Le père respecte-t-il de manière fiable les heures de prise en charge ?',
    time: [['04', '3h', 'Étude du dossier'], ['11', '2h', 'Entretien avec la mère'], ['13', '2h 30m', 'Visite à domicile'], ['20', '6h', 'Rédaction de l’expertise']],
    expenses: [
      { day: '13', amount: '38.40', text: 'Billet de train Lausanne–Neuchâtel aller-retour (visite à domicile)', receipt: ['Voyage en train', [['Lausanne – Neuchâtel', ''], ['aller-retour, 2e classe', '38.40']], 'Quittance d’exemple', 'TVA incl. · Merci'] },
      { day: '13', amount: '7.50', text: 'Parking visite à domicile', receipt: ['Parking du Port', [['Stationnement 14:05–17:10', '7.50']], 'Quittance d’exemple', 'TVA incl. · Merci'] },
    ],
  },
  it: {
    client: { name: 'ARP Lugano', street: 'Via Pretorio', no: '7', zip: '6900', city: 'Lugano', mail: 'fatture@arp-lugano.example', phone: '091 000 00 00', contact: 'Signora Laura Esempio', role: 'Membro dell’autorità' },
    caseRef: 'ARP-LU-2026-031', caseTitle: 'Valutazione delle competenze genitoriali', subject: 'Giulia Bernasconi',
    interviewee: 'Signora Bernasconi', docTitle: 'Rapporto scolastico',
    template: { name: 'Perizia protezione del minore (Lugano)', description: 'Valutazione su mandato dell’ARP', sections: [
      ['mandato', 'Mandato e quesiti', 'Riassumi il mandato dell’autorità e i quesiti posti alla perita.'],
      ['basi', 'Basi', 'Elenca i documenti e i colloqui su cui si fonda la perizia.'],
      ['reperti', 'Reperti', 'Descrivi la situazione della bambina a scuola e in famiglia, solo dagli atti e dai colloqui.'],
      ['valutazione', 'Valutazione', 'Valuta i reperti dal punto di vista professionale: cosa pesa sulla bambina, cosa la sostiene?'],
      ['raccomandazioni', 'Raccomandazioni', 'Formula raccomandazioni concrete e attuabili all’autorità.'],
    ] },
    question: 'Il padre rispetta in modo affidabile gli orari di presa a carico?',
    time: [['04', '3h', 'Studio degli atti'], ['11', '2h', 'Colloquio con la madre'], ['13', '2h 30m', 'Visita a domicilio'], ['20', '6h', 'Stesura della perizia']],
    expenses: [
      { day: '13', amount: '24.60', text: 'Biglietto del treno Bellinzona–Lugano andata e ritorno (visita a domicilio)', receipt: ['Viaggio in treno', [['Bellinzona – Lugano', ''], ['andata e ritorno, 2a classe', '24.60']], 'Ricevuta d’esempio', 'IVA incl. · Grazie'] },
      { day: '13', amount: '8.00', text: 'Parcheggio visita a domicilio', receipt: ['Autosilo Centro', [['Sosta 14:05–17:10', '8.00']], 'Ricevuta d’esempio', 'IVA incl. · Grazie'] },
    ],
  },
  en: {
    client: { name: 'KESB Bern-Mittelland', street: 'Hauptstrasse', no: '12', zip: '3000', city: 'Bern', mail: 'invoices@kesb-bern.example', phone: '031 000 00 00', contact: 'Ms Sandra Example', role: 'Authority member' },
    caseRef: 'KESB-BM-2026-031', caseTitle: 'Assessment of parenting capacity', subject: 'Emma Keller',
    interviewee: 'Mrs Keller', docTitle: 'School report',
    template: { name: 'Child protection assessment (Bern)', description: 'Assessment on behalf of the KESB', sections: [
      ['mandate', 'Mandate and questions', 'Summarise the authority’s mandate and the questions put to the assessor.'],
      ['sources', 'Sources', 'List the documents and interviews the assessment is based on.'],
      ['findings', 'Findings', 'Describe the child’s situation at school and at home, only from the file and the interviews.'],
      ['evaluation', 'Evaluation', 'Evaluate the findings professionally: what weighs on the child, what supports her?'],
      ['recommendations', 'Recommendations', 'Make concrete, workable recommendations to the authority.'],
    ] },
    question: 'How reliably does the father keep to the pick-up times?',
    time: [['04', '3h', 'Reading the file'], ['11', '2h', 'Interview with the mother'], ['13', '2h 30m', 'Home visit'], ['20', '6h', 'Writing the assessment']],
    expenses: [
      { day: '13', amount: '46.80', text: 'Train ticket Zurich–Bern return (home visit)', receipt: ['Train journey', [['Zürich HB – Bern', ''], ['return, 2nd class', '46.80']], 'Sample receipt', 'VAT incl. · Thank you'] },
      { day: '13', amount: '9.00', text: 'Parking home visit', receipt: ['Parking Centre', [['Parking 14:05–17:10', '9.00']], 'Sample receipt', 'VAT incl. · Thank you'] },
    ],
  },
};

/** Receipts as pictures to attach to the expenses. */
async function makeReceipts(browser, lang) {
  const page = await browser.newPage({ viewport: { width: 420, height: 520 } });
  const files = [];
  for (const [i, e] of DATA[lang].expenses.entries()) {
    const [title, lines, kind, footer] = e.receipt;
    const date = `${e.day}.${storyMonth().slice(5)}.${storyMonth().slice(0, 4)}`;
    await page.setContent(`<html><body style="font-family:Courier New,monospace;padding:24px;background:#fff">
<div style="border:1px dashed #999;padding:18px"><div style="font-weight:bold;font-size:18px">${title}</div><div>${kind}</div><hr>
<div>${date}</div>${lines.map(([a, b]) => `<div style="display:flex;justify-content:space-between"><span>${a}</span><span>${b}</span></div>`).join('')}
<hr><div style="display:flex;justify-content:space-between;font-weight:bold"><span>TOTAL CHF</span><span>${e.amount}</span></div>
<div style="margin-top:14px;font-size:12px">${footer}</div></div></body></html>`);
    const file = join(OUT, `receipt-${lang}-${i}.png`);
    await page.screenshot({ path: file });
    files.push(file);
  }
  await page.close();
  return files;
}

const open = (browser, user, lang) => openAs(browser, user, lang);

// ---------------------------------------------------------------------------------------------
/** One language's run: the steps in order, each with its pictures. */
async function run(browser, lang) {
  const T = TEXTS[lang];
  const L = (key) => { const v = T[key]; if (v === undefined) throw new Error(`no text ${key} (${lang})`); return v; };
  /** A label as a whole-text pattern (a required field's label ends in " *"). */
  const exact = (key) => new RegExp(`^${esc(L(key))}[\\s\\u2009\\u00a0]*\\*?$`);
  const D = DATA[lang];
  const month = storyMonth();
  const day = (d) => `${d}.${month.slice(5)}.${month.slice(0, 4)}`;
  const shots = [];
  const shot = async (page, name, opts = {}) => {
    await page.mouse.move(5, 5);
    await sleep(opts.wait ?? 600);
    const file = join(OUT, `${name}-${lang}.png`);
    await (opts.locator ?? page).screenshot({ path: file, ...(opts.fullPage ? { fullPage: true } : {}) });
    shots.push(name);
    console.log(`  shot ${name}`);
  };
  const as = async (user, fn) => {
    const { context, page, token } = await open(browser, user, lang);
    try { return await fn(page, token); } finally { await context.close(); }
  };
  const unlockCases = async (page, user) => {
    await go(page, '#/cases');
    const unlock = page.getByRole('button', { name: L('cases.keys.unlock'), exact: true });
    if (await unlock.count()) {
      await unlock.first().click();
      const d = page.getByRole('dialog');
      await d.locator('input[type=password]').first().waitFor({ timeout: 8000 }).catch(async () => { await debug(page, 'unlock'); });
      await d.locator('input[type=password]').first().fill(`${user}-cases-demo`);
      await d.getByRole('button').last().click();
      await d.waitFor({ state: 'detached' });
      await sleep(1500);
    }
  };
  const openCase = async (page) => {
    await unlockCases(page, 'marta');
    await page.getByText(D.caseRef).first().click();
    await sleep(2500);
  };
  const receipts = await makeReceipts(browser, lang);
  /** Waits until a text field has text (the AI's answers take a while). */
  const filled = async (field, timeout) => {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      if ((await field.inputValue().catch(() => '')).trim()) return;
      await sleep(1000);
    }
    throw new Error('timed out waiting for text');
  };
  const assertChecked = async (box) => {
    for (let i = 0; i < 20; i++) { if (await box.isChecked()) return; await sleep(500); }
    throw new Error('a checkbox did not stay checked');
  };
  const debug = async (page, name) => {
    if (!process.env.STORY_DEBUG) return;
    await page.screenshot({ path: join(OUT, `debug-${name}.png`) });
    const scope = (await page.getByRole('dialog').count()) ? page.getByRole('dialog').last() : page.locator('main');
    console.log(`  debug ${name}: buttons`, JSON.stringify(await scope.getByRole('button').allInnerTexts()));
    console.log(`  debug ${name}: labels`, JSON.stringify(await scope.locator('label').allInnerTexts()));
  };
  // An assessor's office calls its customers "Auftraggeber" (Billing -> Settings; the demo data says "Kunden").
  {
    const owner = await session('super');
    const r = await api(owner.token, 'PUT', `/organizations/${ORG}/customers-term`, { term: 'client' });
    if (!r.ok) throw new Error(`customers-term: ${r.error}`);
  }

  const STEPS = {
    // --- Setup ------------------------------------------------------------------------------
    trigger: () => as('super', async (page) => {
      await go(page, '#/admin/workflows');
      await page.getByRole('tab', { name: L('flowTriggers.tab') }).click();
      await page.getByRole('button', { name: L('flowTriggers.templates') }).click();
      await page.getByRole('menuitem', { name: { de: 'Kundenrechnung', fr: 'Facture client', it: 'Fattura cliente', en: 'Customer invoice' }[lang] }).click();
      await page.getByRole('dialog').waitFor();
      await shot(page, 'trigger');
      await page.getByRole('dialog').getByRole('button', { name: L('flowTriggers.create') }).click();
      await page.getByRole('dialog').waitFor({ state: 'detached' });
    }),
    client: () => as('super', async (page) => {
      await go(page, '#/customers');
      await page.getByRole('button', { name: L('customers.add.client') }).click();
      const d = page.getByRole('dialog');
      await d.getByLabel(exact('customers.name')).first().fill(D.client.name);
      await d.getByLabel(exact('customers.street')).fill(D.client.street);
      await d.getByLabel(exact('customers.houseNumber')).fill(D.client.no);
      await d.getByLabel(exact('customers.zip')).fill(D.client.zip);
      await d.getByLabel(exact('customers.city')).fill(D.client.city);
      await d.getByLabel(exact('customers.email')).fill(D.client.mail);
      await d.getByLabel(exact('customers.phone')).fill(D.client.phone);
      // The invoice and its mail go out in the story's language.
      await d.getByLabel(L('customers.language'), { exact: true }).click();
      await page.getByRole('option', { name: L(`customers.language.${lang}`), exact: true }).click();
      await d.getByRole('button', { name: L('customers.addContact') }).click();
      await d.getByLabel(exact('customers.contactName')).last().fill(D.client.contact);
      await d.getByLabel(exact('customers.contactRole')).last().fill(D.client.role);
      await shot(page, 'client');
      await d.getByRole('button', { name: L('common.save'), exact: true }).click();
      await d.waitFor({ state: 'detached' });
    }),
    template: () => as('super', async (page, token) => {
      // The organization's own template in the story's language (its sections typed here are what the picture
      // shows being edited); the owner allows the AI draft for it in the editor.
      const t = D.template;
      const list = await api(token, 'GET', `/organizations/${ORG}/assessment-templates`);
      const made = (list.templates ?? []).some((x) => x.name === t.name) ? { ok: true } : await api(token, 'POST', `/organizations/${ORG}/assessment-templates`, {
        name: t.name, domain: 'kesb', description: t.description,
        sections: t.sections.map(([key, title, promptGuidance], i) => ({ key, title, promptGuidance, isRequired: true, order: i + 1 })),
      });
      if (!made.ok) throw new Error(`template: ${JSON.stringify(made)}`);
      await go(page, '#/assessment-templates');
      const card = page.locator('.MuiCard-root, .MuiPaper-root').filter({ hasText: t.name }).last();
      await card.getByRole('button', { name: L('common.edit') }).click();
      const d = page.getByRole('dialog');
      await d.getByLabel(L('cases.templates.aiAllowed')).check();
      await shot(page, 'template');
      await d.getByRole('button', { name: L('common.save'), exact: true }).click();
      await d.waitFor({ state: 'detached' });
    }),
    // --- The case ---------------------------------------------------------------------------
    case: () => as('marta', async (page) => {
      await unlockCases(page, 'marta');
      await page.getByRole('button', { name: L('cases.newCase') }).first().click();
      const d = page.getByRole('dialog');
      await d.getByLabel(exact('cases.reference_number')).fill(D.caseRef);
      await d.getByLabel(exact('cases.caseTitle')).fill(D.caseTitle);
      await d.getByLabel(exact('cases.subject_name')).fill(D.subject);
      await d.getByLabel(L('cases.time.onCreate')).check();
      await sleep(1200);
      await d.getByLabel(exact('customers.customer.client')).click();
      await page.getByRole('option', { name: D.client.name }).click();
      await sleep(800);
      await shot(page, 'case');
      await d.getByRole('button', { name: L('common.create') }).click();
      await d.waitFor({ state: 'detached' });
      await sleep(2500);
      await shot(page, 'case-created');
    }),
    rate: () => as('fido', async (page) => {
      await go(page, '#/billing');
      await page.getByRole('tab', { name: L('billing.tab.projects') }).click();
      await sleep(1500);
      await page.locator('tr', { hasText: D.client.name }).first().locator('button').first().click();
      const d = page.getByRole('dialog');
      await d.getByLabel(L('billing.projects.rate'), { exact: true }).fill('180');
      await shot(page, 'rate');
      await d.getByRole('button', { name: L('common.save'), exact: true }).click();
      await d.waitFor({ state: 'detached' });
    }),
    // --- The material and the assessment ---------------------------------------------------
    documents: () => as('marta', async (page) => {
      await openCase(page);
      await page.getByRole('tab', { name: L('cases.tab.documents') }).click();
      await page.getByRole('button', { name: L('cases.documents.uploadEvidence') }).first().click();
      const d = page.getByRole('dialog');
      await d.getByRole('button', { name: L('testFile.use') }).click();
      await sleep(4000);
      await d.getByLabel(exact('cases.documents.docTitle')).fill(D.docTitle);
      await shot(page, 'document');
      await d.getByRole('button', { name: L('cases.documents.uploadSave') }).click();
      await d.waitFor({ state: 'detached', timeout: 60000 });
      await sleep(1500);
      await shot(page, 'documents');
    }),
    interview: () => as('marta', async (page) => {
      await openCase(page);
      await page.getByRole('tab', { name: L('cases.tab.interviews') }).click();
      await page.getByRole('button', { name: L('cases.interviews.addInterview') }).first().click();
      const d = page.getByRole('dialog');
      await d.getByLabel(exact('cases.interviews.intervieweeName')).fill(D.interviewee);
      await d.getByLabel(L('cases.interviews.role'), { exact: true }).click();
      await page.getByRole('option', { name: L('cases.interviewRole.relative') }).click();
      await d.getByRole('button', { name: L('testFile.use') }).click();
      await sleep(1500);
      await shot(page, 'interview');
      await d.getByRole('button', { name: L('cases.interviews.saveAndTranscribe') }).click();
      const field = (key) => page.getByRole('dialog').getByLabel(L(key), { exact: true });
      await filled(field('cases.interviews.transcriptText'), 120000);
      await page.getByRole('dialog').getByRole('button', { name: L('cases.interviews.generateSummary') }).click();
      await filled(field('cases.interviews.summary'), 120000);
      await shot(page, 'transcript');
      await page.getByRole('dialog').getByRole('button', { name: L('common.save'), exact: true }).click();
      await sleep(2500);
      await debug(page, 'interview-saved');
    }),
    assessment: () => as('marta', async (page) => {
      await openCase(page);
      await page.getByRole('tab', { name: L('cases.tab.assessments') }).click();
      await page.getByRole('button', { name: L('cases.assessments.newAssessment') }).first().click();
      const d = page.getByRole('dialog');
      await d.getByLabel(exact('cases.assessments.chooseTemplate')).click();
      await page.getByRole('option', { name: D.template.name }).first().click();
      await d.getByLabel(exact('cases.assessments.assessmentTitle')).fill(D.caseTitle);
      await d.getByLabel(L('cases.assessments.aiConsent')).check();
      await shot(page, 'assessment-new');
      await d.getByRole('button', { name: L('cases.assessments.startAiDraft') }).click();
      await d.waitFor({ state: 'detached', timeout: 240000 });
      await page.waitForFunction(() => [...document.querySelectorAll('main [role=button], main button')].some((b) => /^\[\d+\]$/.test(b.innerText.trim())), null, { timeout: 240000 });
      // The draft with its evidence is the assessment's once saved.
      const saved = page.waitForResponse((r) => /\/assessments\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH', { timeout: 60000 });
      await page.getByRole('button', { name: L('common.save'), exact: true }).first().click();
      await saved;
      await sleep(1000);
    }),
    review: () => as('marta', async (page) => {
      await openCase(page);
      await page.getByRole('tab', { name: L('cases.tab.assessments') }).click();
      const openers = page.getByRole('button', { name: L('cases.assessments.openEditor') });
      await openers.first().waitFor();
      await openers.last().click();
      await sleep(3000);
      // The AI draft: each fact with its evidence; a marker shows its quote in the material beside it.
      const section = (title) => page.locator('main h6').filter({ hasText: new RegExp(`^${esc(title)}$`) }).first()
        .locator('xpath=ancestor::div[contains(@class,"MuiPaper-root")][1]');
      await page.waitForFunction(() => [...document.querySelectorAll('main button, main [role=button]')].some((b) => /^\[\d+\]$/.test(b.innerText.trim())), null, { timeout: 90000 })
        .catch(async (e) => { await debug(page, 'waiting-markers'); console.log(await page.evaluate(() => [...document.querySelectorAll('button')].map((b) => JSON.stringify(b.innerText)).slice(0, 60).join(' '))); throw e; });
      await sleep(2000);
      // (Found by what they show; marked so the locator can reach them.)
      const count = await page.evaluate(() => {
        let n = 0;
        for (const b of document.querySelectorAll('main button, main [role=button]')) if (/^\[\d+\]$/.test(b.innerText.trim())) b.setAttribute('data-story-marker', String(n++));
        return n;
      });
      const markers = page.locator('[data-story-marker]');
      if (count < 1) throw new Error('the AI draft has no evidence markers');
      const pick = markers.nth(Math.min(count - 1, Math.floor(count / 2)));
      await pick.scrollIntoViewIfNeeded();
      await pick.click();
      await sleep(1500);
      await page.evaluate(() => window.scrollBy(0, -90));
      await shot(page, 'draft');
      // A question to the AI on the recommendation, answered from the file.
      const rec = section(D.template.sections[4][1]);
      await rec.scrollIntoViewIfNeeded();
      await rec.getByRole('button', { name: L('cases.assessments.questions.title') }).click();
      await page.getByPlaceholder(L('cases.assessments.questions.placeholder')).first().fill(D.question);
      await sleep(1000);
      const answer = rec.getByRole('button', { name: L('cases.assessments.questions.answer') });
      await answer.waitFor();
      await answer.click();
      await sleep(1500);
      await debug(page, 'questions-asked');
      await page.getByText(L('cases.assessments.questions.draft')).first().waitFor({ timeout: 180000 });
      await sleep(1000);
      await rec.scrollIntoViewIfNeeded();
      await shot(page, 'questions');
      await page.getByRole('button', { name: L('cases.assessments.sectionAppend') }).first().click();
      await sleep(800);
      // Final: the assessor's own work is done (Speichern).
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByRole('combobox').filter({ hasText: L('cases.assessmentStatus.draft') }).first().click();
      await page.getByRole('option', { name: L('cases.assessmentStatus.final') }).click();
      const saved = page.waitForResponse((r) => /\/assessments\/[^/]+$/.test(r.url()) && r.request().method() === 'PATCH', { timeout: 60000 });
      await page.getByRole('button', { name: L('common.save'), exact: true }).first().click();
      const res = await saved;
      if (!res.ok()) throw new Error(`saving the assessment: HTTP ${res.status()}`);
      await sleep(1500);
      await debug(page, 'assessment-final');
    }),


    // --- Time and expenses ------------------------------------------------------------------
    time: () => as('marta', async (page) => {
      for (const [n, [dd, dur, text]] of D.time.entries()) {
        await openCase(page);
        await page.getByRole('button', { name: L('cases.time.record') }).click();
        const d = page.getByRole('dialog').filter({ has: page.getByLabel(exact('time.description')) });
        await d.waitFor();
        await d.getByLabel(exact('time.date')).click();
        await page.keyboard.press('Meta+A');
        await page.keyboard.type(day(dd).replace(/\./g, ''));
        await d.getByLabel(new RegExp(`^${esc(L('workTime.duration'))}`)).fill(dur);
        await d.getByLabel(exact('time.description')).fill(text);
        if (n === 0) await shot(page, 'time');
        await d.getByRole('button', { name: L('time.save'), exact: true }).click();
        await sleep(1500);
        const anyway = page.getByRole('button', { name: new RegExp(`^(${esc(L('time.bookAnyway'))}|${esc(L('time.addAnyway'))})$`) });
        if (await anyway.count()) { await anyway.first().click(); await sleep(1200); }
      }
    }),
    expenses: () => as('marta', async (page) => {
      for (const [n, e] of D.expenses.entries()) {
        await go(page, '#/expenses');
        await page.getByLabel(new RegExp(`^${esc(L('common.date'))}`)).first().click();
        await page.keyboard.press('Meta+A');
        await page.keyboard.type(day(e.day).replace(/\./g, ''));
        await page.getByLabel(new RegExp(`^${esc(L('expenses.category'))}`)).first().click();
        await page.getByRole('option', { name: /Reise|Voyage|Viagg|Travel/i }).first().click();
        await page.getByLabel(L('time.project'), { exact: true }).click();
        await page.getByRole('option', { name: D.client.name }).click();
        await sleep(800);
        await page.getByLabel(L('time.subproject'), { exact: true }).click();
        await page.getByRole('option', { name: D.caseRef }).click();
        await page.getByLabel(L('expenses.originalValue')).fill(e.amount);
        await page.getByLabel(exact('expenses.description')).fill(e.text);
        await page.locator('input[type=file]').first().setInputFiles(receipts[n]);
        await sleep(1500);
        if (n === 0) await shot(page, 'expense');
        await page.getByRole('button', { name: L('common.add'), exact: true }).click();
        await sleep(2000);
      }
    }),
    report: () => as('marta', async (page) => {
      await go(page, '#/expense-reports');
      for (let i = 0; i < D.expenses.length; i++) {
        await page.getByRole('button', { name: L('expenseReports.add') }).first().click();
        await sleep(1200);
      }
      await shot(page, 'expense-report');
      await page.getByRole('button', { name: L('expenseReports.submit') }).click();
      await sleep(1000);
      if (await page.getByRole('dialog').count()) { await page.getByRole('dialog').getByRole('button').last().click(); await sleep(1500); }
      await go(page, '#/project-timesheet');
      await shot(page, 'project-report');
      await page.getByRole('button', { name: new RegExp(esc(L('projectTimesheet.submit')).replace(esc('{{count}}'), '\\d+')) }).click();
      await sleep(1000);
      if (await page.getByRole('dialog').count()) { await page.getByRole('dialog').getByRole('button').last().click(); await sleep(2000); }
    }),
    approve: () => as('adam', async (page) => {
      await go(page, '#/flows');
      await sleep(1500);
      await debug(page, 'adam-flows');
      await page.locator('main').getByText(/Marta/).first().click();
      await sleep(2500);
      await page.getByRole('button', { name: L('approvals.inspect') }).click();
      const d = page.getByRole('dialog');
      await d.waitFor();
      // "Weiterverrechnen" on the case's expenses (each saves at once; the others are Marta's own).
      for (const e of D.expenses) {
        const row = d.getByRole('row').filter({ hasText: new RegExp(esc(e.amount).replace('\\.', '[.,]')) }).filter({ has: page.getByRole('checkbox') });
        await row.first().waitFor({ timeout: 15000 }).catch(() => {});
        if ((await row.count()) !== 1) await debug(page, 'approve-rows');
        if ((await row.count()) !== 1) throw new Error(`expense row ${e.amount}: ${await row.count()} found`);
        const box = row.getByRole('checkbox');
        if (!(await box.isChecked())) await box.click();
        await assertChecked(box);
      }
      await shot(page, 'approve');
      await d.getByRole('button', { name: L('approvals.approve') }).click();
      await sleep(2500);
    }),
    // --- To the invoice ---------------------------------------------------------------------
    complete: () => as('marta', async (page) => {
      await openCase(page);
      await page.getByLabel(L('cases.status'), { exact: true }).click();
      await page.getByRole('option', { name: L('cases.status.completed') }).click();
      await sleep(4000);
      await go(page, '#/flows');
      await page.locator('main').getByText(D.client.name).first().click();
      await sleep(2500);
      await shot(page, 'flow');
    }),
    prepare: () => as('marta', async (page) => {
      await go(page, '#/flows');
      await page.locator('main').getByText(D.client.name).first().click();
      await sleep(2500);
      await page.getByRole('button', { name: new RegExp(`^(${esc(L('billing.step.draft.create'))}|${esc(L('billing.step.draft.open'))})$`) }).click();
      const d = page.getByRole('dialog');
      await sleep(4000);
      await shot(page, 'invoice-what');
      await d.getByRole('button', { name: new RegExp(`^(${esc(L('billing.drafts.create'))}|${esc(L('billing.invoices.createDraft'))})$`) }).click();
      await sleep(3500);
      await d.getByRole('button', { name: L('billing.screen.next') }).click();
      await sleep(2500);
      await shot(page, 'invoice-check');
      await d.getByRole('button', { name: L('billing.invoice.submit') }).click();
      await sleep(1000);
      await page.getByRole('dialog').last().getByRole('button').last().click();
      await sleep(3000);
    }),
    issue: () => as('fido', async (page) => {
      await go(page, '#/flows');
      await page.locator('main').getByText(D.client.name).first().click();
      await sleep(2500);
      await page.getByRole('button', { name: L('flow.take') }).click();
      await sleep(2500);
      await page.getByRole('button', { name: L('billing.step.invoice.open') }).click();
      const d = page.getByRole('dialog');
      await sleep(4000);
      await d.getByRole('button', { name: L('billing.invoice.previewPdf') }).first().click();
      await sleep(5000);
      await shot(page, 'invoice-pdf');
      await page.keyboard.press('Escape');
      await sleep(1000);
      await d.getByRole('button', { name: L('billing.invoice.issue') }).click();
      await sleep(1000);
      await page.getByRole('dialog').last().getByRole('button').last().click();
      await sleep(4000);
      await shot(page, 'invoice-send');
      await d.getByRole('button', { name: L('billing.send.sendMail') }).click();
      await sleep(5000);
    }),
    mail: async () => {
      // The client's mail in Mailpit, and the invoice's pages (with the receipts) as pictures.
      const full = await latestMail(D.client.mail);
      const page = await browser.newPage({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 2 });
      await page.setContent(mailHtml(full, lang));
      await page.locator('#mail').screenshot({ path: join(OUT, `mail-${lang}.png`) });
      shots.push('mail');
      console.log('  shot mail');
      for (const [i, a] of (full.Attachments ?? []).filter((x) => /pdf/i.test(x.ContentType)).entries()) {
        const file = join(OUT, `invoice-${lang}-${i}.pdf`);
        writeFileSync(file, await mailPart(full, a));
        await pdfPages(page, file, `invoice-${i}`, lang, OUT);
      }
      await page.close();
    },
    done: () => as('marta', async (page) => {
      await go(page, '#/flows');
      await page.getByRole('tab', { name: L('flows.tab.done') }).click();
      await sleep(2000);
      await page.locator('main').getByText(D.client.name).first().click();
      await sleep(2500);
      await shot(page, 'flow-done');
    }),
    // --- Archive and the client's overview ---------------------------------------------------
    archive: () => as('marta', async (page) => {
      await openCase(page);
      await page.getByRole('button', { name: L('cases.archive.archiveCase') }).first().click();
      const d = page.getByRole('dialog');
      await sleep(2500);
      await shot(page, 'archive');
      const confirm = d.getByRole('checkbox');
      if (await confirm.count()) await confirm.first().check();
      await d.getByRole('button', { name: L('cases.archive.archive') }).click();
      await sleep(4000);
    }),
    register: () => as('super', async (page) => {
      await go(page, '#/org-settings');
      const sec = page.getByText(L('cases.archive.register.title')).first();
      await sec.scrollIntoViewIfNeeded();
      await sec.click();
      await sleep(2000);
      const card = page.locator('.MuiPaper-root').filter({ has: page.getByText(L('cases.archive.register.title'), { exact: true }) }).last();
      await card.scrollIntoViewIfNeeded();
      await shot(page, 'register', { locator: card });
    }),
    overview: () => as('super', async (page, token) => {
      const customers = await api(token, 'GET', `/organizations/${ORG}/customers`);
      const c = (customers.customers ?? customers.items ?? customers).find?.((x) => x.name === D.client.name);
      if (!c) throw new Error('client not found');
      await go(page, `#/customers?id=${c.id}`);
      await sleep(2500);
      await shot(page, 'client-overview', { fullPage: true });
    }),
  };

  const order = Object.keys(STEPS);
  const from = FROM ? order.indexOf(FROM) : 0;
  const to = TO ? order.indexOf(TO) : order.length - 1;
  if (from < 0 || to < 0) throw new Error(`unknown step: ${FROM ?? TO} (steps: ${order.join(', ')})`);
  for (const name of order.slice(from, to + 1)) {
    console.log(`story ${lang}: ${name}`);
    await STEPS[name]();
  }
  return shots;
}

/**
 * The pictures of a language as the website shows them (media/story-<shot>-<lang>.jpg, at most 1800 px wide), and
 * the source material beside them: the school report and the interview as the app offers them for test use.
 */
function exportMedia(lang) {
  const files = readdirSync(OUT).filter((f) => f.endsWith(`-${lang}.png`) && !f.startsWith('debug') && !f.startsWith('receipt'));
  for (const f of files) {
    const target = join(MEDIA, `story-${f.replace(/\.png$/, '.jpg')}`);
    const r = spawnSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '75', '-Z', '1800', join(OUT, f), '--out', target], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`sips ${f}: ${r.stderr}`);
  }
  const samples = join(REPO, 'plugins', 'cases', 'web', 'samples');
  const report = lang === 'de' ? 'test-schulbericht.pdf' : `test-report-${lang}.pdf`;
  const interview = lang === 'de' ? 'test-interview.m4a' : `test-interview-${lang}.m4a`;
  copyFileSync(join(samples, report), join(MEDIA, `story-report-${lang}.pdf`));
  copyFileSync(join(samples, interview), join(MEDIA, `story-interview-${lang}.m4a`));
  console.log(`story ${lang}: ${files.length} pictures and the material in ${MEDIA}`);
}

// ---------------------------------------------------------------------------------------------
mkdirSync(OUT, { recursive: true });
mkdirSync(MEDIA, { recursive: true });
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP localhost [::1]'] });
try {
  for (const lang of langs) {
    if (!DATA[lang]) throw new Error(`unknown language ${lang}`);
    if (exportOnly) { exportMedia(lang); continue; }
    if (!noReset) resetLocal();
    await run(browser, lang);
    exportMedia(lang);
  }
} finally {
  await browser.close();
}
