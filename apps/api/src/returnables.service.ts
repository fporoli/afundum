import { Injectable, Logger, Optional } from '@nestjs/common';
import type { Db } from './db.service';
import { modulesOf } from './modules-of';
import { VersionsService } from './versions.service';

/**
 * Something a person has from the organization and gives back when they leave (a plugin's `returnables`): a laptop or
 * a key on loan. The module that lends it says what is still out and takes it back; whoever handles a departure (an
 * offboarding checklist) asks the core, never the lender's tables (docs/PLUGINS.md "Returnables").
 */
export interface ReturnableItem {
  /** The lender's kind (its plugin's id), as registered. */
  kind: string;
  id: string;
  /** What it is, as the organization names it (e.g. `Laptop 14" · NB-2024-017`). */
  title: string;
  /** The day it is due back, if the lender set one (YYYY-MM-DD). */
  dueOn: string | null;
}

/** A module's things on loan (ApiPlugin.returnables). */
export interface ReturnableSource {
  /** Its kind (named like the plugin), unique across modules. */
  kind: string;
  /** The module that must be on (and licensed) in the organization; the plugin's own when not given. */
  module?: string;
  /** What the person still has (not returned). */
  open: (db: Db, query: { orgId: string; userId: string }) => Promise<Omit<ReturnableItem, 'kind'>[]>;
  /**
   * Marks one returned on a day, or (null) as out again; false when the organization has no such one. `versions`: to
   * record the change in the lender's history.
   */
  setReturned: (db: Db, query: { orgId: string; id: string; returnedOn: string | null; actorUserId: string }, core: { versions?: VersionsService }) => Promise<boolean>;
}

const SOURCES: ReturnableSource[] = [];

export function registerReturnableSource(source: ReturnableSource): void {
  if (SOURCES.some((s) => s.kind === source.kind)) throw new Error(`returnable kind ${source.kind} is registered twice`);
  SOURCES.push(source);
}

/**
 * The things people have on loan, from every module that lends (docs/PLUGINS.md "Returnables"): a module reads another's
 * loans only through here. A source whose module is off (or not licensed) offers nothing and takes nothing back; one
 * that fails is logged and left out, so a departure goes on without it.
 */
@Injectable()
export class ReturnablesService {
  private readonly log = new Logger('Returnables');

  constructor(@Optional() private readonly versions?: VersionsService) {}

  private async sources(db: Db, orgId: string): Promise<ReturnableSource[]> {
    if (!SOURCES.length) return [];
    const modules = await modulesOf(db, orgId);
    return SOURCES.filter((s) => !s.module || modules[s.module] === true);
  }

  /** What the person still has, from every lender that is on. */
  async open(db: Db, orgId: string, userId: string): Promise<ReturnableItem[]> {
    const out: ReturnableItem[] = [];
    for (const s of await this.sources(db, orgId)) {
      try {
        out.push(...(await s.open(db, { orgId, userId })).map((i) => ({ ...i, kind: s.kind })));
      } catch (err) {
        this.log.error(`returnables ${s.kind} failed: ${err instanceof Error ? err.message : err}`);
      }
    }
    return out;
  }

  /** Marks one returned (or out again); false when its lender is off, unknown or has no such one. */
  async setReturned(db: Db, orgId: string, ref: { kind: string; id: string }, returnedOn: string | null, actorUserId: string): Promise<boolean> {
    const s = (await this.sources(db, orgId)).find((x) => x.kind === ref.kind);
    if (!s) return false;
    try {
      return await s.setReturned(db, { orgId, id: ref.id, returnedOn, actorUserId }, { versions: this.versions });
    } catch (err) {
      this.log.error(`returnables ${s.kind} failed: ${err instanceof Error ? err.message : err}`);
      return false;
    }
  }
}
