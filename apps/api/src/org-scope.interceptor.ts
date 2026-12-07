import { Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { orgScope } from './db.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The organization a route works in: its `:orgId`, or the `:id` of `organizations/:id` (OrgsController); null for
 * the routes of no organization (logins, the caller's organizations, the operators' pages, a record by its own id).
 */
export function orgIdOfRoute(path: string | undefined, params: Record<string, string | undefined> | undefined): string | null {
  const orgId = params?.orgId;
  if (orgId !== undefined) return UUID.test(orgId) ? orgId : null;
  if (path && /\/organizations\/:id(\/|$)/.test(path) && params?.id && UUID.test(params.id)) return params.id;
  return null;
}

/**
 * Row-Level Security for every request of an organization (docs/dev/ACCESS.md "Row-Level Security"): the handler,
 * and whatever it starts, runs in that organization's scope (`orgScope`), so `DbService.getDb()` queries as
 * `app_tenant` for it and the database shows no other organization's rows on the tables with a policy. It does not
 * authorize: the handler's access checks stay; `runAsSystem` leaves the scope where crossing organizations is meant.
 */
@Injectable()
export class OrgScopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    // ORG_SCOPE=off: the emergency brake (every request as the owner again, as before the interceptor).
    if (context.getType() !== 'http' || process.env.ORG_SCOPE === 'off') return next.handle();
    const req = context.switchToHttp().getRequest<{ route?: { path?: string }; params?: Record<string, string> }>();
    const orgId = orgIdOfRoute(req.route?.path, req.params);
    if (!orgId) return next.handle();
    // The handler runs when the observable is subscribed to: subscribe inside the scope.
    return new Observable((subscriber) => orgScope.run({ orgId }, () => next.handle().subscribe(subscriber)));
  }
}
