import { Injectable, Optional, type OnModuleInit } from '@nestjs/common';
import { JobsService } from './jobs.service';
import { fallBackToFreePlans } from './licenses';
import { sql } from 'drizzle-orm';
import { MODULES } from '@apensum/shared/modules';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { can } from './access';
import { appBaseUrl } from './app-url';
import { DbService, type Db } from './db.service';
import { sendMail } from './mailer';
import { NotificationsService } from './notifications.service';
import { pushToOperator } from './operator-push';
import { CORE_LICENSE, coreLicenseEntry } from './seats';
import { PRODUCT } from '@apensum/shared/product';

/** Days before a license's last day that its reminder goes. */
export const LICENSE_REMINDER_DAYS = 7;
const TICK_MS = 60 * 60 * 1000;

interface Ending {
  organization_id: string;
  organization: string;
  module_id: string;
  valid_until: string;
}

const MAIL: Record<string, { subject: string; text: (org: string, modules: string, day: string, link: string) => string }> = {
  de: {
    subject: `${PRODUCT.name}: Eine Lizenz endet bald`,
    text: (o, m, d, l) => `Für «${o}» endet am ${d} die Lizenz (oder der Test) von: ${m}.\n\nDanach bleibt alles lesbar, ändern lässt sich nichts mehr, bis Sie die Lizenz verlängern: ${l} (Organisationseinstellungen -> Module, «Bestellen» oder «Verlängern»).\n`,
  },
  fr: {
    subject: `${PRODUCT.name} : une licence se termine bientôt`,
    text: (o, m, d, l) => `Pour « ${o} », la licence (ou l’essai) de : ${m} se termine le ${d}.\n\nEnsuite, tout reste lisible mais plus rien ne peut être modifié, jusqu’à ce que vous prolongiez la licence : ${l} (Paramètres de l’organisation -> Modules, « Commander » ou « Prolonger »).\n`,
  },
  it: {
    subject: `${PRODUCT.name}: una licenza sta per scadere`,
    text: (o, m, d, l) => `Per «${o}» la licenza (o la prova) di: ${m} scade il ${d}.\n\nIn seguito tutto resta leggibile, ma nulla si può più modificare, finché non rinnova la licenza: ${l} (Impostazioni organizzazione -> Moduli, «Ordinare» o «Rinnovare»).\n`,
  },
  en: {
    subject: `${PRODUCT.name}: a license ends soon`,
    text: (o, m, d, l) => `For "${o}", the license (or trial) of ${m} ends on ${d}.\n\nAfterwards everything stays readable but nothing can be changed until you renew it: ${l} (Organization Settings -> Modules, "Order" or "Renew").\n`,
  },
};

/** The reminder mail in the reader's language, the day as Switzerland writes it. */
export function licenseReminderMail(locale: string | null | undefined, organization: string, moduleIds: string[], lastDay: string) {
  const m = MAIL[(locale ?? 'de').slice(0, 2)] ?? MAIL.en;
  const [y, mo, d] = lastDay.split('-');
  return { subject: m.subject, text: m.text(organization.replace(/[\r\n]+/g, ' '), moduleIds.join(', '), `${d}.${mo}.${y}`, `${appBaseUrl()}/#/org-settings`) };
}

/**
 * A week before a license (or trial) ends (organization_licenses `reminded_for`, 142): whoever edits the
 * organization's settings gets the bell and a mail, the operators the bell and the push (no names). Once per end; a
 * renewal that sets another end reminds again. After the last day the module is read only (readOnlyModules). Hourly,
 * best effort; licenses are contracts in real time.
 */
@Injectable()
export class LicenseRemindersService implements OnModuleInit {

  constructor(
    private readonly dbService: DbService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly jobs?: JobsService,
  ) {}

  onModuleInit(): void {
    this.jobs?.register({ name: 'core.licenseReminders', everyMs: TICK_MS, envSwitch: 'LICENSE_REMINDERS', run: () => this.run() });
    // A license of a module with a free plan that ended (a paid plan not renewed, a trial) falls back to that plan.
    this.jobs?.register({ name: 'core.freePlans', everyMs: TICK_MS, run: async () => { const db = this.dbService.getDb(); if (db) await fallBackToFreePlans(db); } });
  }

  /** One pass: every license ending within LICENSE_REMINDER_DAYS not reminded for that end yet. Returns how many. */
  async run(): Promise<number> {
    const db = this.dbService.getDb();
    if (!db) return 0;
    const ending = (await db.execute(sql`
      SELECT l.organization_id, o.name AS organization, l.module_id, l.valid_until::text AS valid_until
      FROM organization_licenses l JOIN organizations o ON o.id = l.organization_id
      WHERE l.valid_until IS NOT NULL AND l.organization_id <> ${OPERATOR_ORG_ID}
        AND l.valid_until >= (now() AT TIME ZONE 'Europe/Zurich')::date -- real time: licenses are contracts in real time
        AND l.valid_until <= (now() AT TIME ZONE 'Europe/Zurich')::date + ${LICENSE_REMINDER_DAYS}::int -- real time: licenses are contracts in real time
        AND l.reminded_for IS DISTINCT FROM l.valid_until
      ORDER BY l.organization_id, l.valid_until`)).rows as unknown as Ending[];
    const known = new Set(MODULES.filter((m) => m.licensed).map((m) => m.id));
    // More people than a hosted instance's free test (seats.ts) is a license that ends too.
    if (coreLicenseEntry()) known.add(CORE_LICENSE);
    // One mail per organization and day, naming its modules.
    const groups = new Map<string, Ending[]>();
    for (const e of ending.filter((x) => known.has(x.module_id))) {
      const key = `${e.organization_id}|${e.valid_until}`;
      groups.set(key, [...(groups.get(key) ?? []), e]);
    }
    for (const list of groups.values()) await this.remind(db, list);
    return [...groups.values()].reduce((n, l) => n + l.length, 0);
  }

  private async remind(db: Db, list: Ending[]): Promise<void> {
    const { organization_id: orgId, organization, valid_until: lastDay } = list[0];
    const modules = list.map((e) => e.module_id);
    const [y, mo, d] = lastDay.split('-');
    const day = `${d}.${mo}.${y}`;
    const members = (await db.execute(sql`
      SELECT u.id, u.email::text AS email, u.locale FROM organization_memberships m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = ${orgId}::uuid AND m.status = 'active' AND u.status = 'active'`)).rows as { id: string; email: string; locale: string | null }[];
    const managers: typeof members = [];
    for (const m of members) if (await can(db, orgId, m.id, 'nav.orgSettings', 'edit')) managers.push(m);
    for (const e of list) {
      const caption = e.module_id === CORE_LICENSE ? 'modules.seats' : MODULES.find((m) => m.id === e.module_id)?.caption ?? e.module_id;
      if (managers.length) {
        await this.notifications.notifyMany({
          organizationId: orgId,
          recipientUserIds: managers.map((m) => m.id),
          type: 'license.ending',
          title: 'A license ends soon',
          body: `${e.module_id}: ${lastDay}`,
          sourceTable: 'organization_licenses',
          sourceTableUuid: orgId,
          text: { key: 'notice.licenseEnding', vars: { module: { t: caption }, date: day } },
        }).catch(() => {});
      }
    }
    for (const m of managers) {
      const mail = licenseReminderMail(m.locale, organization, modules, lastDay);
      await sendMail({ to: m.email, subject: mail.subject, text: mail.text, organizationId: orgId }).catch(() => {});
    }
    const operators = (await db.execute(sql`
      SELECT u.id FROM organization_memberships m JOIN users u ON u.id = m.user_id
      WHERE m.organization_id = ${OPERATOR_ORG_ID} AND m.status = 'active' AND u.status = 'active'`)).rows as { id: string }[];
    if (operators.length) {
      await this.notifications.notifyMany({
        organizationId: OPERATOR_ORG_ID,
        recipientUserIds: operators.map((o) => o.id),
        type: 'operator.licenseEnding',
        title: 'A license ends soon',
        body: `${organization}: ${modules.join(', ')}, ${lastDay}`,
        sourceTable: 'organizations',
        sourceTableUuid: orgId,
        text: { key: 'notice.licenseEndingOperator', vars: { organization, modules: modules.join(', '), date: day } },
      }).catch(() => {});
    }
    void pushToOperator({ title: 'Lizenz endet bald', message: 'Eine Lizenz endet in den nächsten 7 Tagen. Details unter Super-Admin -> Lizenzen.', tags: ['hourglass'] });
    await db.execute(sql`
      UPDATE organization_licenses SET reminded_for = valid_until
      WHERE organization_id = ${orgId}::uuid AND module_id = ANY(${`{${modules.join(',')}}`}::text[]) AND valid_until = ${lastDay}::date`);
  }
}
