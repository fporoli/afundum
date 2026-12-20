import { Injectable, Optional, type OnModuleInit } from '@nestjs/common';
import { JobsService } from './jobs.service';
import { fallBackToFreePlans } from './licenses';
import { sql } from 'drizzle-orm';
import { MODULES, type ModuleDefinition } from '@apensum/shared/modules';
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

/** The reminder's words: `head` names the modules and the day; after it, what happens to those without and with a free plan. */
const MAIL: Record<string, { subject: string; head: (org: string, modules: string, day: string) => string; readOnly: (modules: string) => string; freePlan: (modules: string) => string; renew: (link: string) => string }> = {
  de: {
    subject: `${PRODUCT.name}: Eine Lizenz endet bald`,
    head: (o, m, d) => `Für «${o}» endet am ${d} die Lizenz (oder der Test) von: ${m}.`,
    readOnly: (m) => `Danach bleibt bei ${m} alles lesbar, ändern lässt sich nichts mehr, bis Sie die Lizenz verlängern.`,
    freePlan: (m) => `Danach gilt für ${m} wieder der Gratis-Plan mit seinen Grenzen (z. B. wie viele Mitglieder dazukommen können); alle Daten bleiben und lassen sich weiter bearbeiten.`,
    renew: (l) => `Verlängern oder bestellen: ${l} (Organisationseinstellungen -> Module, «Bestellen» oder «Verlängern»).`,
  },
  fr: {
    subject: `${PRODUCT.name} : une licence se termine bientôt`,
    head: (o, m, d) => `Pour « ${o} », la licence (ou l’essai) de : ${m} se termine le ${d}.`,
    readOnly: (m) => `Ensuite, pour ${m}, tout reste lisible mais plus rien ne peut être modifié, jusqu’à ce que vous prolongiez la licence.`,
    freePlan: (m) => `Ensuite, ${m} repasse à l’offre gratuite avec ses limites (p. ex. combien de membres peuvent s’ajouter) ; toutes les données restent et peuvent toujours être modifiées.`,
    renew: (l) => `Prolonger ou commander : ${l} (Paramètres de l’organisation -> Modules, « Commander » ou « Prolonger »).`,
  },
  it: {
    subject: `${PRODUCT.name}: una licenza sta per scadere`,
    head: (o, m, d) => `Per «${o}» la licenza (o la prova) di: ${m} scade il ${d}.`,
    readOnly: (m) => `In seguito, per ${m}, tutto resta leggibile, ma nulla si può più modificare, finché non rinnova la licenza.`,
    freePlan: (m) => `In seguito ${m} torna al piano gratuito con i suoi limiti (p. es. quanti soci possono aggiungersi); tutti i dati restano e si possono ancora modificare.`,
    renew: (l) => `Rinnovare o ordinare: ${l} (Impostazioni organizzazione -> Moduli, «Ordinare» o «Rinnovare»).`,
  },
  en: {
    subject: `${PRODUCT.name}: a license ends soon`,
    head: (o, m, d) => `For "${o}", the license (or trial) of ${m} ends on ${d}.`,
    readOnly: (m) => `Afterwards everything in ${m} stays readable but nothing can be changed until you renew the license.`,
    freePlan: (m) => `Afterwards ${m} goes back to the free plan with its limits (e.g. how many members can be added); all data stays and can still be changed.`,
    renew: (l) => `Renew or order: ${l} (Organization Settings -> Modules, "Order" or "Renew").`,
  },
};

/**
 * The reminder mail in the reader's language, the day as Switzerland writes it. A module with a free plan (`freePlan`,
 * modules.ts) goes back to it when its license ends (licenses.ts fallBackToFreePlans); the others become read only.
 */
export function licenseReminderMail(locale: string | null | undefined, organization: string, moduleIds: string[], lastDay: string, catalogue: readonly ModuleDefinition[] = MODULES) {
  const m = MAIL[(locale ?? 'de').slice(0, 2)] ?? MAIL.en;
  const [y, mo, d] = lastDay.split('-');
  const free = moduleIds.filter((id) => catalogue.some((x) => x.id === id && x.freePlan));
  const readOnly = moduleIds.filter((id) => !free.includes(id));
  const text = [
    m.head(organization.replace(/[\r\n]+/g, ' '), moduleIds.join(', '), `${d}.${mo}.${y}`),
    ...(readOnly.length ? [m.readOnly(readOnly.join(', '))] : []),
    ...(free.length ? [m.freePlan(free.join(', '))] : []),
    m.renew(`${appBaseUrl()}/#/org-settings`),
  ].join('\n\n');
  return { subject: m.subject, text: `${text}\n` };
}

/**
 * A week before a license (or trial) ends (organization_licenses `reminded_for`, 142): whoever edits the
 * organization's settings gets the bell and a mail, the operators the bell and the push (no names). Once per end; a
 * renewal that sets another end reminds again. After the last day the module is read only (readOnlyModules), or back on its free plan (`freePlan`). Hourly,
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
