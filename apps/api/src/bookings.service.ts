import { Injectable, Logger } from '@nestjs/common';
import { grantedScopes } from '@apensum/shared/permissions';
import { sortBookings, type BookingLine, type SourcedBookingLine } from '@apensum/shared/bookings';
import type { Db } from './db.service';
import { modulesOf } from './modules-of';
import { permissionIdsOf } from './access';

/** The languages a source writes its lines' descriptions in. */
export const BOOKING_LANGS = ['de', 'fr', 'it', 'en'] as const;
export type BookingLang = (typeof BOOKING_LANGS)[number];

/** What a source answers: its lines, or why it has none (a text key of the plugin's dictionaries, with its values). */
export type BookingSourceResult =
  | { ok: true; lines: BookingLine[] }
  | { ok: false; problem: { key: string; vars?: Record<string, string> } };

/**
 * What a module hands over to the organization's accounting (ApiPlugin.bookings): e.g. billing's invoices and
 * payments, the expenses' payment runs. The core's booking export (docs/dev/FEATURES.md "Booking export") puts the
 * sources' lines of a period into one file; a later accounting module takes the same lines.
 */
export interface BookingSource {
  /** Unique across modules, named like the plugin (`billing`); the CSV's Source column. */
  key: string;
  /** Text key of its name on the page (the plugin's dictionaries). */
  caption: string;
  /** The module that must be on (and licensed); the registrar sets the plugin's. */
  module?: string;
  /** Who sees its lines: the caller must hold one of these objects (`see`), e.g. `nav.billing`. */
  objects: readonly string[];
  /** Its lines dated in the period (both days counted), described in `lang`. */
  lines: (db: Db, query: { orgId: string; from: string; to: string; lang: BookingLang }) => Promise<BookingSourceResult>;
}

const SOURCES: BookingSource[] = [];

export function registerBookingSource(source: BookingSource): void {
  if (SOURCES.some((s) => s.key === source.key)) throw new Error(`booking source ${source.key} is registered twice`);
  SOURCES.push(source);
}

/** One source's part of an export, as the page shows it. */
export interface BookingSourcePart {
  key: string;
  caption: string;
  count: number;
  problem: { key: string; vars?: Record<string, string> } | null;
}

/**
 * The booking export's lines (docs/dev/FEATURES.md "Booking export"): of the sources whose module is on and whose
 * objects the caller holds; a source that fails is logged and named, the others still come.
 */
@Injectable()
export class BookingsService {
  private readonly log = new Logger('Bookings');

  /** The sources the caller sees in the organization now. */
  async sources(db: Db, orgId: string, callerId: string): Promise<BookingSource[]> {
    if (!SOURCES.length) return [];
    const [modules, held] = await Promise.all([modulesOf(db, orgId), permissionIdsOf(db, orgId, callerId)]);
    return SOURCES.filter((s) => (!s.module || modules[s.module] === true) && s.objects.some((o) => grantedScopes(held, o, 'see').size > 0));
  }

  async export(db: Db, q: { orgId: string; callerId: string; from: string; to: string; lang: BookingLang }): Promise<{ parts: BookingSourcePart[]; lines: SourcedBookingLine[] }> {
    const parts: BookingSourcePart[] = [];
    const lines: SourcedBookingLine[] = [];
    for (const s of await this.sources(db, q.orgId, q.callerId)) {
      try {
        const r = await s.lines(db, { orgId: q.orgId, from: q.from, to: q.to, lang: q.lang });
        if (r.ok) {
          lines.push(...r.lines.map((l) => ({ ...l, source: s.key })));
          parts.push({ key: s.key, caption: s.caption, count: r.lines.length, problem: null });
        } else {
          parts.push({ key: s.key, caption: s.caption, count: 0, problem: r.problem });
        }
      } catch (err) {
        this.log.error(`bookings ${s.key} failed: ${err instanceof Error ? err.message : err}`);
        parts.push({ key: s.key, caption: s.caption, count: 0, problem: { key: 'bookingExport.sourceFailed' } });
      }
    }
    return { parts, lines: sortBookings(lines) };
  }
}

/**
 * The lines of the sources whose module is on, for the organization's books (the ledger provider books them itself,
 * docs/PLUGINS.md "Ledger"): no caller's permissions; `answered` the sources that gave their lines, `failed` those that
 * could not (their accounts missing, an error), whose entries the books then leave as they are.
 */
export async function bookingLinesForBooks(db: Db, q: { orgId: string; from: string; to: string; lang: BookingLang }): Promise<{ lines: SourcedBookingLine[]; answered: string[]; failed: string[] }> {
  const failed: string[] = [];
  const answered: string[] = [];
  const lines: SourcedBookingLine[] = [];
  if (!SOURCES.length) return { lines, answered, failed };
  const modules = await modulesOf(db, q.orgId);
  for (const s of SOURCES.filter((x) => !x.module || modules[x.module] === true)) {
    try {
      const r = await s.lines(db, q);
      if (r.ok) { lines.push(...r.lines.map((l) => ({ ...l, source: s.key }))); answered.push(s.key); }
      else failed.push(s.key);
    } catch {
      failed.push(s.key);
    }
  }
  return { lines: sortBookings(lines), answered, failed };
}
