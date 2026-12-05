import { Body, Controller, Get, Param, Put, Query, Req } from '@nestjs/common';
import { isIsoDate } from '@apensum/shared/dates';
import { packText } from '@apensum/shared/country';
import { validateIncapacitySettings } from '@apensum/shared/incapacity';
import { DbService } from './db.service';
import { callerUserId, canSeeUserData, isOrgMember, reachesAll } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { AuditService } from './audit.service';
import { VersionsService } from './versions.service';
import { OrganizationsService } from './organizations.service';
import { EmploymentService } from './employment.service';
import { IncapacityService } from './incapacity.service';
import { orgTimeZone } from './country';
import { todayIn } from './clock';

/** The rules are the people side, as vacation: whoever edits everyone's employment (HR) sets them. */
const EDIT_OBJECT = 'section.people.employment';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Salary continuation in sickness and protection against dismissal (docs/dev/COUNTRIES.md "Incapacity"): the
 * organization's scale and insurance, and a person's status on a day.
 */
@Controller()
export class IncapacityController {
  constructor(
    private readonly db: DbService,
    private readonly incapacity: IncapacityService = new IncapacityService(),
    private readonly audit?: AuditService,
    private readonly versions?: VersionsService,
  ) {}

  /** The country's rules (null: none) and the organization's choice; any member may read them. */
  @Get('organizations/:orgId/incapacity-settings')
  async get(@Param('orgId') orgId: string, @Query('lang') lang: string | undefined, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, law: null, settings: null, canEdit: false };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await isOrgMember(db, orgId, callerId))) return { ok: false, error: 'forbidden' };
    const { country, law, settings } = await this.incapacity.settings(db, orgId);
    const l = lang ?? 'de';
    return {
      ok: true,
      country,
      law: law && {
        scales: law.scales.map((s) => ({ key: s.key, label: packText(s.label, l) })),
        insurance: law.insurance && { ...law.insurance, label: packText(law.insurance.label, l), hint: packText(law.insurance.hint, l) },
        summary: packText(law.summary, l),
      },
      settings,
      canEdit: await reachesAll(db, orgId, callerId, EDIT_OBJECT, 'edit'),
    };
  }

  @Put('organizations/:orgId/incapacity-settings')
  async put(@Param('orgId') orgId: string, @Body() body: unknown, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !(await reachesAll(db, orgId, callerId, EDIT_OBJECT, 'edit'))) return { ok: false, error: 'forbidden' };
    const { country } = await this.incapacity.settings(db, orgId);
    const checked = validateIncapacitySettings(body, country);
    if (!checked.ok) return checked;
    await new OrganizationsService().setSettingsOf(db, orgId, 'incapacity', checked.value);
    void this.audit?.record(orgId, callerId, 'organization.incapacity', 'organization', orgId).catch(() => {});
    void this.versions?.record('organizations', orgId, 'update_delta', callerId, { settings: { incapacity: checked.value } }).catch(() => {});
    return { ok: true, settings: checked.value };
  }

  /** A person's status on `date` (default today), for whoever sees their absences; `law: false` without rules. */
  @Get('organizations/:orgId/people/:userId/incapacity')
  async person(@Param('orgId') orgId: string, @Param('userId') userId: string, @Query('date') dateParam: string | undefined, @Req() req: AuthenticatedRequest) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true, status: null };
    const callerId = req.user ? await callerUserId(db, req.user) : null;
    if (!callerId || !UUID.test(userId) || !(await canSeeUserData(db, orgId, callerId, 'nav.absences', userId))) return { ok: false, error: 'forbidden', status: null };
    const date = isIsoDate(dateParam) ? dateParam : todayIn(await orgTimeZone(db, orgId));
    const [person] = await new EmploymentService().employments(db, orgId, [userId]);
    const calc = person ? await this.incapacity.calculator(db, orgId, [userId]) : null;
    if (!person || !calc) return { ok: true, law: !!calc, date, status: null };
    return { ok: true, law: true, date, settings: calc.settings, status: person.start <= date ? calc.statusOf(person, date) : null };
  }
}
