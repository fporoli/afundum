import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { from, of, switchMap, type Observable } from 'rxjs';
import { DbService } from './db.service';
import { modulesOf } from './modules-of';

/**
 * The core's modules that record (packages/shared/src/modules.ts: workTime, absences, projectTime, customers) take
 * no new records while an organization has them off (a club): switching one off takes its permissions away, but a
 * person's own work time, absences and project time are theirs without a permission, so the writes that create or
 * submit them, and every write about customers and balances, are refused here as `{ ok: false, error: 'module-off' }`.
 * Reads stay (other pages read along, e.g. the calendar's absences; without new records there is nothing new to read),
 * as do changes to a record that exists (its own route has no organization; the pages that would make them are gone).
 */
const WRITES: { route: RegExp; module: string }[] = [
  { route: /\/organizations\/:orgId\/(work-time\/check-in|users\/:userId\/work-time|timesheet-periods\/submit)$/, module: 'workTime' },
  { route: /\/organizations\/:orgId\/(balances|balance-years)(\/|$)/, module: 'workTime' },
  { route: /\/organizations\/:orgId\/absences(\/|$)/, module: 'absences' },
  { route: /\/organizations\/:orgId\/(project-time|project-timesheets\/submit)$/, module: 'projectTime' },
  { route: /\/organizations\/:orgId\/customers(\/|$)/, module: 'customers' },
];

/** The module a write to this route needs, or null (a read, or a route of no such module). */
export function moduleOfWrite(method: string, route: string): string | null {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
  return WRITES.find((w) => w.route.test(route))?.module ?? null;
}

@Injectable()
export class ModuleGateInterceptor implements NestInterceptor {
  constructor(private readonly db: DbService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<{ method?: string; route?: { path?: string }; params?: Record<string, string> }>();
    const module = moduleOfWrite(req.method ?? 'GET', req.route?.path ?? '');
    const orgId = req.params?.orgId;
    const db = this.db.getDb();
    if (!module || !orgId || !db) return next.handle();
    return from(modulesOf(db, orgId)).pipe(
      switchMap((modules) => (modules[module] === false ? of({ ok: false, error: 'module-off' }) : next.handle())),
    );
  }
}
