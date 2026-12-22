import { Injectable, Logger, type Type } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { CamtCreditEntry } from '@apensum/shared/camt';
import type { Db } from './db.service';
import type { AuthenticatedRequest } from './jwt.guard';
import { modulesOf } from './modules-of';

/** What a module that takes payments made of one credit: it pays one of its bills, or it was taken before. */
export interface PaymentClaim {
  externalId: string;
  status: 'matched' | 'duplicate';
  /** What it pays, as people read it ("Rechnung 17 · Druckerei Muster AG"). */
  label: string;
}

/** The call's context: the importing person's request, for the module's controller methods (`@Req()`). */
export interface PaymentTakerContext {
  db: Db;
  orgId: string;
  req: AuthenticatedRequest;
  /** A controller or provider of the app, the plugin's own included, by its class. */
  get<T>(type: Type<T>): T;
}

/**
 * A module that takes payments to its bills (a plugin's `paymentTaker`, docs/PLUGINS.md "Payments"): the bank import of
 * the books (the accounting module) hands it the credits of a bank file, so a file is read once. Without `apply` it
 * says which credits are its own; with `apply` it records them as paid, as its own import does (idempotent by the
 * credit's `externalId`). It calls its controllers as the importing person, so their checks run: a person who may not
 * take its payments gets nothing claimed (`ok: false`).
 */
export interface PaymentTaker {
  credits(ctx: PaymentTakerContext, credits: readonly CamtCreditEntry[], apply: boolean): Promise<{ ok: true; claims: PaymentClaim[] } | { ok: false; error?: string }>;
}

const TAKERS: { module: string; taker: PaymentTaker }[] = [];

export function registerPaymentTaker(module: string, taker: PaymentTaker): void {
  if (TAKERS.some((t) => t.module === module)) throw new Error(`payment taker ${module} is registered twice`);
  TAKERS.push({ module, taker });
}

export function clearPaymentTakers(): void {
  TAKERS.length = 0;
}

/**
 * The modules that take payments (docs/PLUGINS.md "Payments"): the books' bank import asks them through here, never
 * their tables. A module that is off says nothing; one that fails is logged and left out, so the import goes on.
 */
@Injectable()
export class PaymentTakersService {
  private readonly log = new Logger('PaymentTakers');

  constructor(private readonly moduleRef: ModuleRef) {}

  /** Each claimed credit with the module that claims it (the first that claims it, in the order they registered). */
  async credits(db: Db, orgId: string, req: AuthenticatedRequest, credits: readonly CamtCreditEntry[], apply: boolean): Promise<(PaymentClaim & { module: string })[]> {
    if (!TAKERS.length || !credits.length) return [];
    const modules = await modulesOf(db, orgId);
    const ctx: PaymentTakerContext = { db, orgId, req, get: <T>(type: Type<T>) => this.moduleRef.get(type, { strict: false }) };
    const out: (PaymentClaim & { module: string })[] = [];
    let left = [...credits];
    for (const { module, taker } of TAKERS) {
      if (modules[module] !== true || !left.length) continue;
      try {
        const r = await taker.credits(ctx, left, apply);
        if (!r.ok) continue;
        const mine = new Set(r.claims.map((c) => c.externalId));
        out.push(...r.claims.filter((c) => left.some((e) => e.externalId === c.externalId)).map((c) => ({ ...c, module })));
        left = left.filter((e) => !mine.has(e.externalId));
      } catch (err) {
        this.log.error(`payment taker ${module} failed: ${err instanceof Error ? err.message : err}`);
      }
    }
    return out;
  }
}
