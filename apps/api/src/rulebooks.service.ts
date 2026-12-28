import { HttpException, Injectable, Logger } from '@nestjs/common';
import { and, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { DbService } from './db.service';
import { AiBudgetService, azureOpenAiAvailable, chatParams, targetChf, targetClient, targetEstimateChf } from './ai-budget.service';
import { chatErrorCode, retryStaleConnection } from './ai-client';
import { canEditBeyondOwn, reachesAll } from './access';
import { ReportsService } from './reports.service';
import { WorkTimeModelService } from './work-time-model.service';
import { organization_memberships, rulebook_circumstances, users, work_times } from './db/schema';
import { sqlNow, sqlToday } from './clock';
import { readValue, sealValue } from './sealed';
import type { Rulebook } from '@apensum/shared/country';
import { RULEBOOK_MAX_TOKENS, circumstanceMessages, confirmedCircumstances, parseCircumstances, rulebookApplies, rulebookFacts, rulebookRange, rulebookStillFor, rulebookVerdicts, type KnownCircumstances } from '@apensum/shared/rulebook';

type Db = NonNullable<ReturnType<DbService['getDb']>>;
export interface RulebookPerson { id: string; name: string; birthDate: string | null }
/** What HR wrote about a person and confirmed was understood right. */
export interface SavedCircumstances { context: string; known: KnownCircumstances; confirmedOn: string | null }

const TABLE = 'rulebook_circumstances';

/**
 * The rulebooks of the organization's country (packages/shared/src/rulebook.ts, docs/dev/AI.md "Rulebooks"): whom one is
 * for and what a person's recorded times of a month make of it. The AI only reads the circumstances out of the text the
 * caller writes; without an answer the times are judged with nothing known. What HR confirmed is stored sealed, one row
 * per person and rulebook, and judged by from then on without the AI, by the monthly pass too (rulebook-months.service.ts).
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
   * Where nothing recorded shows whom it is for (`told`), these are everybody the caller could save something about.
   */
  async people(db: Db, orgId: string, callerId: string | null, book: Rulebook, from: string): Promise<{ error: string } | { callerId: string; people: RulebookPerson[] }> {
    const scope = await this.reports.scope(db, orgId, callerId, 'workingTimeAct');
    if ('error' in scope) return scope;
    const people: RulebookPerson[] = [];
    const ids = scope.people.map((x) => x.id);
    const all = await reachesAll(db, orgId, scope.callerId, 'nav.balances', 'edit');
    for (const p of book.told ? await this.present(db, orgId, from, ids) : await this.concerned(db, orgId, book, from, ids)) {
      if (all ? p.id !== scope.callerId : await canEditBeyondOwn(db, orgId, scope.callerId, 'nav.balances', p.id)) people.push(p);
    }
    return { callerId: scope.callerId, people };
  }

  /** The people (of `among`) who are or were still in the organization in the month. */
  private async present(db: Db, orgId: string, from: string, among: string[]): Promise<RulebookPerson[]> {
    if (!among.length) return [];
    const rows = await db
      .select({ id: users.id, name: sql<string>`coalesce(nullif(${users.display_name}, ''), ${users.email})` })
      .from(organization_memberships)
      .innerJoin(users, eq(users.id, organization_memberships.user_id))
      .where(and(eq(organization_memberships.organization_id, orgId), inArray(users.id, among), or(isNull(organization_memberships.exit_at), sql`${organization_memberships.exit_at} >= ${from}::date`)))
      .orderBy(users.display_name);
    return rows.map((r) => ({ ...r, birthDate: null }));
  }

  /** The people something is saved about. */
  async savedIds(db: Db, orgId: string, book: Rulebook): Promise<Set<string>> {
    const rows = await db.select({ id: rulebook_circumstances.user_id }).from(rulebook_circumstances)
      .where(and(eq(rulebook_circumstances.organization_id, orgId), eq(rulebook_circumstances.rulebook_key, book.key), isNotNull(rulebook_circumstances.payload)));
    return new Set(rows.map((r) => r.id));
  }

  /** Whom of the organization's people (of `among`) a rulebook is for in the month, whoever asks: check who may know it. */
  async concerned(db: Db, orgId: string, book: Rulebook, from: string, among: string[]): Promise<RulebookPerson[]> {
    if (!among.length) return [];
    if (book.told) {
      const saved = await this.savedIds(db, orgId, book);
      const out: RulebookPerson[] = [];
      for (const p of await this.present(db, orgId, from, among.filter((id) => saved.has(id)))) {
        const known = (await this.saved(db, orgId, book, p.id))?.known;
        if (known && rulebookStillFor(book, known, from)) out.push(p);
      }
      return out;
    }
    const rows = await db
      .select({
        id: users.id,
        name: sql<string>`coalesce(nullif(${users.display_name}, ''), ${users.email})`,
        birthDate: sql<string | null>`CASE WHEN COALESCE(${users.basicdata} -> 'orgs' -> ${orgId}::text, '{}'::jsonb) ? 'birthDate'
          THEN ${users.basicdata} -> 'orgs' -> ${orgId}::text ->> 'birthDate' ELSE ${users.basicdata} ->> 'birthDate' END`,
      })
      .from(organization_memberships)
      .innerJoin(users, eq(users.id, organization_memberships.user_id))
      .where(and(eq(organization_memberships.organization_id, orgId), inArray(users.id, among)))
      .orderBy(users.display_name);
    return rows.flatMap((r) => (r.birthDate && rulebookApplies(book, r.birthDate, from) ? [{ id: r.id, name: r.name, birthDate: r.birthDate }] : []));
  }

  private row(orgId: string, userId: string, book: Rulebook) {
    return and(eq(rulebook_circumstances.organization_id, orgId), eq(rulebook_circumstances.user_id, userId), eq(rulebook_circumstances.rulebook_key, book.key));
  }

  /** What is saved about a person of `people`, or null. */
  async saved(db: Db, orgId: string, book: Rulebook, userId: string): Promise<SavedCircumstances | null> {
    const [row] = await db
      .select({ id: rulebook_circumstances.id, payload: rulebook_circumstances.payload, confirmedOn: rulebook_circumstances.confirmed_on })
      .from(rulebook_circumstances).where(this.row(orgId, userId, book));
    if (!row?.payload) return null;
    const value = await readValue<{ context?: unknown; known?: unknown }>(orgId, { table: TABLE, id: row.id }, row.payload);
    const context = typeof value?.context === 'string' ? value.context : '';
    // Checked again: the rulebook may have changed since.
    return { context, known: confirmedCircumstances(value?.known, book, context), confirmedOn: row.confirmedOn };
  }

  /** Saves what `callerId` confirmed about a person of `people`; the row's id. */
  async save(db: Db, orgId: string, callerId: string, book: Rulebook, userId: string, context: string, known: KnownCircumstances): Promise<string> {
    await db.insert(rulebook_circumstances).values({ organization_id: orgId, user_id: userId, rulebook_key: book.key }).onConflictDoNothing();
    const [row] = await db.select({ id: rulebook_circumstances.id }).from(rulebook_circumstances).where(this.row(orgId, userId, book));
    const value = { context, known };
    await db.update(rulebook_circumstances)
      .set({ payload: (await sealValue(orgId, { table: TABLE, id: row.id }, value)) ?? value, confirmed_by: callerId, confirmed_on: sqlToday(orgId) as never })
      .where(eq(rulebook_circumstances.id, row.id));
    return row.id;
  }

  /**
   * Forgets what is saved about a person; the row stays as the mark of the months checked, unless its being there tells
   * something (`told`). Its id, or null when nothing was saved.
   */
  async forget(db: Db, orgId: string, book: Rulebook, userId: string): Promise<string | null> {
    if (book.told) {
      const [gone] = await db.delete(rulebook_circumstances).where(this.row(orgId, userId, book)).returning({ id: rulebook_circumstances.id });
      return gone?.id ?? null;
    }
    const [row] = await db.update(rulebook_circumstances)
      .set({ payload: null, confirmed_by: null, confirmed_on: null })
      .where(and(this.row(orgId, userId, book), sql`${rulebook_circumstances.payload} IS NOT NULL`))
      .returning({ id: rulebook_circumstances.id });
    return row?.id ?? null;
  }

  /** The concerned people of today whose month the monthly pass has not checked yet. */
  async unchecked(db: Db, orgId: string, book: Rulebook, from: string): Promise<RulebookPerson[]> {
    const rows = await db
      .select({ id: organization_memberships.user_id })
      .from(organization_memberships)
      .leftJoin(rulebook_circumstances, this.row(orgId, sql`${organization_memberships.user_id}` as never, book))
      .where(and(
        eq(organization_memberships.organization_id, orgId),
        eq(organization_memberships.status, 'active'),
        // Still there in the month: who left during it is checked too.
        or(isNull(organization_memberships.exit_at), sql`${organization_memberships.exit_at} >= ${from}::date`),
        or(isNull(rulebook_circumstances.checked_month), lt(rulebook_circumstances.checked_month, from)),
      ));
    return this.concerned(db, orgId, book, from, rows.map((r) => r.id));
  }

  /** Marks a person's month as checked. */
  async markChecked(db: Db, orgId: string, book: Rulebook, userId: string, from: string): Promise<void> {
    await db.insert(rulebook_circumstances)
      .values({ organization_id: orgId, user_id: userId, rulebook_key: book.key, checked_month: from })
      .onConflictDoUpdate({ target: [rulebook_circumstances.organization_id, rulebook_circumstances.user_id, rulebook_circumstances.rulebook_key], set: { checked_month: from } });
  }

  /** Deletes the rows of people a rulebook is no longer for in the month (grown up, gone): nothing asks for them any more. */
  async dropOutgrown(db: Db, orgId: string, book: Rulebook, from: string): Promise<number> {
    const rows = await db
      .select({ id: rulebook_circumstances.id, userId: rulebook_circumstances.user_id })
      .from(rulebook_circumstances)
      .where(and(eq(rulebook_circumstances.organization_id, orgId), eq(rulebook_circumstances.rulebook_key, book.key)));
    if (!rows.length) return 0;
    const present = await db
      .select({ id: organization_memberships.user_id }).from(organization_memberships)
      .where(and(
        eq(organization_memberships.organization_id, orgId),
        inArray(organization_memberships.user_id, rows.map((r) => r.userId)),
        or(isNull(organization_memberships.exit_at), sql`${organization_memberships.exit_at} >= ${from}::date`),
      ));
    const still = new Set((await this.concerned(db, orgId, book, from, present.map((r) => r.id))).map((p) => p.id));
    const gone = rows.filter((r) => !still.has(r.userId)).map((r) => r.id);
    if (gone.length) await db.delete(rulebook_circumstances).where(inArray(rulebook_circumstances.id, gone));
    return gone.length;
  }

  /** Whoever may see a person in the list and act on it, for the monthly pass. */
  async readers(db: Db, orgId: string, book: Rulebook, from: string): Promise<Map<string, Set<string>>> {
    const rows = (await db.execute(sql`
      SELECT DISTINCT m.user_id FROM organization_memberships m
      JOIN membership_roles mr ON mr.membership_id = m.id JOIN role_permissions rp ON rp.role_id = mr.role_id
      WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active' AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})
        AND rp.permission_id LIKE 'nav.balances:edit:%' AND rp.permission_id <> 'nav.balances:edit:own'`)).rows as { user_id: string }[];
    const out = new Map<string, Set<string>>();
    for (const { user_id } of rows) {
      const found = await this.people(db, orgId, user_id, book, from);
      if (!('error' in found) && found.people.length) out.set(user_id, new Set(found.people.map((p) => p.id)));
    }
    return out;
  }

  /**
   * A month of a person of `people` against the rulebook. A text that is the saved one is known already: no AI; another
   * is read. `callerId` null: the monthly pass, which never asks the AI.
   */
  async check(db: Db, orgId: string, callerId: string | null, book: Rulebook, person: RulebookPerson, from: string, toExclusive: string, context: string, saved: SavedCircumstances | null = null) {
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
    const fromSaved = !!saved && saved.context === context;
    let known: KnownCircumstances = fromSaved ? saved.known : {};
    let aiError: string | null = null;
    // Read without a day to judge too: it can be saved for the months to come.
    if (!fromSaved && callerId && context) {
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
      known, aiError, saved: fromSaved, verdicts, checkedDays: facts.days.length,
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
      return parseCircumstances(answer, book, context, month);
    } catch {
      throw new HttpException('rulebook-unreadable', 400);
    }
  }
}
