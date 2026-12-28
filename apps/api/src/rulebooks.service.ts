import { HttpException, Injectable, Logger } from '@nestjs/common';
import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { DbService } from './db.service';
import { AiBudgetService, azureOpenAiAvailable, chatParams, targetChf, targetClient, targetEstimateChf } from './ai-budget.service';
import { chatErrorCode, retryStaleConnection } from './ai-client';
import { canEditBeyondOwn } from './access';
import { ReportsService } from './reports.service';
import { WorkTimeModelService } from './work-time-model.service';
import { users, work_times } from './db/schema';
import type { Rulebook } from '@apensum/shared/country';
import { RULEBOOK_MAX_TOKENS, circumstanceMessages, parseCircumstances, rulebookApplies, rulebookFacts, rulebookRange, rulebookVerdicts, type KnownCircumstances } from '@apensum/shared/rulebook';

type Db = NonNullable<ReturnType<DbService['getDb']>>;
export interface RulebookPerson { id: string; name: string; birthDate: string }

/**
 * The rulebooks of the organization's country (packages/shared/src/rulebook.ts, docs/dev/AI.md "Rulebooks"): whom one is
 * for and what a person's recorded times of a month make of it. The AI only reads the circumstances out of the text the
 * caller writes; without an answer the times are judged with nothing known. Nothing is stored.
 */
@Injectable()
export class RulebooksService {
  private readonly logger = new Logger('Rulebooks');

  constructor(
    private readonly budget: AiBudgetService,
    private readonly reports: ReportsService,
    private readonly workTime: WorkTimeModelService,
  ) {}

  /**
   * The people a rulebook is for in the month, of those the caller sees in the working-time report. That someone is in
   * the list tells their age: only whoever edits their balances beyond their own (HR), as with the vacation's basis, not the reporting line.
   */
  async people(db: Db, orgId: string, callerId: string | null, book: Rulebook, from: string): Promise<{ error: string } | { callerId: string; people: RulebookPerson[] }> {
    const scope = await this.reports.scope(db, orgId, callerId, 'workingTimeAct');
    if ('error' in scope) return scope;
    if (scope.people.length === 0) return { callerId: scope.callerId, people: [] };
    const rows = await db
      .select({
        id: users.id,
        birthDate: sql<string | null>`CASE WHEN COALESCE(${users.basicdata} -> 'orgs' -> ${orgId}::text, '{}'::jsonb) ? 'birthDate'
          THEN ${users.basicdata} -> 'orgs' -> ${orgId}::text ->> 'birthDate' ELSE ${users.basicdata} ->> 'birthDate' END`,
      })
      .from(users)
      .where(inArray(users.id, scope.people.map((p) => p.id)));
    const birthDates = new Map(rows.map((r) => [r.id, r.birthDate]));
    const people: RulebookPerson[] = [];
    for (const p of scope.people) {
      const birthDate = birthDates.get(p.id) || null;
      if (birthDate && rulebookApplies(book, birthDate, from) && (await canEditBeyondOwn(db, orgId, scope.callerId, 'nav.balances', p.id))) people.push({ ...p, birthDate });
    }
    return { callerId: scope.callerId, people };
  }

  /** A month of a person of `people` against the rulebook. */
  async check(db: Db, orgId: string, callerId: string, book: Rulebook, person: RulebookPerson, from: string, toExclusive: string, context: string) {
    const settings = await this.workTime.settings(db, orgId);
    const timeZone = await this.workTime.timeZone(db, person.id);
    const range = rulebookRange(from, toExclusive);
    // A day of margin each side: the period is in the person's zone, the bounds here in UTC.
    const sessions = await db
      .select({ start: work_times.check_in, end: work_times.check_out })
      .from(work_times)
      .where(and(
        eq(work_times.organization_id, orgId),
        eq(work_times.user_id, person.id),
        sql`${work_times.check_out} IS NOT NULL`,
        gte(work_times.check_in, sql`${range.from}::date - interval '1 day'`),
        lt(work_times.check_in, sql`${range.toExclusive}::date + interval '1 day'`),
      ));
    const facts = rulebookFacts(book, sessions as { start: string; end: string }[], {
      birthDate: person.birthDate, timeZone, from, toExclusive, maxWeeklyMinutes: settings.legalMaxWeeklyMinutes,
      week: await this.workTime.weekPlan(db, orgId, person.id, range.from, range.toExclusive, settings),
    });
    let known: KnownCircumstances = {};
    let aiError: string | null = null;
    // Nothing written or no day to judge: nothing to read.
    if (context && facts.days.length) {
      try {
        known = await this.read(orgId, callerId, book, context, from.slice(0, 7));
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        aiError = error.message;
      }
    }
    const verdicts = rulebookVerdicts(book, facts, known);
    const named = new Set(verdicts.flatMap((v) => v.days));
    return {
      known, aiError, verdicts, checkedDays: facts.days.length,
      days: facts.days.filter((d) => named.has(d.date)).map((d) => ({ date: d.date, sessions: d.sessions, worked: d.worked })),
    };
  }

  /** The circumstances in the text: Azure OpenAI in Switzerland through the budget, kind `rulebook`. Only the text and the month are sent. */
  private async read(orgId: string, userId: string, book: Rulebook, context: string, month: string): Promise<KnownCircumstances> {
    if (!azureOpenAiAvailable()) throw new HttpException('ai-provider-not-configured', 503);
    const target = await this.budget.chatTarget(orgId, 'standard');
    const messages = circumstanceMessages(book, context, month);
    const orgLimitChf = await this.budget.orgMonthlyLimitChf(orgId);
    const inputChars = messages.reduce((n, m) => n + m.content.length, 0);
    const id = await this.budget.reserve({ orgId, userId, kind: 'rulebook', target, estimateChf: targetEstimateChf(target, inputChars, RULEBOOK_MAX_TOKENS), orgLimitChf });
    let answer: string;
    try {
      const client = targetClient(target, target.reasoning ? 180_000 : 60_000);
      const completion = await retryStaleConnection(() => client.chat.completions.create({
        ...chatParams(target, RULEBOOK_MAX_TOKENS), messages, response_format: { type: 'json_object' },
      }));
      const usage = completion.usage;
      await this.budget.finish(id, {
        ok: true, inputTokens: usage?.prompt_tokens, outputTokens: usage?.completion_tokens,
        actualChf: usage ? targetChf(target, usage.prompt_tokens, usage.completion_tokens) : null,
      }, { orgId, orgLimitChf });
      answer = completion.choices[0]?.message?.content ?? '';
    } catch (error) {
      const status = (error as { status?: number }).status;
      const code = chatErrorCode(status, 'rulebook-unreadable');
      this.logger.warn(`Reading circumstances failed for org ${orgId}: ${code} (${status ?? 'no answer'})`);
      await this.budget.finish(id, { ok: false, error: code, actualChf: status === undefined ? null : 0 }, { orgId, orgLimitChf });
      throw new HttpException(code, 503);
    }
    try {
      return parseCircumstances(answer, book, context);
    } catch {
      throw new HttpException('rulebook-unreadable', 400);
    }
  }
}
