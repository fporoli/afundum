/**
 * An old site's submenus that its page only draws when someone opens them: read from the page's own scripts, where a
 * menu made in the browser stands as data (`{label:"Club",to:"/verein",links:[{label:"Geschichte",to:"/verein/geschichte"}]}`).
 * The scripts are read as text and never run.
 */
import { MAX_MENU_GROUP } from '@apensum/shared/website';
import { pageKey, type MenuEntry } from './website-import';

/** The most a menu's script may have, how many of them are read and how much of them in all. */
export const MAX_MENU_SCRIPTS = 6;
export const MAX_MENU_SCRIPT_BYTES = 3 * 1024 * 1024;
/** The most entries under one of the menu. */
export const MAX_SUBMENU = 30;

/** A name in a script's data: its key (`label:"Club"`), then the text. */
const NAMED = /(?<![\w$])["']?(label|title|name|text)["']?\s*:\s*(["'`])((?:\\.|(?!\2)[^\\\n]){1,120})\2/g;
const LIBRARY = /(jquery|wp-includes|bootstrap|polyfill|analytics|gtag|recaptcha|cookie|consent|matomo|swiper|slick|elementor|maps?-)/i;
const LABELS = ['title', 'label', 'name', 'heading', 'text'] as const;
const TARGETS = ['to', 'href', 'url', 'path', 'link'] as const;
/** The furthest an entry's object may start before its label, and the longest and deepest one read. */
const REACH = 3_000;
const MAX_OBJECT = 60_000;
const MAX_DEPTH = 14;
/** A label that stands everywhere in a script is looked at so many times and no more. */
const MAX_PLACES = 40;

interface Sub { url: string; label: string; group: string }
type Value = string | Value[] | { [key: string]: Value } | null;

/** Escapes a script writes letters with (`\xfc`, `\u00fc`), as the letters. */
const unescape = (s: string) => s.replace(/\\x([0-9a-f]{2})|\\u([0-9a-f]{4})|\\u\{([0-9a-f]{1,6})\}/gi, (all, a?: string, b?: string, c?: string) => {
  const code = parseInt((a ?? b ?? c)!, 16);
  return code <= 0x10ffff && code >= 0x20 ? String.fromCodePoint(code) : all;
}).replace(/\\(.)/g, '$1');

/** Reads one value of a script's data from `at`: texts, lists and objects as they are, anything else (a number, a name, a call) as null. */
class Reader {
  at: number;
  readonly s: string;
  readonly end: number;
  constructor(s: string, at: number) {
    this.s = s;
    this.at = at;
    this.end = Math.min(s.length, at + MAX_OBJECT);
  }

  private space(): void {
    while (this.at < this.end && /\s/.test(this.s[this.at])) this.at++;
  }

  private text(): string {
    const quote = this.s[this.at++];
    const from = this.at;
    while (this.at < this.end && this.s[this.at] !== quote) this.at += this.s[this.at] === '\\' ? 2 : 1;
    return unescape(this.s.slice(from, this.at++));
  }

  /** Over what is no plain value, up to the `,`, `]` or `}` that ends it. */
  private skip(): void {
    let depth = 0;
    while (this.at < this.end) {
      const ch = this.s[this.at];
      if (ch === '"' || ch === "'" || ch === '`') {
        this.text();
        continue;
      }
      if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') {
        if (!depth) return;
        depth--;
      } else if (ch === ',' && !depth) return;
      this.at++;
    }
  }

  value(depth = 0): Value {
    this.space();
    const ch = this.s[this.at];
    let out: Value = null;
    if (depth < MAX_DEPTH) {
      if (ch === '"' || ch === "'" || ch === '`') out = this.text();
      else if (ch === '[') {
        const list: Value[] = [];
        this.at++;
        while (this.at < this.end) {
          this.space();
          if (this.s[this.at] === ']') { this.at++; break; }
          list.push(this.value(depth + 1));
          this.space();
          if (this.s[this.at] === ',') this.at++;
          else if (this.s[this.at] !== ']') return list;
        }
        out = list;
      } else if (ch === '{') {
        const object: { [key: string]: Value } = Object.create(null) as { [key: string]: Value };
        this.at++;
        while (this.at < this.end) {
          this.space();
          if (this.s[this.at] === '}') { this.at++; break; }
          const quoted = /["'`]/.test(this.s[this.at]);
          const key = quoted ? this.text() : /^[\w$]+/.exec(this.s.slice(this.at, this.at + 80))?.[0] ?? '';
          if (!quoted) this.at += key.length;
          this.space();
          if (key && this.s[this.at] === ':') {
            this.at++;
            object[key] = this.value(depth + 1);
          } else this.skip();
          this.space();
          if (this.s[this.at] === ',') this.at++;
          else if (this.s[this.at] !== '}') return object;
        }
        out = object;
      }
    }
    // A value that goes on (`"a"+b`, `x?1:2`, a call) is none.
    this.space();
    if (this.at < this.end && !/[,\]}]/.test(this.s[this.at])) {
      this.skip();
      return null;
    }
    return out;
  }
}

/** Where the object around `at` starts (the `{` still open there); -1 when it is too far away. */
function objectStart(s: string, at: number): number {
  let depth = 0;
  for (let i = at - 1; i >= Math.max(0, at - REACH); i--) {
    if (s[i] === '}') depth++;
    else if (s[i] === '{') {
      if (!depth) return i;
      depth--;
    }
  }
  return -1;
}

/** An entry's address: its target with the router's parameters filled in (`/teams/$slug`, `/teams/:slug`, `/teams/[slug]`). */
function targetOf(o: { [key: string]: Value }): string | null {
  const raw = TARGETS.map((k) => o[k]).find((v): v is string => typeof v === 'string' && v !== '');
  if (!raw) return null;
  const params = o.params && typeof o.params === 'object' && !Array.isArray(o.params) ? o.params : {};
  const filled = raw.replace(/\$(\w+)|:(\w+)(?=\/|$)|\[(\w+)\]/g, (all, a?: string, b?: string, c?: string) => {
    const v = params[(a ?? b ?? c)!];
    return typeof v === 'string' ? encodeURIComponent(v) : all;
  });
  return /\$\w|\[\w+\]/.test(filled) ? null : filled;
}

const plain = (s: string) => s.replace(/\s+/g, ' ').trim();

/**
 * The menu with the submenus its scripts name: for each entry without one the object that has its name and leads to its
 * page, and in it the entries of the same kind that lead to the site's pages. One that leads to a place on a page
 * (`hash`) gives the page, not its name (the page keeps its own title).
 */
export function submenusFrom(menu: readonly MenuEntry[], scripts: readonly string[], base: string, siteHost: string): MenuEntry[] {
  const top = new Set(menu.map((m) => m.url));
  const taken = new Set(top);
  const wanted = new Set(menu.filter((m) => !m.children.length).map((m) => m.label));
  // Where each entry's name stands in the scripts, looked for once.
  const places = new Map<string, { s: string; key: string; at: number }[]>();
  for (const s of scripts) {
    for (const m of s.matchAll(NAMED)) {
      const label = plain(unescape(m[3]));
      const known = places.get(label) ?? [];
      if (wanted.has(label) && known.length < MAX_PLACES) places.set(label, [...known, { s, key: m[1], at: m.index }]);
    }
  }
  return menu.map((entry) => {
    let best: Sub[] = [];
    for (const { s, key, at } of entry.children.length ? [] : places.get(entry.label) ?? []) {
      const start = objectStart(s, at);
      const own = start < 0 ? null : new Reader(s, start).value();
      if (!own || typeof own !== 'object' || Array.isArray(own)) continue;
      const target = targetOf(own);
      if (target && pageKey(target, base, siteHost) !== entry.url) continue;
      const found = new Map<string, Sub>();
      const walk = (v: Value, group: string) => {
        if (Array.isArray(v)) return v.forEach((x) => walk(x, group));
        if (!v || typeof v !== 'object') return;
        const label = v[key];
        const to = v === own ? null : targetOf(v);
        const url = to && typeof label === 'string' && plain(label) ? pageKey(to, base, siteHost) : null;
        if (url && url !== entry.url && !top.has(url)) {
          const place = (typeof v.hash === 'string' && v.hash !== '') || to!.includes('#');
          const known = found.get(url);
          if (!known || (!known.label && !place)) found.set(url, { url, label: place ? '' : plain(label as string).slice(0, 80), group: known?.group ?? group });
        }
        // A title that leads nowhere over a list: a group of the submenu.
        const title = v === own || to ? undefined : LABELS.map((k) => v[k]).find((t): t is string => typeof t === 'string' && plain(t) !== '');
        for (const x of Object.values(v)) walk(x, title ? plain(title).slice(0, MAX_MENU_GROUP) : group);
      };
      walk(own, '');
      if (found.size > best.length) best = [...found.values()];
    }
    const children = best.filter((k) => !taken.has(k.url)).slice(0, MAX_SUBMENU);
    for (const k of children) taken.add(k.url);
    // One title over all of them says nothing the entry does not say.
    const grouped = new Set(children.map((k) => k.group)).size > 1;
    return children.length ? { ...entry, children: children.map(({ url, label, group }) => ({ url, label, children: [], ...(grouped && group ? { group } : {}) })) } : entry;
  });
}

/** The page's own scripts that may hold its menu: from its host, without the usual libraries, the page's modules first. */
export function menuScripts(html: string, pageUrl: string): string[] {
  const out: { url: string; module: boolean }[] = [];
  for (const m of html.matchAll(/<script\b([^>]*)>/gi)) {
    const src = /\ssrc\s*=\s*["']?([^"'\s>]+)/i.exec(m[1])?.[1];
    if (!src) continue;
    try {
      const url = new URL(src.replace(/&amp;/g, '&'), pageUrl);
      if (!/^https?:$/.test(url.protocol) || url.hostname !== new URL(pageUrl).hostname || LIBRARY.test(url.pathname)) continue;
      if (!out.some((o) => o.url === url.toString())) out.push({ url: url.toString(), module: /type\s*=\s*["']?module/i.test(m[1]) });
    } catch {
      // An address that is none.
    }
  }
  return out.sort((a, b) => Number(b.module) - Number(a.module)).slice(0, MAX_MENU_SCRIPTS).map((o) => o.url);
}
