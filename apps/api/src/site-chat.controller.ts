import { Body, Controller, Logger, Optional, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions';
import { pathToFileURL } from 'node:url';
import { OPERATOR_ORG_ID } from '@worktime3/shared/operator';
import { AiBudgetService, azureOpenAiAvailable, azurePrices, chatChf, estimateChatChf } from './ai-budget.service';
import { azureOpenAiClient, azureOpenAiConfig, retryStaleConnection } from './ai-client';
import { isValidEmail } from './auth.controller';
import { clientIp } from './client-ip';
import { Public } from './jwt.guard';
import { sendMail, type MailOptions } from './mailer';
import { pushToOperator, type OperatorPush } from './operator-push';
import { allowedOrigins } from './site-contact.controller';
import { CHAT_DOCS, DocIndex, chunkMarkdown, docsPayload } from './site-chat-docs';
import { SupportService, cleanSupportText, cleanSupportToken, supportLink } from './support.service';
import { chatLang, chatSystemPrompt, cleanHistory, cleanPhone, handoverMail, siteKnowledge, type ChatLang, type ChatMessage } from './site-chat';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** Questions per visitor (IP) and hour, and for the whole website per day; hand-overs likewise. */
export const CHAT_PER_IP_HOUR = 20;
export const CHAT_PER_DAY = 400;
export const HANDOVER_PER_IP_HOUR = 3;
export const HANDOVER_PER_DAY = 50;
const MAX_ANSWER_TOKENS = 600;
const SITE_CHAT_KIND = 'site_chat';
/** What one documentation search may add to the second round (characters). */
const DOCS_MAX_CHARS = 8000;

/** The tool the model calls when the website's texts do not answer a technical question (site-chat-docs.ts). */
const SEARCH_DOCS: ChatCompletionTool = {
  type: 'function',
  function: {
    name: 'search_docs',
    description: "Searches the documentation of afundum's open-source core on GitHub (README and docs). Use English keywords.",
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'English keywords, e.g. "backup restore encryption"' } }, required: ['query'] },
  },
};

export interface ChatRound {
  text: string;
  /** The model asked to search the documentation (round one only). */
  search?: { id: string; query: string };
  /** The model's message as it is to be sent back with the search's result. */
  message?: ChatCompletionMessageParam;
  inputTokens: number;
  outputTokens: number;
}

/** `import()` that TypeScript leaves alone (the API is CommonJS; the website's texts are ES modules). */
const importModule = new Function('specifier', 'return import(specifier)') as (specifier: string) => Promise<{ default: Record<string, unknown> }>;

/**
 * The website's chatbot (apps/site/static/assets/chat.js), public like the contact form and only from the website's
 * origins (CONTACT_SITE_ORIGINS). `public/chat` answers a question from the website's own texts (site-chat.ts) through
 * Azure OpenAI in Switzerland, every call through AiBudgetService, counted on the operators' organization (its AI limit
 * caps the chatbot's spend); `public/chat/handover` mails the visitor's question and the conversation to CONTACT_EMAIL
 * (Reply-To the visitor) and keeps it as a support conversation (support.service.ts: the operators answer on Super
 * Admin -> Support, the chat asks for answers with its token through `public/chat/support`, and writes on through
 * `public/chat/support/message`). Nothing of a conversation with the chatbot alone is stored or logged.
 */
@Controller()
export class SiteChatController {
  private readonly logger = new Logger('SiteChat');
  private readonly knowledge = new Map<ChatLang, string>();
  private readonly perIp = new Map<string, number[]>();
  private readonly handoversPerIp = new Map<string, number[]>();
  private today: number[] = [];
  private handoversToday: number[] = [];
  /** Replaceable in tests. */
  now: () => number = () => Date.now(); // real time: rate limit
  send: (mail: MailOptions) => Promise<void> = (mail) => sendMail(mail, 10_000);
  push: (push: OperatorPush) => Promise<boolean> = (push) => pushToOperator(push);
  /** One round with the model (Azure OpenAI), offering the documentation search or not; replaceable in tests. */
  complete: (messages: ChatCompletionMessageParam[], withSearch: boolean) => Promise<ChatRound> = async (messages, withSearch) => {
    const config = azureOpenAiConfig();
    if (!config) throw new Error('not configured');
    const completion = await retryStaleConnection(() => azureOpenAiClient(config, 45_000).chat.completions.create({
      model: config.deployment, messages, max_completion_tokens: MAX_ANSWER_TOKENS, ...(withSearch ? { tools: [SEARCH_DOCS] } : {}),
    }));
    const message = completion.choices[0]?.message;
    const call = message?.tool_calls?.find((c): c is typeof c & { type: 'function' } => c.type === 'function' && c.function.name === 'search_docs');
    let query = '';
    try {
      query = call ? String(JSON.parse(call.function.arguments || '{}').query ?? '') : '';
    } catch { /* no usable query: answered without the documentation */ }
    return {
      text: message?.content?.trim() ?? '',
      ...(call && query ? { search: { id: call.id, query }, message: message as ChatCompletionMessageParam } : {}),
      inputTokens: completion.usage?.prompt_tokens ?? 0,
      outputTokens: completion.usage?.completion_tokens ?? 0,
    };
  };
  private docsIndex: DocIndex | null = null;

  constructor(
    private readonly budget: AiBudgetService,
    @Optional() private readonly support?: SupportService,
  ) {}

  /** The website's texts of a language (apps/site/src/i18n), read once. */
  private async knowledgeOf(lang: ChatLang): Promise<string> {
    const cached = this.knowledge.get(lang);
    if (cached !== undefined) return cached;
    const file = resolve(__dirname, '../../site/src/i18n', `${lang}.mjs`);
    const text = await importModule(pathToFileURL(file).href).then((m) => siteKnowledge(m.default), () => '');
    if (!text) this.logger.warn(`The website's texts (${lang}) were not found at ${file}: the chatbot is off.`);
    this.knowledge.set(lang, text);
    return text;
  }

  /** The documentation to search (README and docs as they are in the image), read once; empty when none is there. */
  docs(): DocIndex {
    if (this.docsIndex) return this.docsIndex;
    const root = resolve(__dirname, '../../..');
    const chunks = CHAT_DOCS.flatMap((file) => {
      try {
        return chunkMarkdown(file, readFileSync(resolve(root, file), 'utf8'));
      } catch {
        return [];
      }
    });
    if (!chunks.length) this.logger.warn(`No documentation found under ${root}: the chatbot answers from the website only.`);
    this.docsIndex = new DocIndex(chunks);
    return this.docsIndex;
  }

  private originAllowed(req: Request): boolean {
    return allowedOrigins().includes(String(req.headers.origin ?? '').replace(/\/$/, ''));
  }

  /** Counts a call against a per-IP and a daily window; false once either is full. */
  private allow(ip: string, perIp: Map<string, number[]>, day: number[], ipMax: number, dayMax: number): number[] | null {
    const now = this.now();
    const recent = (perIp.get(ip) ?? []).filter((t) => now - t < HOUR);
    const today = day.filter((t) => now - t < DAY);
    if (recent.length >= ipMax || today.length >= dayMax) return null;
    perIp.set(ip, [...recent, now]);
    if (perIp.size > 5000) perIp.clear();
    return [...today, now];
  }

  /** A question: `{ lang, messages: [{ role, content }] }` -> `{ ok, answer }`. */
  @Public()
  @Post('public/chat')
  async ask(@Body() body: { lang?: string; messages?: unknown }, @Req() req: Request) {
    if (!this.originAllowed(req)) return { ok: false, error: 'forbidden' };
    const lang = chatLang(body?.lang);
    const history = cleanHistory(body?.messages);
    if (!history) return { ok: false, error: 'invalid' };
    const prices = azurePrices();
    const knowledge = await this.knowledgeOf(lang);
    if (!azureOpenAiAvailable() || !prices || !knowledge) return { ok: false, error: 'chat-unavailable' };
    const today = this.allow(clientIp(req), this.perIp, this.today, CHAT_PER_IP_HOUR, CHAT_PER_DAY);
    if (!today) return { ok: false, error: 'rate-limited' };
    this.today = today;

    const docs = this.docs();
    const system = chatSystemPrompt(lang, knowledge, {
      email: process.env.CONTACT_EMAIL || 'info@afundum.com',
      demoUrl: process.env.SITE_DEMO_URL || 'https://appdemo.afundum.com',
    }, docs.size > 0);
    const messages: ChatCompletionMessageParam[] = [{ role: 'system', content: system }, ...history];
    // Two rounds when the model searches the documentation: the conversation twice and the search's result.
    const inputChars = (system.length + history.reduce((n, m) => n + m.content.length, 0)) * (docs.size ? 2 : 1) + (docs.size ? DOCS_MAX_CHARS : 0);
    let usageId: string;
    let orgLimitChf: number;
    try {
      orgLimitChf = await this.budget.orgMonthlyLimitChf(OPERATOR_ORG_ID);
      usageId = await this.budget.reserve({
        orgId: OPERATOR_ORG_ID, userId: null, kind: SITE_CHAT_KIND, provider: 'azure-openai',
        estimateChf: estimateChatChf(inputChars, MAX_ANSWER_TOKENS * (docs.size ? 2 : 1), prices), orgLimitChf,
      });
    } catch (error) {
      // The budget is used up, or the instance has no operators' organization yet.
      this.logger.warn(`Website chat refused: ${error instanceof Error ? error.message : error}`);
      return { ok: false, error: 'chat-unavailable' };
    }
    try {
      let answer = await this.complete(messages, docs.size > 0);
      let inputTokens = answer.inputTokens;
      let outputTokens = answer.outputTokens;
      if (answer.search && answer.message) {
        // One search at most: the documentation's best sections, then the answer.
        const found = docs.search(answer.search.query, 6, DOCS_MAX_CHARS);
        messages.push(answer.message, { role: 'tool', tool_call_id: answer.search.id, content: docsPayload(found) });
        answer = await this.complete(messages, false);
        inputTokens += answer.inputTokens;
        outputTokens += answer.outputTokens;
      }
      await this.budget.finish(usageId, {
        ok: true, inputTokens, outputTokens, actualChf: chatChf(inputTokens, outputTokens, prices),
      }, { orgId: OPERATOR_ORG_ID, orgLimitChf });
      // Swiss German has no ß (the model slips into it when it translates the English documentation).
      return answer.text ? { ok: true, answer: answer.text.replace(/ß/g, 'ss') } : { ok: false, error: 'chat-failed' };
    } catch (error) {
      const status = (error as { status?: number }).status;
      this.logger.warn(`Website chat call failed: ${error instanceof Error ? error.message : error}`);
      // No answer (a timeout) may still have been billed: the estimate keeps counting.
      await this.budget.finish(usageId, { ok: false, error: 'chat-failed', actualChf: status === undefined ? null : 0 }, { orgId: OPERATOR_ORG_ID, orgLimitChf });
      return { ok: false, error: 'chat-failed' };
    }
  }

  /** Passing the question on to a person: `{ lang, name, email, phone?, message, messages, website }` -> `{ ok }`. */
  @Public()
  @Post('public/chat/handover')
  async handover(@Body() body: { lang?: string; name?: unknown; email?: unknown; phone?: unknown; message?: unknown; messages?: unknown; website?: unknown }, @Req() req: Request) {
    if (!this.originAllowed(req)) return { ok: false, error: 'forbidden' };
    // The hidden field a bot fills in: look successful, send nothing.
    if (typeof body?.website === 'string' && body.website.trim()) return { ok: true };
    const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ').trim().slice(0, max) : '');
    const name = line(body?.name, 120);
    const email = line(body?.email, 200);
    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 3000) : '';
    // The phone is optional; one that is given has to look like a number.
    const phone = cleanPhone(body?.phone);
    const phoneGiven = typeof body?.phone === 'string' && body.phone.trim() !== '';
    if (!name || !isValidEmail(email) || message.length < 2 || (phoneGiven && !phone)) return { ok: false, error: 'invalid' };
    const today = this.allow(clientIp(req), this.handoversPerIp, this.handoversToday, HANDOVER_PER_IP_HOUR, HANDOVER_PER_DAY);
    if (!today) return { ok: false, error: 'rate-limited' };
    this.handoversToday = today;
    const history = (cleanHistory([...(Array.isArray(body?.messages) ? body.messages : []), { role: 'user', content: '…' }]) ?? []).slice(0, -1) as ChatMessage[];
    const lang = chatLang(body?.lang);
    // Kept as a support conversation (the operators answer in the app, the chat shows it); without a database, by mail only.
    let started: { id: string; token: string | null } | null = null;
    try {
      started = this.support ? await this.support.start({ channel: 'website', name, email, phone, lang, message, transcript: history }) : null;
    } catch (error) {
      if (!(error instanceof Error && error.message === 'offline')) this.logger.warn(`Support conversation not kept: ${error instanceof Error ? error.message : error}`);
    }
    const mail = handoverMail({ name, email, phone, message, history, lang, link: started ? supportLink(started.id) : undefined }, process.env.CONTACT_EMAIL || 'info@afundum.com');
    try {
      await this.send(mail);
    } catch {
      if (!started) return { ok: false, error: 'mail-failed' };
    }
    if (started?.token) return { ok: true, token: started.token };
    // That someone asks, not who or what: the push leaves Switzerland (SupportService pushes for a kept conversation).
    void this.push({ title: 'Website-Chat: Bitte um Rückmeldung', message: 'Jemand möchte über den Chatbot mit afundum sprechen. Die Nachricht ist in der Mailbox.', tags: ['speech_balloon'], priority: 4 });
    return { ok: true };
  }

  /** The chat asks for its conversation with a person: `{ token }` -> `{ ok, status, messages }` (it is there now). */
  @Public()
  @Post('public/chat/support')
  async conversation(@Body() body: { token?: unknown }, @Req() req: Request) {
    if (!this.originAllowed(req)) return { ok: false, error: 'forbidden' };
    const token = cleanSupportToken(body?.token);
    const c = token && this.support ? await this.support.byToken(token).catch(() => null) : null;
    if (!c) return { ok: false, error: 'not-found' };
    await this.support!.touchRequester(c.id);
    const messages = (await this.support!.messages([c.id])).get(c.id) ?? [];
    return { ok: true, status: c.status, messages: messages.map((m) => ({ id: m.id, author: m.author, body: m.body, at: m.at, by: m.by ?? null })) };
  }

  /** The visitor writes on to the person: `{ token, body }` -> `{ ok }`. */
  @Public()
  @Post('public/chat/support/message')
  async write(@Body() body: { token?: unknown; body?: unknown }, @Req() req: Request) {
    if (!this.originAllowed(req)) return { ok: false, error: 'forbidden' };
    const token = cleanSupportToken(body?.token);
    const text = cleanSupportText(body?.body);
    if (!token || !text) return { ok: false, error: 'invalid' };
    const c = this.support ? await this.support.byToken(token).catch(() => null) : null;
    if (!c) return { ok: false, error: 'not-found' };
    const result = await this.support!.requesterWrites(c.id, text);
    return result === 'ok' ? { ok: true } : { ok: false, error: result };
  }
}
