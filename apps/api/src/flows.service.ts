import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { AddressForm } from '@apensum/shared/addressForm';
import { addressed, orgAddressForm } from './address-form';
import { JobsService } from './jobs.service';
import { sql, type SQL } from 'drizzle-orm';
import { resolveModules } from '@apensum/shared/modules';
import { cleanDueDate } from '@apensum/shared/flows';
import { DbService, type Db } from './db.service';
import { subjectValue } from './notification-text';
import type { Executor } from './access';
import { actingManagerId } from './access';
import { NotificationsService } from './notifications.service';
import { VersionsService } from './versions.service';
import { sendMail } from './mailer';
import { appBaseUrl } from './app-url';
import { FLOW_STEPS_KIND, workflowParticipants } from './flow-steps';
import { WorkflowsService } from './workflows.service';
import { clock, sqlNow, sqlOrgZone, sqlToday } from './clock';
import { regionalLocale } from '@apensum/shared/country';

/** Assignments in force today, one row per person of the organization. */
export function currentAssignments(orgId: string): SQL {
  return sql`SELECT DISTINCT ON (user_id) user_id, department_id, manager_user_id FROM employee_assignments
             WHERE organization_id = ${orgId} AND valid_from <= ${sqlToday(orgId)}
             ORDER BY user_id, valid_from DESC`;
}

/** What `handlerIds` needs of a request. */
export interface FlowTarget {
  organization_id: string;
  requester_user_id: string | null;
  target_kind: 'manager' | 'department' | 'workflow' | 'person';
  target_department_id: string | null;
  /** Whom it is about: a system task's manager is theirs, a task to a person goes to them. */
  about_user_id?: string | null;
  id?: string;
}

/** A task a module or plugin opens (`FlowsService.openTask`). */
export interface SystemTaskInput {
  organizationId: string;
  /** The module or plugin id (e.g. 'hr'); shown as the sender. */
  source: string;
  /** The source's own key, unique per organization; it must start with the source id (e.g. 'hr:exit:<user>:<date>'). */
  key: string;
  /** The section of the web app that shows what the task is about (e.g. 'hr'). */
  section?: string | null;
  /**
   * Whom a task without its own steps goes to: `department` (default, `departmentId`), `manager` = the acting manager
   * of the person it is about, `person` = that person.
   */
  target?: 'department' | 'manager' | 'person';
  /** Required for the target `department` (also when a flow type's steps take it: kept as a fallback). */
  departmentId?: string | null;
  subject: string;
  message: string;
  /** YYYY-MM-DD; after it, an open task alerts its handlers by e-mail. */
  dueDate?: string | null;
  /** Only the department sees it, not `nav.flows:edit:all`; notifications and alert mails carry neither subject nor text. */
  confidential?: boolean;
  /**
   * A flow type of the organization: when it has its own steps (Flow-Designer), the task goes through them instead of
   * to the department (a new task only; one already open stays as it is).
   */
  flowType?: string | null;
  /** The person the task is about (a member of the organization): its steps' e-mails may go to them, the page opens them. */
  aboutUserId?: string | null;
  /** Values for its steps' e-mail templates: `date` (YYYY-MM-DD), `years`, ... */
  data?: Record<string, string | number> | null;
}

export type SystemTaskResult =
  | { ok: true; id: string; created: boolean; changed: boolean }
  | { ok: false; error: 'flows-off' | 'unknown-department' | 'invalid-task' | 'unknown-person' };

const MAX_SUBJECT = 200;
const MAX_BODY = 10_000;
/** How often the overdue alerts are looked for. */
const ALERT_TICK_MS = 10 * 60_000;
/** An urgent flow nobody has taken reminds its handlers after this long (once). */
export const URGENT_UNTAKEN_MS = 4 * 3_600_000;

type Lang = 'en' | 'de' | 'fr' | 'it';
const OVERDUE: Record<Lang, { subject: string; body: string; due: string; open: string; title: string; confidential: string }> = {
  en: {
    subject: 'Overdue: {{subject}}',
    title: 'Overdue since {{date}}: {{subject}}',
    body: 'This flow was due on {{date}} and is still open:',
    confidential: 'Confidential flow',
    due: 'Due',
    open: 'Open',
  },
  de: {
    subject: 'Überfällig: {{subject}}',
    title: 'Überfällig seit {{date}}: {{subject}}',
    body: 'Dieser Flow war am {{date}} fällig und ist noch offen:',
    confidential: 'Vertraulicher Flow',
    due: 'Fällig',
    open: 'Öffnen',
  },
  fr: {
    subject: 'En retard : {{subject}}',
    title: 'En retard depuis le {{date}} : {{subject}}',
    body: 'Ce flow était dû le {{date}} et est toujours ouvert :',
    confidential: 'Flow confidentiel',
    due: 'Échéance',
    open: 'Ouvrir',
  },
  it: {
    subject: 'Scaduta: {{subject}}',
    title: 'Scaduta dal {{date}}: {{subject}}',
    body: 'Questo flow scadeva il {{date}} ed è ancora aperto:',
    confidential: 'Flow confidenziale',
    due: 'Scadenza',
    open: 'Apri',
  },
};
/** The reminder that an urgent flow is still waiting for someone to take it (alertUrgentUntaken). */
const URGENT_UNTAKEN: Record<Lang, { subject: string; body: string; open: string; confidential: string }> = {
  en: { subject: 'Urgent, nobody has taken it yet: {{subject}}', body: 'This urgent flow has been waiting for {{hours}} hours without anyone taking it. Could you?', open: 'Open', confidential: 'Confidential flow' },
  de: { subject: 'Dringend, noch niemand hat übernommen: {{subject}}', body: 'Dieser dringende Flow wartet seit {{hours}} Stunden, ohne dass ihn jemand übernommen hat. Können Sie es tun?', open: 'Öffnen', confidential: 'Vertraulicher Flow' },
  fr: { subject: 'Urgent, personne ne l’a encore pris : {{subject}}', body: 'Ce flow urgent attend depuis {{hours}} heures sans que personne ne l’ait pris. Pouvez-vous le faire ?', open: 'Ouvrir', confidential: 'Flow confidentiel' },
  it: { subject: 'Urgente, nessuno l’ha ancora preso: {{subject}}', body: 'Questo flow urgente attende da {{hours}} ore senza che nessuno l’abbia preso. Può farlo lei?', open: 'Apri', confidential: 'Flow confidenziale' },
};
/** The informal form of address (an organization's `addressForm`): the texts that differ. */
const URGENT_UNTAKEN_INFORMAL: Partial<Record<Lang, { body: string }>> = {
  de: { body: 'Dieser dringende Flow wartet seit {{hours}} Stunden, ohne dass ihn jemand übernommen hat. Kannst du es tun?' },
};
const fill = (text: string, v: Record<string, string>) => text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => v[k] ?? '');
const langOf = (locale: string | null | undefined): Lang => {
  const l = (locale ?? '').slice(0, 2);
  return l === 'en' || l === 'fr' || l === 'it' ? l : 'de';
};

/**
 * What notifications call a request (their titles are English): a confidential one's subject never leaves
 * the request itself, as it can name a person and their sickness. Overdue alerts use `OVERDUE.confidential`.
 */
export function noticeSubject(r: { subject: string; confidential?: boolean }): string {
  return r.confidential ? OVERDUE.en.confidential : r.subject;
}

/** The overdue alert's mail in the recipient's language; a confidential request's without its subject. */
/**
 * Who hears that a flow is overdue: whoever has taken it, else everyone who handles it; an urgent one everyone who
 * handles it as well, so someone can take it over.
 */
export function overdueRecipients(assignee: string | null, handlers: readonly string[], urgent: boolean): string[] {
  if (!assignee) return [...new Set(handlers)];
  return urgent ? [...new Set([assignee, ...handlers])] : [assignee];
}

export function urgentUntakenMail(r: { subject: string; confidential?: boolean; id: string }, locale: string | null | undefined, form: AddressForm = 'formal'): { subject: string; text: string; title: string } {
  const m = addressed(form, URGENT_UNTAKEN[langOf(locale)], URGENT_UNTAKEN_INFORMAL[langOf(locale)]);
  const shown = r.confidential ? m.confidential : r.subject;
  const vars = { subject: shown, hours: String(URGENT_UNTAKEN_MS / 3_600_000) };
  const link = `${appBaseUrl()}/#/flows?id=${r.id}`;
  return { subject: fill(m.subject, vars).slice(0, 250), title: fill(m.subject, vars), text: `${fill(m.body, vars)}\n\n${shown}\n\n${m.open}: ${link}\n` };
}

export function overdueMail(r: { subject: string; confidential?: boolean; due_date: string; id: string }, locale: string | null | undefined, country?: string): { subject: string; text: string; title: string } {
  const lang = langOf(locale);
  const m = OVERDUE[lang];
  // The date as the organization's country writes it.
  const date = new Date(`${r.due_date}T12:00:00Z`).toLocaleDateString(regionalLocale(lang, country), { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
  const shown = r.confidential ? m.confidential : r.subject;
  const vars = { subject: shown, date };
  const link = `${appBaseUrl()}/#/flows?id=${r.id}`;
  return {
    subject: fill(m.subject, vars).slice(0, 250),
    title: fill(m.title, vars),
    text: `${fill(m.body, vars)}\n\n${shown}\n${m.due}: ${date}\n\n${m.open}: ${link}\n`,
  };
}

/**
 * Requests as tasks (module "requests"): who handles a request, the tasks modules and plugins open
 * (`openTask`/`closeTasks`, exported to plugins), and the e-mail alert when an open request's due
 * date has passed (a runner in the API, every 10 minutes; `REQUEST_ALERTS=off` turns it off, e.g. on
 * a second instance). An alert goes once per due date: changing the date arms it again.
 */
@Injectable()
export class FlowsService implements OnModuleInit {
  private readonly log = new Logger('FlowsService');
  private running = false;

  constructor(
    private readonly db: DbService,
    private readonly notifications: NotificationsService,
    private readonly versions: VersionsService,
    private readonly workflows?: WorkflowsService,
    // Without a parameter decorator: plugins' tests load this file through a transform that has none.
    private readonly jobs?: JobsService,
  ) {}

  onModuleInit(): void {
    this.jobs?.register({
      name: 'core.flowAlerts', everyMs: ALERT_TICK_MS, envSwitch: 'REQUEST_ALERTS',
      run: async () => { await this.alertOverdue(); await this.alertUrgentUntaken(); },
    });
  }

  /** Who handles `r` today (ids), not counting `nav.flows:edit:all`. */
  async handlerIds(db: Executor, r: FlowTarget): Promise<string[]> {
    // A request with a workflow: whoever its steps went or go to (not the requester).
    if (r.target_kind === 'workflow') return r.id ? (await workflowParticipants(db as Db, r.id)).filter((x) => x !== r.requester_user_id) : [];
    if (r.target_kind === 'manager') {
      // Someone's own flow: their manager; a system task: the manager of the person it is about.
      const subject = r.requester_user_id ?? r.about_user_id ?? null;
      if (!subject) return [];
      const manager = await actingManagerId(db, r.organization_id, subject);
      return manager ? [manager] : [];
    }
    if (r.target_kind === 'person') return r.about_user_id ? [r.about_user_id] : [];
    const rows = await db.execute(
      // Whoever is in the department today, and its leader, while they are still there (not past their exit).
      sql`SELECT a.user_id FROM (${currentAssignments(r.organization_id)}) a
            JOIN organization_memberships m ON m.organization_id = ${r.organization_id} AND m.user_id = a.user_id AND m.status = 'active'
              AND (m.exit_at IS NULL OR m.exit_at > ${sqlNow()})
            WHERE a.department_id = ${r.target_department_id}
          UNION
          SELECT d.leader_user_id FROM departments d
            JOIN organization_memberships lm ON lm.organization_id = ${r.organization_id} AND lm.user_id = d.leader_user_id AND lm.status = 'active'
              AND (lm.exit_at IS NULL OR lm.exit_at > ${sqlNow()})
            WHERE d.id = ${r.target_department_id}`,
    );
    return rows.rows.map((x: Record<string, unknown>) => x.user_id as string);
  }

  /** Whether the organization has the Requests module on. */
  async enabled(db: Executor, orgId: string): Promise<boolean> {
    const rows = (await db.execute(sql`SELECT settings -> 'modules' AS modules FROM organizations WHERE id = ${orgId}`)).rows as { modules: unknown }[];
    return rows.length > 0 && resolveModules(rows[0].modules).flows === true;
  }

  /**
   * Opens the task `key` of `source`, or brings an open one up to date (subject, message as an event,
   * due date). A task that was resolved or archived is left alone: it is not opened again. The
   * department's members and leader are notified of a new task.
   */
  async openTask(db: Db, input: SystemTaskInput): Promise<SystemTaskResult> {
    const subject = input.subject?.trim().slice(0, MAX_SUBJECT);
    const message = input.message?.trim().slice(0, MAX_BODY);
    const due = cleanDueDate(input.dueDate ?? null);
    if (!subject || !message || due === undefined || !/^[a-z][a-zA-Z0-9]*$/.test(input.source) || !input.key?.startsWith(input.source)) {
      return { ok: false, error: 'invalid-task' };
    }
    if (!(await this.enabled(db, input.organizationId))) return { ok: false, error: 'flows-off' };
    const target = input.target ?? 'department';
    const departmentId = input.departmentId ?? null;
    if (departmentId) {
      const department = await db.execute(
        sql`SELECT id FROM departments WHERE id = ${departmentId}::uuid AND organization_id = ${input.organizationId} AND is_active`,
      );
      if (department.rows.length === 0) return { ok: false, error: 'unknown-department' };
    }
    // Whom it is about: a member of the organization, else nobody.
    const about = input.aboutUserId
      ? ((await db.execute(sql`SELECT user_id FROM organization_memberships WHERE organization_id = ${input.organizationId}::uuid AND user_id::text = ${input.aboutUserId}`)).rows[0] as { user_id: string } | undefined)?.user_id ?? null
      : null;
    // A task to a manager or a person is about someone; one to a department needs the department.
    if ((target === 'manager' || target === 'person') && !about) return { ok: false, error: 'unknown-person' };
    const taskData = input.data && typeof input.data === 'object' ? JSON.stringify(input.data) : null;

    const existing = (
      await db.execute(
        sql`SELECT id, subject, due_date::text AS due_date, status, archived_at, target_department_id, target_kind, assignee_user_id FROM flows
            WHERE organization_id = ${input.organizationId} AND source_key = ${input.key}`,
      )
    ).rows as { id: string; subject: string; due_date: string | null; status: string; archived_at: string | null; target_department_id: string | null; target_kind: string; assignee_user_id: string | null }[];
    const old = existing[0];
    // A type with its own steps: the task goes through them (the workflow decides who does what).
    const flowType = typeof input.flowType === 'string' && input.flowType.trim() ? input.flowType.trim() : null;
    const viaWorkflow = !!flowType && !!this.workflows && !!(await this.workflows.ownConfig(db, input.organizationId, FLOW_STEPS_KIND, flowType));
    if (!viaWorkflow && target === 'department' && !departmentId) return { ok: false, error: 'unknown-department' };
    // Without steps: to the department, or to the manager of / the person it is about.
    const freeKind: 'department' | 'manager' | 'person' = target;
    const freeDepartment = freeKind === 'department' ? departmentId : null;
    if (old) {
      if (old.status === 'resolved' || old.archived_at) return { ok: true, id: old.id, created: false, changed: false };
      // Its kind got a type with steps since it opened, and nobody took it yet: from now on it goes through them.
      if (viaWorkflow && old.target_kind === 'department' && old.status === 'open' && !old.assignee_user_id) {
        await db.execute(sql`UPDATE flows SET target_kind = 'workflow', target_department_id = NULL, flow_type = ${flowType}, last_activity_at = ${sqlNow()} WHERE id = ${old.id}`);
        void this.versions.record('flows', old.id, 'update_delta', null, { target_kind: 'workflow', flow_type: flowType }).catch(() => {});
        await this.startTaskWorkflow(db, input.organizationId, old.id, flowType!, subject, input.confidential === true, message, input.aboutUserId ?? null);
      }
      // Confidentiality follows the source's wish (also for tasks opened before it asked for it).
      await db.execute(sql`UPDATE flows SET confidential = ${input.confidential === true} WHERE id = ${old.id} AND confidential <> ${input.confidential === true}`);
      // Whom it is about, its values and where it opens follow the source (also for tasks opened before it said so).
      await db.execute(sql`UPDATE flows SET about_user_id = ${about}, task_data = ${taskData}::jsonb, source_section = ${input.section ?? null} WHERE id = ${old.id}
                           AND (about_user_id IS DISTINCT FROM ${about}::uuid OR task_data IS DISTINCT FROM ${taskData}::jsonb OR source_section IS DISTINCT FROM ${input.section ?? null})`);
      // A task that went through its type's steps keeps its steps: no department to move it to.
      const changed = old.subject !== subject || old.due_date !== due || (old.target_kind === 'department' && freeDepartment !== null && old.target_department_id !== freeDepartment);
      if (!changed) return { ok: true, id: old.id, created: false, changed: false };
      await db.execute(
        sql`UPDATE flows SET subject = ${subject}, due_date = ${due}::date,
              target_department_id = CASE WHEN target_kind = 'department' AND ${freeDepartment}::uuid IS NOT NULL THEN ${freeDepartment}::uuid ELSE target_department_id END, last_activity_at = ${sqlNow()},
              overdue_alerted_at = CASE WHEN due_date IS DISTINCT FROM ${due}::date THEN NULL ELSE overdue_alerted_at END
            WHERE id = ${old.id}`,
      );
      await db.execute(
        sql`INSERT INTO flow_messages (flow_id, author_user_id, kind, data, posted_at)
            VALUES (${old.id}, NULL, 'event', ${JSON.stringify({ details: { due_date: due, subject } })}::jsonb, ${sqlNow()})`,
      );
      void this.versions.record('flows', old.id, 'update_delta', null, { subject, due_date: due }).catch(() => {});
      return { ok: true, id: old.id, created: false, changed: true };
    }

    const inserted = (
      await db.execute(
        sql`INSERT INTO flows (organization_id, requester_user_id, about_user_id, task_data, target_kind, target_department_id, flow_type, subject, due_date, source, source_key, source_section, confidential, opened_at, last_activity_at)
            VALUES (${input.organizationId}, NULL, ${about}, ${taskData}::jsonb, ${viaWorkflow ? 'workflow' : freeKind}, ${viaWorkflow ? null : freeDepartment}::uuid,
                    ${viaWorkflow ? flowType : null}, ${subject}, ${due}::date, ${input.source}, ${input.key}, ${input.section ?? null},
                    ${input.confidential === true}, ${sqlNow()}, ${sqlNow()})
            ON CONFLICT (organization_id, source_key) WHERE source_key IS NOT NULL DO NOTHING
            RETURNING id`,
      )
    ).rows as { id: string }[];
    if (inserted.length === 0) {
      // Another run opened it at the same moment.
      const again = (await db.execute(sql`SELECT id FROM flows WHERE organization_id = ${input.organizationId} AND source_key = ${input.key}`)).rows as { id: string }[];
      return { ok: true, id: again[0]?.id ?? '', created: false, changed: false };
    }
    const id = inserted[0].id;
    await db.execute(sql`INSERT INTO flow_messages (flow_id, author_user_id, kind, body, posted_at) VALUES (${id}, NULL, 'message', ${message}, ${sqlNow()})`);
    void this.versions.record('flows', id, 'insert', null, { source: input.source, source_key: input.key, subject, due_date: due, message, about_user_id: about, flow_type: viaWorkflow ? flowType : null }).catch(() => {});
    if (viaWorkflow) {
      await this.startTaskWorkflow(db, input.organizationId, id, flowType!, subject, input.confidential === true, message, input.aboutUserId ?? null);
      return { ok: true, id, created: true, changed: true };
    }
    const handlers = await this.handlerIds(db, {
      organization_id: input.organizationId,
      requester_user_id: null,
      target_kind: freeKind,
      target_department_id: freeDepartment,
      about_user_id: about,
    });
    await this.notifications
      .notifyMany({
        organizationId: input.organizationId,
        recipientUserIds: handlers,
        type: 'flow.created',
        title: noticeSubject({ subject, confidential: input.confidential }),
        text: { key: 'notice.flow.task', vars: { subject: subjectValue({ subject, confidential: input.confidential }) } },
        body: input.confidential ? undefined : message.slice(0, 200),
        sourceTable: 'flows',
        sourceTableUuid: id,
        data: { requestId: id },
      })
      .catch(() => {});
    return { ok: true, id, created: true, changed: true };
  }

  /**
   * Starts a task's type's steps: the first is assigned and notified by the engine; nobody submitted it (the system
   * did). The person it is about is kept for the steps that go to them (`about`) or to their manager.
   */
  private async startTaskWorkflow(db: Db, orgId: string, id: string, flowType: string, subject: string, confidential: boolean, message: string, aboutUserId: string | null): Promise<void> {
    await this.workflows?.start(db, {
      kind: FLOW_STEPS_KIND, variant: flowType, organizationId: orgId, sourceTableUuid: id, actorUserId: null,
      workflowData: aboutUserId ? { aboutUserId } : {},
      notification: {
        title: noticeSubject({ subject, confidential }),
        text: { key: 'notice.flow.task', vars: { subject: subjectValue({ subject, confidential }) } },
        body: confidential ? undefined : message.slice(0, 200),
      },
    });
  }

  /**
   * A module did the work of a step that names its action (WorkflowStepConfig.action, e.g. billing's invoice sent):
   * on the organization's open flows whose data hold `match` (the trigger's data, e.g. `{ subprojectId }`), the
   * pending step is done by `userId` while its action is one of `actions`, the next one too (sending an invoice the
   * lead never handed over does the lead's step as well). The module authorized `userId` for the work. Returns how
   * many steps it did.
   */
  async completeAction(db: Db, orgId: string, input: { actions: readonly string[]; match: Record<string, string>; userId: string }): Promise<number> {
    if (!this.workflows || !input.actions.length || !Object.keys(input.match).length) return 0;
    const flows = (await db.execute(sql`SELECT id FROM flows WHERE organization_id = ${orgId}::uuid AND status <> 'resolved' AND archived_at IS NULL
      AND target_kind = 'workflow' AND task_data @> ${JSON.stringify(input.match)}::jsonb`)).rows as { id: string }[];
    let done = 0;
    for (const f of flows) {
      // At most as many steps as a flow has (each round does one or stops).
      for (let round = 0; round < 20; round++) {
        const [w] = (await db.execute(sql`SELECT w.step, COALESCE(w.steps, d.steps) AS steps FROM workflows w
          JOIN workflow_definitions d ON d.workflow_def_id = w.workflow_def_id
          WHERE w.source_table = 'flows' AND w.source_table_uuid = ${f.id}::uuid AND w.step_status = 'pending'
          ORDER BY w.workflow_started DESC NULLS LAST LIMIT 1`)).rows as { step: string; steps: { key: string; action?: string; label?: string; labels?: unknown; blocks?: unknown }[] | null }[];
        const step = w && Array.isArray(w.steps) ? w.steps.find((s) => s.key === w.step) : undefined;
        if (!step?.action || !input.actions.includes(step.action)) break;
        if (!(await this.workflows.completeStep(db, 'flows', f.id, w.step, input.userId))) break;
        // The thread says who did it, as a click on "Erledigt" would (the step's own action did not run): the steps'
        // view shows it done by them, not skipped.
        const event = { workflow: 'done', step: { key: step.key, label: step.label ?? step.key, ...(step.labels ? { labels: step.labels } : {}), ...(step.blocks ? { blocks: step.blocks } : {}) } };
        await db.execute(sql`INSERT INTO flow_messages (flow_id, author_user_id, kind, data, posted_at)
          VALUES (${f.id}::uuid, ${input.userId}::uuid, 'event', ${JSON.stringify(event)}::jsonb, ${sqlNow()})`);
        done++;
      }
    }
    return done;
  }

  /**
   * Resolves the open tasks of `source` whose key is not in `keep` (what they were about is gone, e.g.
   * an absence shortened), only those due on or after `dueFrom` (past ones stay for the handlers).
   * Returns how many it resolved.
   */
  /** Of a source's tasks with these keys, the resolved ones and when (for a plugin that keeps its own checklist). */
  async resolvedTasks(db: Db, orgId: string, source: string, keys: readonly string[]): Promise<{ key: string; resolvedAt: string | null }[]> {
    if (!keys.length) return [];
    const rows = await db.execute(sql`SELECT source_key, resolved_at FROM flows WHERE organization_id = ${orgId}::uuid AND source = ${source}
      AND source_key = ANY(${`{${keys.map((k) => `"${k.replace(/["\\]/g, '')}"`).join(',')}}`}::text[]) AND status = 'resolved'`);
    return (rows.rows as { source_key: string; resolved_at: string | null }[]).map((r) => ({ key: r.source_key, resolvedAt: r.resolved_at }));
  }

  /** The keys of a source's tasks not resolved yet (optionally: not starting with `exceptPrefix`). */
  async openTaskKeys(db: Db, orgId: string, source: string, exceptPrefix?: string): Promise<string[]> {
    const except = exceptPrefix ? sql`AND left(source_key, ${exceptPrefix.length}) <> ${exceptPrefix}` : sql``;
    const rows = await db.execute(sql`SELECT source_key FROM flows WHERE organization_id = ${orgId}::uuid AND source = ${source} AND status <> 'resolved' ${except}`);
    return (rows.rows as { source_key: string }[]).map((r) => r.source_key);
  }

  async closeTasks(db: Db, orgId: string, source: string, keep: readonly string[], dueFrom: string, keyPrefix?: string): Promise<number> {
    const keepList = `{${keep.map((k) => `"${k.replace(/["\\]/g, '')}"`).join(',')}}`;
    // Only the keys under a prefix (one trigger's flows), else all of the source's.
    const prefixed = keyPrefix ? sql`AND left(source_key, ${keyPrefix.length}) = ${keyPrefix}` : sql``;
    const closed = (
      await db.execute(
        sql`UPDATE flows SET status = 'resolved', resolved_at = ${sqlNow()}, last_activity_at = ${sqlNow()}
            WHERE organization_id = ${orgId} AND source = ${source} AND status <> 'resolved' AND archived_at IS NULL
              AND (due_date IS NULL OR due_date >= ${dueFrom}::date) AND NOT (source_key = ANY(${keepList}::text[])) ${prefixed}
            RETURNING id`,
      )
    ).rows as { id: string }[];
    for (const r of closed) {
      // A task going through its type's steps: its workflow ends with it.
      await this.workflows?.withdraw(db, 'flows', r.id, null as unknown as string).catch(() => false);
      await db.execute(
        sql`INSERT INTO flow_messages (flow_id, author_user_id, kind, data, posted_at) VALUES (${r.id}, NULL, 'event', ${JSON.stringify({ status: 'resolved', obsolete: true })}::jsonb, ${sqlNow()})`,
      );
      void this.versions.record('flows', r.id, 'update_delta', null, { status: 'resolved', obsolete: true }).catch(() => {});
    }
    return closed.length;
  }

  /**
   * Mails the handlers (the assignee, else everyone who handles it) of each open request whose due
   * date has passed in its organization's time zone, once per due date, and notifies them.
   */
  async alertOverdue(now: Date = clock.now()): Promise<number> {
    const db = this.db.getDb();
    if (!db || this.running) return 0;
    this.running = true;
    let sent = 0;
    try {
      // Claim them first, so a second instance or the next tick never mails twice.
      const due = (
        await db.execute(
          sql`UPDATE flows SET overdue_alerted_at = ${sqlNow()}
              WHERE due_date < (${now.toISOString()}::timestamptz AT TIME ZONE ${sqlOrgZone(sql`flows.organization_id`)})::date AND overdue_alerted_at IS NULL AND status <> 'resolved' AND archived_at IS NULL
              RETURNING id, organization_id, requester_user_id, about_user_id, target_kind, target_department_id, assignee_user_id, subject, confidential, urgent, due_date::text AS due_date,
                (SELECT o.country FROM organizations o WHERE o.id = flows.organization_id) AS country`,
        )
      ).rows as unknown as (FlowTarget & { id: string; assignee_user_id: string | null; subject: string; confidential: boolean; urgent: boolean; due_date: string; country: string })[];
      for (const r of due) {
        if (!(await this.enabled(db, r.organization_id))) continue;
        const handlers = !r.assignee_user_id || r.urgent ? await this.handlerIds(db, r) : [];
        const recipients = overdueRecipients(r.assignee_user_id, handlers, r.urgent);
        if (recipients.length === 0) continue;
        const users = (
          await db.execute(
            sql`SELECT u.id, u.email, u.locale FROM users u
                JOIN organization_memberships m ON m.user_id = u.id AND m.organization_id = ${r.organization_id} AND m.status = 'active'
                WHERE u.id IN (${sql.join(recipients.map((x) => sql`${x}`), sql`, `)})`,
          )
        ).rows as { id: string; email: string | null; locale: string | null }[];
        for (const u of users) {
          const mail = overdueMail(r, u.locale, r.country);
          await this.notifications
            .notifyMany({
              organizationId: r.organization_id,
              recipientUserIds: [u.id],
              type: 'flow.overdue',
              title: mail.title,
              sourceTable: 'flows',
              sourceTableUuid: r.id,
              data: { requestId: r.id },
            })
            .catch(() => {});
          if (!u.email) continue;
          try {
            await sendMail({ to: u.email, subject: mail.subject, text: mail.text, organizationId: r.organization_id }, 15_000);
            sent++;
          } catch (err) {
            this.log.warn(`overdue alert for request ${r.id} to ${u.id} failed: ${err instanceof Error ? err.message : err}`);
          }
        }
      }
    } catch (err) {
      this.log.error(`overdue alerts failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      this.running = false;
    }
    return sent;
  }
  /**
   * An urgent flow nobody has taken (open, no assignee) for URGENT_UNTAKEN_MS reminds everyone who handles it, once
   * (`urgent_alerted_at`), with a notification and a mail; a confidential one names neither subject nor text.
   */
  async alertUrgentUntaken(now: Date = clock.now()): Promise<number> {
    const db = this.db.getDb();
    if (!db || this.running) return 0;
    this.running = true;
    let sent = 0;
    try {
      const since = new Date(now.getTime() - URGENT_UNTAKEN_MS).toISOString();
      // Claim them first, so a second instance or the next tick never mails twice.
      const waiting = (
        await db.execute(
          sql`UPDATE flows SET urgent_alerted_at = ${sqlNow()}
              WHERE urgent AND urgent_alerted_at IS NULL AND status = 'open' AND assignee_user_id IS NULL AND archived_at IS NULL
                AND target_kind IN ('manager', 'department', 'person') AND opened_at <= ${since}::timestamptz
              RETURNING id, organization_id, requester_user_id, about_user_id, target_kind, target_department_id, subject, confidential`,
        )
      ).rows as unknown as (FlowTarget & { id: string; subject: string; confidential: boolean })[];
      for (const r of waiting) {
        if (!(await this.enabled(db, r.organization_id))) continue;
        const recipients = (await this.handlerIds(db, r)).filter((id) => id !== r.requester_user_id);
        if (recipients.length === 0) continue;
        const users = (
          await db.execute(
            sql`SELECT u.id, u.email, u.locale FROM users u
                JOIN organization_memberships m ON m.user_id = u.id AND m.organization_id = ${r.organization_id} AND m.status = 'active'
                WHERE u.id IN (${sql.join(recipients.map((x) => sql`${x}`), sql`, `)})`,
          )
        ).rows as { id: string; email: string | null; locale: string | null }[];
        const form = await orgAddressForm(db, r.organization_id);
        for (const u of users) {
          const mail = urgentUntakenMail(r, u.locale, form);
          await this.notifications
            .notifyMany({ organizationId: r.organization_id, recipientUserIds: [u.id], type: 'flow.urgent', title: mail.title, sourceTable: 'flows', sourceTableUuid: r.id, data: { requestId: r.id } })
            .catch(() => {});
          if (!u.email) continue;
          try {
            await sendMail({ to: u.email, subject: mail.subject, text: mail.text, organizationId: r.organization_id }, 15_000);
            sent++;
          } catch (err) {
            this.log.warn(`urgent reminder for flow ${r.id} to ${u.id} failed: ${err instanceof Error ? err.message : err}`);
          }
        }
      }
    } catch (err) {
      this.log.error(`urgent reminders failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      this.running = false;
    }
    return sent;
  }

}
