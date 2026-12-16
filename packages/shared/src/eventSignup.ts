// Sign-ups to a date from the website (module "events", docs/dev/FEATURES.md "Events", "Sign-ups"): anyone signs
// up with a name, an address and the organizer's questions (the contact form's kinds); a link by mail confirms it;
// past the seats a confirmed one waits and moves up when another cancels. What the web sends and the API checks.

import { contactParams, contactSpec, CONTACT_FIELD_TYPES, type ContactField } from './website.ts';

export type SignupStatus = 'pending' | 'confirmed' | 'waiting' | 'cancelled';
export const SIGNUP_STATUSES: readonly SignupStatus[] = ['pending', 'confirmed', 'waiting', 'cancelled'];

/** The most seats a date offers. */
export const SIGNUP_CAPACITY_MAX = 10_000;
/** Days after a date ends (its start without an end) until its sign-ups are deleted (`core.signupPurge`). */
export const SIGNUP_KEEP_DAYS = 30;
/** How long the link of an unconfirmed sign-up holds (ms); then it is as if it had not been. */
export const SIGNUP_PENDING_MS = 48 * 60 * 60 * 1000;

/** A date's sign-up as its organizer sets it. */
export interface SignupSettings {
  /** The website takes sign-ups (the date must be on it). */
  open: boolean;
  /** Seats; null: as many as come. */
  capacity: number | null;
  /** The last day to sign up (yyyy-mm-dd, the organization's), '' until it starts. */
  deadline: string;
  /** The questions asked, as the contact form's. */
  fields: ContactField[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Questions as stored or sent, checked as the contact form's are (kinds, lengths, answers; unusable ones left out). */
export function signupFields(raw: unknown): ContactField[] {
  const list = Array.isArray(raw) ? raw : [];
  const fields: ContactField[] = [];
  for (const f of list) {
    const r = (f && typeof f === 'object' ? f : {}) as Record<string, unknown>;
    if (typeof r.type !== 'string' || !(CONTACT_FIELD_TYPES as readonly string[]).includes(r.type) || typeof r.label !== 'string') continue;
    const options = Array.isArray(r.options) ? r.options.filter((o): o is string => typeof o === 'string') : [];
    fields.push({ type: r.type as ContactField['type'], label: r.label, required: r.required === true, options });
  }
  // Through the contact form's own reading: the same limits, the same cleaning.
  return contactSpec(contactParams({ title: '', when: '', fields })).fields;
}

/** A sign-up's settings as the API takes them, checked: the settings, or the error's code. */
export function cleanSignupSettings(raw: unknown): { ok: true; value: SignupSettings } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  let capacity: number | null = null;
  if (r.capacity !== null && r.capacity !== undefined && r.capacity !== '') {
    const n = typeof r.capacity === 'number' ? r.capacity : Number(r.capacity);
    if (!Number.isInteger(n) || n < 1 || n > SIGNUP_CAPACITY_MAX) return { ok: false, error: 'invalid-capacity' };
    capacity = n;
  }
  const deadline = typeof r.deadline === 'string' ? r.deadline.trim() : '';
  if (deadline && (!DAY.test(deadline) || Number.isNaN(Date.parse(`${deadline}T00:00:00Z`)) || !new Date(`${deadline}T00:00:00Z`).toISOString().startsWith(deadline))) {
    return { ok: false, error: 'invalid-date' };
  }
  return { ok: true, value: { open: r.open === true, capacity, deadline, fields: signupFields(r.fields) } };
}

/** Where a sign-up goes when it is confirmed: a seat while there is one, else the waiting list. */
export function signupPlace(capacity: number | null, confirmed: number): 'confirmed' | 'waiting' {
  return capacity === null || confirmed < capacity ? 'confirmed' : 'waiting';
}

/** Seats still free (never below 0); null without a limit. */
export function seatsLeft(capacity: number | null, confirmed: number): number | null {
  return capacity === null ? null : Math.max(0, capacity - confirmed);
}

/**
 * Whether a date takes sign-ups now: opened for them, on the website, not cancelled, not begun, before its deadline
 * (an ISO time, the end of its last day). Times are ISO strings, compared as times.
 */
export function signupTakes(e: { open: boolean; onWebsite: boolean; cancelled: boolean; startsAt: string; deadline: string | null }, now: string): boolean {
  const at = Date.parse(now);
  return e.open && e.onWebsite && !e.cancelled && Date.parse(e.startsAt) > at && (!e.deadline || Date.parse(e.deadline) > at);
}
