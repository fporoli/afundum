import { Controller, Get, Param, Req } from '@nestjs/common';
import { callerUserId, isOrgMember } from './access';
import { DbService } from './db.service';
import { historyEntries, historySource, idsIn, type HistoryEntry } from './history';
import { registerCoreHistorySources } from './history-sources';
import type { AuthenticatedRequest } from './jwt.guard';
import { modulesOf } from './modules-of';
import { PeopleService } from './people.service';
import { VersionsService } from './versions.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let coreRegistered = false;

/**
 * A record's history as people read it (history.ts, docs/dev/FEATURES.md "Record history"): only tables the core or a
 * module registered, only the fields they show, only for whoever the table's source lets see the record.
 */
@Controller('organizations/:orgId/history')
export class HistoryController {
  constructor(
    private readonly dbService: DbService,
    private readonly versions: VersionsService,
    private readonly people: PeopleService,
  ) {
    if (!coreRegistered) {
      registerCoreHistorySources();
      coreRegistered = true;
    }
  }

  @Get(':table/:id')
  async history(@Param('orgId') orgId: string, @Param('table') table: string, @Param('id') id: string, @Req() req: AuthenticatedRequest):
    Promise<{ ok: true; entries: HistoryEntry[]; names: Record<string, string> } | { ok: false; error: string }> {
    const db = this.dbService.getDb();
    if (!db) return { ok: true, entries: [], names: {} };
    if (!UUID.test(orgId) || !UUID.test(id)) return { ok: false, error: 'forbidden' };
    const userId = req.user ? await callerUserId(db, req.user) : null;
    if (!userId || !(await isOrgMember(db, orgId, userId))) return { ok: false, error: 'forbidden' };
    // An unknown table answers as a forbidden one: the answer does not tell which tables have a history.
    const source = historySource(table);
    if (!source) return { ok: false, error: 'forbidden' };
    if (source.module && (await modulesOf(db, orgId))[source.module] === false) return { ok: false, error: 'module-off' };
    if (!(await source.access(db, { orgId, userId, id }))) return { ok: false, error: 'forbidden' };

    const recorded = (await this.versions.histories(db, source.table, [id])).get(id) ?? [];
    const entries = historyEntries(recorded, source.fields);
    const names: Record<string, string> = {};
    const peopleIds = new Set([...entries.map((e) => e.by).filter((x): x is string => !!x), ...idsIn(entries, source.people ?? [])]);
    for (const [k, v] of await this.people.names(db, orgId, [...peopleIds])) names[k] = v;
    for (const [field, lookup] of Object.entries(source.refs ?? {})) {
      for (const [k, v] of await lookup(db, orgId, idsIn(entries, [field]))) names[k] = v;
    }
    return { ok: true, entries, names };
  }
}
