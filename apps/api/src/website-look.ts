import { is } from 'css-select';
import { parse as parseSelector, type Selector } from 'css-what';
import type { ChildNode, Document, Element } from 'domhandler';
import { parseDocument } from 'htmlparser2';
import { isDarkColor, relativeLuminance } from '@apensum/shared/branding';
import { cleanSiteLook, type SiteDesign, type SiteFont, type SiteLook } from '@apensum/shared/website';

/**
 * What an old website looks like (docs/dev/FEATURES.md "Website", "The old site's look"): its start page and
 * stylesheets read as a browser would on a computer (cascade, layers, variables, media queries for WIDTH), and from
 * that the few things our designs can take over: colors, typefaces, the titles' style, corners, buttons and the logo.
 * Its CSS itself is never served: it belongs to markup our pages do not have. Pure, no requests.
 */

/** The width the old site is read at. */
const WIDTH = 1280;
/** Bounds for a foreign stylesheet, so reading it never holds the API up. */
const MAX_RULES = 40_000;
const MAX_ELEMENTS = 6_000;
export const MAX_LOOK_CSS_BYTES = 3 * 1024 * 1024;
export const MAX_STYLESHEETS = 40;

// ---- Colors -----------------------------------------------------------------------------------------------------

/** Red, green, blue 0 to 255 and how opaque, 0 to 1. */
export type Rgba = readonly [number, number, number, number];

const NAMED: Readonly<Record<string, string>> = {
  white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', gray: '#808080', grey: '#808080',
  silver: '#c0c0c0', navy: '#000080', teal: '#008080', maroon: '#800000', purple: '#800080', olive: '#808000', lime: '#00ff00', aqua: '#00ffff', cyan: '#00ffff',
  gold: '#ffd700', whitesmoke: '#f5f5f5', darkblue: '#00008b', darkgreen: '#006400', darkred: '#8b0000', crimson: '#dc143c', tomato: '#ff6347', steelblue: '#4682b4',
  lightgray: '#d3d3d3', lightgrey: '#d3d3d3', darkgray: '#a9a9a9', darkgrey: '#a9a9a9', dimgray: '#696969', dimgrey: '#696969', royalblue: '#4169e1', ivory: '#fffff0', beige: '#f5f5dc',
};

const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));

function oklabToRgb(l: number, a: number, b: number, alpha: number): Rgba {
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const out = (c: number) => clamp(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055), 255);
  return [out(4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z), out(-1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z), out(-0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z), alpha];
}

/** A CSS text cut at `sep` outside brackets and quotes. */
function splitOutside(s: string, sep: RegExp): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = '';
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (!depth && sep.test(c)) {
      out.push(s.slice(from, i));
      from = i + 1;
    }
  }
  out.push(s.slice(from));
  return out.map((p) => p.trim()).filter(Boolean);
}

/** A CSS color; null for none this reads (`currentColor`, `inherit`, a rare space). */
export function parseColor(raw: string): Rgba | null {
  const s = raw.trim().toLowerCase();
  if (s === 'transparent') return [0, 0, 0, 0];
  const hex = /^#([0-9a-f]{3,8})$/.exec(NAMED[s] ?? s)?.[1];
  if (hex) {
    if (hex.length === 5 || hex.length === 7) return null;
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
    const at = (i: number) => parseInt(full.slice(i, i + 2), 16);
    return [at(0), at(2), at(4), full.length === 8 ? at(6) / 255 : 1];
  }
  const m = /^([a-z-]+)\((.*)\)$/s.exec(s);
  if (!m) return null;
  if (m[1] === 'color-mix') {
    const parts = splitOutside(m[2], /,/).slice(1).map((p) => {
      const share = /(?:^|\s)([\d.]+)%(?:\s|$)/.exec(p.replace(/\([^)]*\)/g, (x) => ' '.repeat(x.length)));
      return { color: parseColor(share ? p.replace(new RegExp(`(^|\\s)${share[1].replace('.', '\\.')}%(?=\\s|$)`), ' ') : p), share: share ? Number(share[1]) / 100 : null };
    });
    const [a, b] = parts;
    if (parts.length !== 2 || !a.color || !b.color) return null;
    const p = a.share ?? (b.share === null ? 0.5 : 1 - b.share);
    const alpha = a.color[3] * p + b.color[3] * (1 - p);
    if (!alpha) return [0, 0, 0, 0];
    const mix = (i: 0 | 1 | 2) => (a.color![i] * a.color![3] * p + b.color![i] * b.color![3] * (1 - p)) / alpha;
    return [mix(0), mix(1), mix(2), alpha];
  }
  const parts = m[2].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const num = (v: string | undefined, whole: number) => (v === undefined || v === 'none' ? 0 : v.endsWith('%') ? (parseFloat(v) / 100) * whole : parseFloat(v));
  const alpha = parts[3] === undefined ? 1 : clamp(num(parts[3], 1), 1);
  const angle = (v: string) => (v.endsWith('turn') ? parseFloat(v) * 360 : v.endsWith('rad') ? (parseFloat(v) * 180) / Math.PI : parseFloat(v) || 0);
  let out: Rgba | null = null;
  if (m[1] === 'rgb' || m[1] === 'rgba') out = [clamp(num(parts[0], 255), 255), clamp(num(parts[1], 255), 255), clamp(num(parts[2], 255), 255), alpha];
  else if (m[1] === 'hsl' || m[1] === 'hsla') {
    const h = angle(parts[0]);
    const sat = num(parts[1].endsWith('%') ? parts[1] : `${parts[1]}%`, 1);
    const l = num(parts[2].endsWith('%') ? parts[2] : `${parts[2]}%`, 1);
    const f = (n: number) => {
      const k = (((n + h / 30) % 12) + 12) % 12;
      return 255 * (l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    };
    out = [clamp(f(0), 255), clamp(f(8), 255), clamp(f(4), 255), alpha];
  } else if (m[1] === 'oklch') {
    const h = (angle(parts[2]) * Math.PI) / 180;
    const c = num(parts[1], 0.4);
    out = oklabToRgb(num(parts[0], 1), c * Math.cos(h), c * Math.sin(h), alpha);
  } else if (m[1] === 'oklab') out = oklabToRgb(num(parts[0], 1), num(parts[1], 0.4), num(parts[2], 0.4), alpha);
  return out && out.every((v) => Number.isFinite(v)) ? out : null;
}

const toHex = (c: Rgba) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
/** A color laid over an opaque one. */
const over = (c: Rgba, ground: Rgba): Rgba => [0, 1, 2].map((i) => c[i] * c[3] + ground[i] * (1 - c[3])).concat(1) as unknown as Rgba;
/** How colorful, 0 (gray) to 1. */
const chroma = (c: Rgba) => (Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])) / 255;
function contrast(a: string, b: string): number {
  const [x, y] = [relativeLuminance(a), relativeLuminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// ---- Stylesheets ------------------------------------------------------------------------------------------------

interface Rule { selector: Selector[]; decls: [string, string, boolean][]; layer: number; specificity: number; order: number }

/** What the look is read from; anything else in a stylesheet is passed over. */
const WANTED = /^(--.+|background|background-color|background-image|color|font|font-family|font-weight|font-style|text-transform|letter-spacing|border-radius|border-top-left-radius|display|visibility)$/;

/** Whether a media query holds on a computer's screen of WIDTH, light, with nothing hovered or reduced. */
export function mediaHolds(query: string): boolean {
  return query.toLowerCase().split(',').some((q) => {
    if (/\bnot\b/.test(q) || /\bprint\b|\bspeech\b/.test(q)) return false;
    return [...q.matchAll(/\(([^()]*)\)/g)].every(([, f]) => {
      const px = (v: string) => parseFloat(v) * (/r?em\s*$/.test(v) ? 16 : 1);
      const old = /^\s*(min|max)-width\s*:\s*(.+)$/.exec(f);
      if (old) return old[1] === 'min' ? WIDTH >= px(old[2]) : WIDTH <= px(old[2]);
      const range = /^\s*(?:([\d.]+\s*[a-z]+)\s*(<=?)\s*)?width\s*(?:(<=?|>=?)\s*([\d.]+\s*[a-z]+))?\s*$/.exec(f);
      if (range && (range[1] || range[3])) {
        if (range[1] && px(range[1]) > WIDTH) return false;
        return !range[3] || (range[3][0] === '<' ? WIDTH <= px(range[4]) : WIDTH >= px(range[4]));
      }
      return /^\s*(prefers-color-scheme\s*:\s*light|prefers-reduced-motion\s*:\s*no-preference|orientation\s*:\s*landscape|hover\s*:\s*hover|pointer\s*:\s*fine)\s*$/.test(f);
    });
  });
}

function specificityOf(selector: readonly Selector[]): number {
  let n = 0;
  for (const t of selector) {
    if (t.type === 'attribute') n += t.name === 'id' && t.action === 'equals' ? 10_000 : 100;
    else if (t.type === 'tag') n += 1;
    else if (t.type === 'pseudo' && t.name !== 'where') {
      n += Array.isArray(t.data) ? (t.name === 'nth-child' ? 100 : Math.max(0, ...t.data.map(specificityOf))) : 100;
    }
  }
  return n;
}

/** Selectors for a state or a part of an element say nothing about how it stands there. */
const STATE = /:(hover|focus|active|visited|target|disabled|checked|before|after|placeholder|selection|marker|backdrop|file-selector-button|popover-open|open|invalid|autofill)|::|:-|&/;

/** The rules of stylesheets in their order, those that hold here and speak of what the look is read from. */
export function readRules(sheets: readonly string[]): Rule[] {
  const rules: Rule[] = [];
  const layers: string[] = [];
  const layerOf = (name: string) => {
    if (!layers.includes(name)) layers.push(name);
    return layers.indexOf(name);
  };
  let order = 0;
  /** A block's content: declarations and nested blocks; `selectors` is the rule it stands in. */
  const walk = (css: string, selectors: string[] | null, layer: string | null, depth: number): void => {
    const decls: Rule['decls'] = [];
    const flush = () => {
      if (!selectors || !decls.length || rules.length >= MAX_RULES) return;
      const own = decls.splice(0);
      for (const text of selectors) {
        if (STATE.test(text) || text.length > 400) continue;
        try {
          for (const selector of parseSelector(text)) {
            rules.push({ selector, decls: own, layer: layer === null ? Infinity : layerOf(layer), specificity: specificityOf(selector), order: order++ });
          }
        } catch {
          // A selector this parser does not know.
        }
      }
    };
    const declare = (text: string) => {
      const at = text.indexOf(':');
      if (at < 1 || !selectors) return;
      const name = text.slice(0, at).trim();
      const prop = name.startsWith('--') ? name : name.toLowerCase();
      if (!WANTED.test(prop)) return;
      const value = text.slice(at + 1).trim();
      const important = /!\s*important\s*$/i.test(value);
      decls.push([prop, important ? value.replace(/!\s*important\s*$/i, '').trim() : value, important]);
    };
    let from = 0;
    let quote = '';
    let round = 0;
    for (let i = 0; i < css.length; i++) {
      const c = css[i];
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = '';
      } else if (c === '"' || c === "'") quote = c;
      else if (c === '\\') i++;
      else if (c === '(') round++;
      else if (c === ')') round = Math.max(0, round - 1);
      else if (round) continue;
      else if (c === ';' || c === '}') {
        const text = css.slice(from, i).trim();
        const named = /^@layer\s+(.+)$/i.exec(text);
        if (named) for (const n of named[1].split(',')) layerOf((layer ? `${layer}.` : '') + n.trim());
        else declare(text);
        from = i + 1;
      } else if (c === '{') {
        const head = css.slice(from, i).trim();
        let level = 1;
        let q = '';
        let end = i + 1;
        for (; end < css.length && level; end++) {
          const d = css[end];
          if (q) {
            if (d === '\\') end++;
            else if (d === q) q = '';
          } else if (d === '"' || d === "'") q = d;
          else if (d === '\\') end++;
          else if (d === '{') level++;
          else if (d === '}') level--;
        }
        const inner = css.slice(i + 1, level ? end : end - 1);
        flush();
        if (depth < 8) {
          const at = /^@([a-z-]+)\s*(.*)$/is.exec(head);
          const name = at?.[1].toLowerCase();
          if (name === 'media') {
            if (mediaHolds(at![2])) walk(inner, selectors, layer, depth + 1);
          } else if (name === 'supports') {
            // What a browser without the newest color spaces is given is what this can read.
            if (!/\bnot\b/i.test(at![2]) && !/(^|[^k])l(ab|ch)\(/i.test(at![2])) walk(inner, selectors, layer, depth + 1);
          } else if (name === 'layer') walk(inner, selectors, `${layer ? `${layer}.` : ''}${at![2].trim() || `(${i})`}`, depth + 1);
          else if (!at && !selectors) walk(inner, splitOutside(head, /,/), layer, depth + 1);
        }
        i = end - 1;
        from = end;
      }
    }
    declare(css.slice(from).trim());
    flush();
  };
  for (const sheet of sheets) {
    walk(sheet.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/<!--|-->/g, ' '), null, null, 0);
    if (rules.length >= MAX_RULES) break;
  }
  return rules;
}

// ---- The page as drawn ------------------------------------------------------------------------------------------

const isEl = (n: ChildNode | null | undefined): n is Element => !!n && (n.type === 'tag' || n.type === 'script' || n.type === 'style');
const attr = (el: Element, name: string) => el.attribs?.[name] ?? '';
const INHERITED = new Set(['color', 'font-family', 'font-weight', 'font-style', 'text-transform', 'letter-spacing', 'visibility']);

type Styles = Map<string, string>;

/** Computes the wanted properties of a page's elements, as far as the look needs them. */
class Drawn {
  private readonly byKey = new Map<string, Rule[]>();
  private readonly done = new Map<Element, Styles>();
  private readonly anywhere: Rule[] = [];

  constructor(rules: readonly Rule[]) {
    // Rules are found by the id, class or tag their last part names, as browsers do.
    for (const rule of rules) {
      let key = '';
      for (const t of [...rule.selector].reverse()) {
        if (t.type === 'descendant' || t.type === 'child' || t.type === 'sibling' || t.type === 'adjacent') break;
        if (t.type === 'attribute' && t.name === 'id' && t.action === 'equals') key = `#${t.value}`;
        else if (t.type === 'attribute' && t.name === 'class' && t.action === 'element' && !key.startsWith('#')) key = `.${t.value}`;
        else if (t.type === 'tag' && !key) key = t.name.toLowerCase();
      }
      const list = this.byKey.get(key);
      if (!key) this.anywhere.push(rule);
      else if (list) list.push(rule);
      else this.byKey.set(key, [rule]);
    }
  }

  of(el: Element): Styles {
    const known = this.done.get(el);
    if (known) return known;
    const parent = isEl(el.parent as ChildNode | null) ? this.of(el.parent as Element) : null;
    const candidates = [...this.anywhere, ...(this.byKey.get(el.name) ?? []), ...(attr(el, 'id') ? this.byKey.get(`#${attr(el, 'id')}`) ?? [] : []),
      ...[...new Set(attr(el, 'class').split(/\s+/).filter(Boolean))].flatMap((c) => this.byKey.get(`.${c}`) ?? [])];
    const won = new Map<string, { value: string; rank: number[] }>();
    const set = (prop: string, value: string, rank: number[]) => {
      const before = won.get(prop);
      const at = before ? rank.findIndex((r, i) => r !== before.rank[i]) : 0;
      if (!before || at < 0 || rank[at] > before.rank[at]) won.set(prop, { value, rank });
    };
    for (const rule of candidates) {
      let matches = false;
      try {
        matches = is(el, [rule.selector] as never);
      } catch {
        // A selector the matcher does not know.
      }
      if (!matches) continue;
      // An important declaration wins, and among those the earlier layer.
      for (const [prop, value, important] of rule.decls) set(prop, value, [important ? 1 : 0, important ? -rule.layer : rule.layer, 0, rule.specificity, rule.order]);
    }
    for (const d of splitOutside(attr(el, 'style'), /;/)) {
      const at = d.indexOf(':');
      const prop = d.slice(0, at).trim();
      if (at > 0 && WANTED.test(prop)) set(prop, d.slice(at + 1).replace(/!\s*important\s*$/i, '').trim(), [/!\s*important\s*$/i.test(d) ? 1 : 0, Infinity, 1, 0, 0]);
    }
    const out: Styles = new Map();
    if (parent) for (const [k, v] of parent) if (k.startsWith('--') || INHERITED.has(k)) out.set(k, v);
    const raw = new Map([...won].map(([k, v]) => [k, v.value]));
    const variable = (name: string, seen: readonly string[]): string | null => {
      if (seen.includes(name) || seen.length > 12) return null;
      const own = raw.get(name);
      if (own === undefined) return out.get(name) ?? null;
      return resolve(own, [...seen, name]);
    };
    const resolve = (value: string, seen: readonly string[] = []): string | null => {
      let text = value;
      for (let n = 0; n < 20; n++) {
        const at = text.search(/\bvar\(/);
        if (at < 0) return text.length > 4_000 ? null : text;
        let end = at + 4;
        for (let level = 1; end < text.length && level; end++) level += text[end] === '(' ? 1 : text[end] === ')' ? -1 : 0;
        const [name, ...fallback] = splitOutside(text.slice(at + 4, end - 1), /,/);
        const v = variable(name ?? '', seen) ?? (fallback.length ? resolve(fallback.join(','), seen) : null);
        if (v === null) return null;
        text = text.slice(0, at) + v + text.slice(end);
      }
      return null;
    };
    const vars: [string, string | null][] = [...raw.keys()].filter((k) => k.startsWith('--')).map((k) => [k, variable(k, [])]);
    // The shorthands first, by where each stands in the cascade.
    const props = [...won].filter(([k]) => !k.startsWith('--')).sort(([, a], [, b]) => {
      const i = a.rank.findIndex((r, n) => r !== b.rank[n]);
      return i < 0 ? 0 : a.rank[i] < b.rank[i] ? -1 : 1;
    }).map(([k]) => [k, resolve(raw.get(k)!)] as const);
    for (const [k, v] of vars) {
      if (v === null) out.delete(k);
      else out.set(k, v);
    }
    for (const [k, v] of props) {
      if (v === null || /^(inherit|unset|revert|revert-layer|initial)$/i.test(v)) {
        if (v !== null && /^initial$/i.test(v)) out.delete(k);
        else if (v !== null && /^inherit$/i.test(v) && parent?.has(k)) out.set(k, parent.get(k)!);
        continue;
      }
      if (k === 'background') {
        out.set('background-image', v);
        const plain = splitOutside(splitOutside(v, /,/).pop() ?? '', /[\s/]/).map(parseColor).find((c) => c);
        if (plain) out.set('background-color', `rgba(${plain.join(',')})`);
        else out.delete('background-color');
      } else if (k === 'font') {
        const m = /(?:^|\s)[\d.]+(?:px|r?em|%|pt|vw)(?:\s*\/\s*\S+)?\s+(.+)$/i.exec(v);
        if (m) {
          out.set('font-family', m[1]);
          out.set('font-weight', /\b(bold|[1-9]00)\b/.exec(v.slice(0, m.index + 1))?.[1] ?? '400');
        }
      } else if (k === 'color' && /^currentcolor$/i.test(v)) continue;
      else out.set(k, v);
    }
    this.done.set(el, out);
    return out;
  }
}

function elements(root: ChildNode | Document, out: Element[] = []): Element[] {
  for (const c of (root as { children?: ChildNode[] }).children ?? []) {
    if (!isEl(c) || out.length >= MAX_ELEMENTS) continue;
    out.push(c);
    elements(c, out);
  }
  return out;
}

const textOf = (n: ChildNode): string => (n.type === 'text' ? n.data : isEl(n) && n.name !== 'style' && n.name !== 'script' ? n.children.map(textOf).join('') : '');
const within = (el: Element, test: (e: Element) => boolean): boolean => {
  for (let p: ChildNode | null = el; isEl(p); p = p.parent as ChildNode | null) if (test(p)) return true;
  return false;
};
/** The value most of them have. */
function most<T>(values: readonly T[]): T | undefined {
  const count = new Map<T, number>();
  for (const v of values) count.set(v, (count.get(v) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// ---- Typefaces --------------------------------------------------------------------------------------------------

/** Typefaces near one of ours; what is not here goes by its kind (serif or not). */
const NEAR: readonly (readonly [RegExp, SiteFont])[] = [
  [/source ?sans|myriad|noto sans|fira sans|pt sans|ibm plex sans|assistant|hind/, 'source-sans-3'],
  [/source ?serif|noto serif|(roboto|ibm plex|pt|instrument) serif|charter|crimson|spectral|pt serif|libre baskerville|eb garamond|garamond|cormorant|lora/, 'source-serif-4'],
  [/playfair|bodoni|didot|dm serif|abril|prata|cinzel/, 'playfair-display'],
  [/merriweather|bitter|roboto slab|zilla|aleo|arvo/, 'merriweather'],
  [/oswald|bebas|anton|barlow condensed|barlow semi|roboto condensed|league gothic|fjalla|teko|archivo narrow|impact|pathway/, 'oswald'],
  [/archivo|barlow|work ?sans|space grotesk|chivo|franklin|public sans|sora|unbounded|syne|epilogue|bricolage/, 'archivo'],
  [/montserrat|gotham|proxima|metropolis|avenir|red hat|figtree|outfit|urbanist|lexend/, 'montserrat'],
  [/poppins|futura|jost|century gothic|questrial|didact|josefin|quicksand|comfortaa/, 'poppins'],
  [/raleway/, 'raleway'],
  [/nunito|rubik|varela|mulish|muli|cabin|karla|fredoka|baloo/, 'nunito'],
  [/open ?sans|droid sans|segoe|verdana|tahoma|frutiger/, 'open-sans'],
  [/roboto|heebo/, 'roboto'],
  [/\blato\b|carlito/, 'lato'],
  [/inter\b|inter[ _-]|manrope|dm ?sans|plus jakarta|geist|sf pro|aeonik|graphik|albert sans|instrument sans|onest/, 'inter'],
];

/** The site's typeface nearest to a `font-family`; null for the system's own (Arial, Helvetica, system-ui) or none. */
export function nearestFont(family: string | undefined): SiteFont | null {
  if (!family) return null;
  // `__Inter_a1b2c3` (Next.js), `Archivo Variable`: the name in it.
  const names = splitOutside(family, /,/).map((n) => n.replace(/^["']|["']$/g, '').replace(/^_+|_[0-9a-f]{6}$|\s+variable$/gi, '').replace(/_/g, ' ').trim().toLowerCase())
    .filter((n) => n && !/fallback$|emoji|awesome|icons?$|symbol/.test(n));
  const first = names[0];
  if (!first || /^(-apple-system|blinkmacsystemfont|system-ui|ui-sans-serif|sans-serif|arial|helvetica|helvetica neue|liberation sans)$/.test(first)) return null;
  for (const [pattern, font] of NEAR) if (pattern.test(first)) return font;
  if (/^(ui-serif|serif|georgia|times|times new roman|cambria|palatino.*)$/.test(first) || /\bserif\b/.test(first)) return 'source-serif-4';
  const kind = names[names.length - 1];
  return kind === 'serif' || kind === 'ui-serif' || kind === 'georgia' ? 'source-serif-4' : 'inter';
}

// ---- The look ---------------------------------------------------------------------------------------------------

/** The addresses of a page's stylesheets, in their order with the ones written in the page (`css`). */
export function stylesheetsOf(html: string, pageUrl: string): ({ url: string } | { css: string })[] {
  const doc = parseDocument(html);
  const all = elements(doc);
  const baseHref = all.find((e) => e.name === 'base' && attr(e, 'href'));
  const out: ({ url: string } | { css: string })[] = [];
  for (const el of all) {
    const media = attr(el, 'media');
    // `media="print" onload="this.media='all'"`: loaded late, but the site's.
    if (media && !mediaHolds(media) && !/media\s*=/.test(attr(el, 'onload'))) continue;
    if (el.name === 'style') out.push({ css: el.children.map((c) => (c.type === 'text' ? c.data : '')).join('') });
    else if (el.name === 'link' && /(^|\s)stylesheet(\s|$)/i.test(attr(el, 'rel')) && !/alternate/i.test(attr(el, 'rel')) && attr(el, 'href')) {
      try {
        const url = new URL(attr(el, 'href'), baseHref ? new URL(attr(baseHref, 'href'), pageUrl) : pageUrl);
        // Typeface services say nothing about the page.
        if (/^https?:$/.test(url.protocol) && !/fonts\.(googleapis|gstatic|bunny)|use\.typekit|font-?awesome/i.test(url.toString())) out.push({ url: url.toString() });
      } catch {
        // Not an address.
      }
    }
  }
  return out;
}

export interface FoundLogo { url: string | null; svg: string | null }
export interface FoundDesign { design: SiteDesign; logo: FoundLogo | null }

const HEADERISH = /(^|[\s_-])(site-?header|main-?header|page-?header|header|navbar|top-?bar|masthead)([\s_-]|$)/i;
const FOOTERISH = /(^|[\s_-])(site-?footer|main-?footer|page-?footer|footer|colophon)([\s_-]|$)/i;
const LOGOISH = /logo|brand(?!on)/i;

/** What an old start page looks like, with its stylesheets' texts in their order; null when nothing tells. */
export function readDesign(html: string, sheets: readonly string[], pageUrl: string): FoundDesign | null {
  const doc = parseDocument(html, { withStartIndices: true, withEndIndices: true });
  const all = elements(doc);
  const body = all.find((e) => e.name === 'body');
  const root = all.find((e) => e.name === 'html');
  if (!body) return null;
  const drawn = new Drawn(readRules(sheets));
  const css = (el: Element, prop: string) => drawn.of(el).get(prop);
  const shown = (el: Element) => !within(el, (e) => css(e, 'display') === 'none' || css(e, 'visibility') === 'hidden' || 'hidden' in e.attribs);
  const color = (el: Element, prop: string) => parseColor(css(el, prop) ?? '');
  /** An element's own ground: its color, else the first color of its gradient. */
  const groundOf = (el: Element): Rgba | null => {
    const plain = color(el, 'background-color');
    if (plain && plain[3] > 0) return plain;
    const gradient = /(?:linear|radial)-gradient\((.*)\)/s.exec(css(el, 'background-image') ?? '');
    if (!gradient) return null;
    return splitOutside(gradient[1], /,/).map((p) => splitOutside(p, /\s/).map(parseColor).find((c) => c)).find((c) => c && c[3] > 0.5) ?? null;
  };
  const text = (el: Element) => textOf(el).replace(/\s+/g, ' ').trim();
  const main = all.filter((e) => shown(e));

  const white: Rgba = [255, 255, 255, 1];
  let ground: Rgba = white;
  for (const el of [root, body]) {
    const g = el && groundOf(el);
    if (g) ground = over(g, white);
  }
  const groundHex = toHex(ground);
  const inHeader = (e: Element) => within(e, (p) => p.name === 'header' || HEADERISH.test(`${attr(p, 'class')} ${attr(p, 'id')}`));
  const inFooter = (e: Element) => within(e, (p) => p.name === 'footer' || FOOTERISH.test(`${attr(p, 'class')} ${attr(p, 'id')}`));

  // The text: what most paragraphs are in, else the page's.
  const paragraphs = main.filter((e) => e.name === 'p' && text(e).length > 40 && !inFooter(e)).slice(0, 200);
  const textFamily = most(paragraphs.map((p) => css(p, 'font-family') ?? '').filter(Boolean)) ?? css(body, 'font-family');
  const bodyInk = color(body, 'color');
  const ink = bodyInk ? toHex(over(bodyInk, ground)) : null;

  // The titles.
  const titles = main.filter((e) => (e.name === 'h1' || e.name === 'h2') && text(e) && !inFooter(e)).slice(0, 60);
  const titleFamily = most(titles.map((h) => css(h, 'font-family') ?? '').filter(Boolean));
  const weightOf = (h: Element) => {
    const w = (css(h, 'font-weight') ?? 'bold').toLowerCase();
    const n = w === 'bold' || w === 'bolder' ? 700 : w === 'normal' || w === 'lighter' ? 400 : Number(w) || 700;
    return n >= 800 ? 'heavy' as const : n >= 600 ? 'bold' as const : 'normal' as const;
  };
  const spacing = (h: Element) => {
    const m = /^(-?[\d.]+)(px|r?em)$/.exec((css(h, 'letter-spacing') ?? '').trim());
    return m ? Number(m[1]) * (m[2] === 'px' ? 1 / 32 : 1) : 0;
  };
  // Only titles on the page's own ground tell their color.
  const onGround = (h: Element) => !within(h, (p) => p !== body && p !== root && !!groundOf(p) && toHex(over(groundOf(p)!, ground)) !== groundHex);
  const titleColor = most(titles.filter(onGround).map((h) => color(h, 'color')).filter((c): c is Rgba => !!c).map((c) => toHex(over(c, ground))));

  // The bar on top: the ground of the header or of what holds the logo in it (never a menu or a button in it).
  const header = main.find((e) => e.name === 'header') ?? main.find((e) => HEADERISH.test(`${attr(e, 'class')} ${attr(e, 'id')}`));
  const mark = header && elements(header).find((e) => (e.name === 'img' || e.name === 'svg' || e.name === 'a') && LOGOISH.test(`${attr(e, 'class')} ${attr(e, 'id')} ${attr(e, 'alt')} ${attr(e, 'src')}`));
  const bars: Element[] = header ? [header] : [];
  for (let p = mark?.parent as ChildNode | null | undefined, at = 1; header && isEl(p) && p !== header; p = p.parent as ChildNode | null) if (p.name !== 'a') bars.splice(at, 0, p);
  const barAt = bars.map((e) => (shown(e) ? groundOf(e) : null)).find((c) => c && c[3] >= 0.3);
  let bar = barAt ? toHex(over(barAt, ground)) : groundHex;

  // The footer.
  const footer = [...main].reverse().find((e) => e.name === 'footer') ?? [...main].reverse().find((e) => FOOTERISH.test(`${attr(e, 'class')} ${attr(e, 'id')}`));
  const footAt = footer && [footer, ...elements(footer).filter((e) => ['div', 'section'].includes(e.name)).slice(0, 12)].map(groundOf).find((c) => c && c[3] >= 0.5);
  const footParent = footer && !footAt ? (() => {
    for (let p = footer.parent as ChildNode | null; isEl(p); p = p.parent as ChildNode | null) if (groundOf(p)) return groundOf(p);
    return null;
  })() : null;
  const foot = footAt || footParent ? toHex(over((footAt || footParent)!, ground)) : null;

  // Buttons: links and buttons with a ground of their own.
  const buttons = main.filter((e) => (e.name === 'a' || e.name === 'button' || (e.name === 'input' && /submit|button/.test(attr(e, 'type')))) && !NOTICE.test(chain(e)))
    .map((e) => ({ el: e, ground: groundOf(e) })).filter((b): b is { el: Element; ground: Rgba } => !!b.ground && b.ground[3] > 0.6 && (text(b.el).length > 1 && text(b.el).length < 60 || b.el.name === 'input'));
  const strong = buttons.filter((b) => chroma(b.ground) > 0.15);
  // The accent: the buttons' color, else the variable named so, else the links' in the text, a colored bar, `theme-color`.
  const variables = drawn.of(body);
  const named = [...variables].filter(([k]) => /^--([a-z0-9-]*-)?(primary|accent|brand|main|theme|highlight)(-color|-500|-600)?$/i.test(k) && !/foreground|text|contrast|hover/.test(k))
    .map(([, v]) => parseColor(v)).find((c) => c && c[3] === 1 && chroma(c) > 0.15);
  const linkColor = most(main.filter((e) => e.name === 'a' && !inHeader(e) && !inFooter(e) && within(e, (p) => p.name === 'p' || p.name === 'li')).slice(0, 200)
    .map((e) => color(e, 'color')).filter((c): c is Rgba => !!c && chroma(c) > 0.15).map((c) => toHex(over(c, ground))));
  const theme = parseColor(attr(all.find((e) => e.name === 'meta' && attr(e, 'name') === 'theme-color') ?? body, 'content'));
  const accent = most(strong.map((b) => toHex(over(b.ground, ground)))) ?? (named ? toHex(named) : undefined) ?? linkColor
    ?? (barAt && chroma(barAt) > 0.15 ? bar : undefined) ?? (theme && chroma(theme) > 0.15 ? toHex(theme) : undefined) ?? (footAt && chroma(footAt) > 0.15 ? foot! : undefined)
    ?? most(buttons.map((b) => toHex(over(b.ground, ground))).filter((c) => c !== groundHex));
  const radiusOf = (el: Element): number | null => {
    const v = (css(el, 'border-top-left-radius') ?? css(el, 'border-radius') ?? '').trim().split(/[\s/]+/)[0];
    const calc = /^calc\(\s*([\d.]+)(px|r?em)\s*([-+*])\s*([\d.]+)(px)?\s*\)$/.exec(css(el, 'border-radius')?.trim() ?? '');
    if (calc) {
      const a = Number(calc[1]) * (calc[2] === 'px' ? 1 : 16);
      return clamp(calc[3] === '*' ? a * Number(calc[4]) : calc[3] === '-' ? a - Number(calc[4]) : a + Number(calc[4]), 999);
    }
    if (/^(infinity|calc\(infinity)/i.test(v)) return 999;
    const m = /^([\d.]+(?:e\d+)?)(px|r?em|%)?$/i.exec(v);
    return m ? clamp(m[2] === '%' ? (Number(m[1]) >= 25 ? 999 : Number(m[1])) : Number(m[1]) * (m[2] && m[2] !== 'px' ? 16 : 1), 999) : null;
  };
  const accentButtons = (strong.length ? strong : buttons).filter((b) => b.el.name !== 'button' || text(b.el).length > 2);
  const pill = (r: number) => (r >= 24 ? 999 : r);
  const button = accentButtons.length ? most(accentButtons.map((b) => pill(radiusOf(b.el) ?? 0))) : undefined;
  const buttonCaps = accentButtons.length ? most(accentButtons.map((b) => css(b.el, 'text-transform') === 'uppercase')) : undefined;
  // Cards and pictures.
  const cards = main.filter((e) => (e.name === 'img' && !inHeader(e) && !inFooter(e)) || e.name === 'article' || /(^|[\s_-])(card|teaser|tile)([\s_-]|$)/i.test(attr(e, 'class')))
    .slice(0, 300).map((e) => {
      // A picture's corners are often cut by what holds it.
      for (let p: ChildNode | null = e, n = 0; isEl(p) && n < 3; p = p.parent as ChildNode | null, n++) if (radiusOf(p)) return radiusOf(p)!;
      return 0;
    }).filter((r) => r < 100);
  const radius = cards.length >= 3 ? most(cards) : undefined;

  const logo = logoOf(html, header ?? body, pageUrl, (el) => css(el, 'color'));
  // A light logo needs a dark bar; the old site laid it over a picture.
  if (logo?.svg && isLightSvg(logo.svg) && !isDarkColor(bar)) bar = foot && isDarkColor(foot) ? foot : '#1c1c1c';

  const look = cleanSiteLook({
    accent, ground: groundHex, ink: ink && contrast(ink, groundHex) >= 4.5 ? ink : undefined, title: titleColor && contrast(titleColor, groundHex) >= 3 ? titleColor : undefined, bar, foot: foot ?? undefined,
    weight: most(titles.map(weightOf)), caps: titles.length ? most(titles.map((h) => css(h, 'text-transform') === 'uppercase')) : undefined,
    italic: titles.length ? most(titles.map((h) => /italic|oblique/.test(css(h, 'font-style') ?? ''))) : undefined,
    tight: titles.length ? most(titles.map((h) => spacing(h) <= -0.015)) : undefined, radius, button, buttonCaps,
  });
  // A page without stylesheets says nothing.
  if (!look || !sheets.some((s) => s.trim())) return logo ? { design: { template: 'modern', font: null, headingFont: null, look: null }, logo } : null;
  const font = nearestFont(textFamily);
  const headingFont = titleFamily ? nearestFont(titleFamily) : null;
  return { design: { template: isDarkColor(groundHex) ? 'dark' : 'modern', font, headingFont: headingFont === font ? null : headingFont, look }, logo };
}

const NOTICE = /cookie|consent|gdpr|cmplz|borlabs|popup|modal|skip-link|screen-reader/i;
function chain(el: Element): string {
  let out = '';
  for (let p: ChildNode | null = el; isEl(p); p = p.parent as ChildNode | null) out += ` ${attr(p, 'class')} ${attr(p, 'id')}`;
  return out;
}

/** The logo on top of a page: a picture's address, or one drawn in the page (an SVG that needs nothing else of it). */
function logoOf(html: string, top: Element, pageUrl: string, colorOf: (el: Element) => string | undefined): FoundLogo | null {
  const absolute = (raw: string) => {
    try {
      const u = new URL(raw, pageUrl);
      return /^https?:$/.test(u.protocol) ? u.toString() : null;
    } catch {
      return null;
    }
  };
  const home = new URL('/', pageUrl).toString();
  const start = pageUrl.replace(/[?#].*$/, '').replace(/\/+$/, '');
  const candidates: { found: FoundLogo; score: number }[] = [];
  for (const el of elements(top).slice(0, 800)) {
    if (el.name !== 'img' && el.name !== 'svg') continue;
    const link = (() => {
      for (let p: ChildNode | null = el; isEl(p) && p !== top; p = p.parent as ChildNode | null) if (p.name === 'a') return p;
      return null;
    })();
    const to = link ? absolute(attr(link, 'href')) : null;
    const src = el.name === 'img' ? [attr(el, 'data-src'), attr(el, 'data-lazy-src'), attr(el, 'src')].find((s) => s && !s.startsWith('data:')) ?? '' : '';
    let score = 0;
    if (LOGOISH.test(`${attr(el, 'class')} ${attr(el, 'id')} ${attr(el, 'alt')} ${src}`)) score += 3;
    if (link && LOGOISH.test(`${attr(link, 'class')} ${attr(link, 'id')} ${attr(link, 'aria-label')} ${isEl(link.parent as ChildNode) ? attr(link.parent as Element, 'class') : ''}`)) score += 2;
    if (to && (to.replace(/\/+$/, '') === start || to === home)) score += 3;
    if (/partner|sponsor|flag|icon-/i.test(`${chain(el)} ${src}`)) score -= 4;
    if (score < 3) continue;
    if (el.name === 'img') {
      const url = src ? absolute(src) : null;
      if (url) candidates.push({ found: { url, svg: null }, score });
    } else {
      // Its own words from the page: the parser writes an SVG's names small.
      const svg = html.slice(el.startIndex ?? 0, (el.endIndex ?? -1) + 1);
      if (!/^<svg[\s>]/i.test(svg) || !/<\/svg>$/i.test(svg) || /<use[\s>]|<script|<foreignobject|url\(\s*["']?http/i.test(svg)) continue;
      const ink = parseColor(colorOf(el) ?? '') ?? [20, 20, 20, 1];
      const named = /\sxmlns\s*=/.test(svg) ? svg : svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
      candidates.push({ found: { url: null, svg: named.replace(/currentcolor/gi, toHex(ink)) }, score: score - (elements(el).length < 1 ? 5 : 0) });
    }
  }
  return candidates.filter((c) => c.score >= 3).sort((a, b) => b.score - a.score)[0]?.found ?? null;
}

/** Whether an SVG's drawing is all light (made for a dark ground). */
export function isLightSvg(svg: string): boolean {
  const colors = [...svg.matchAll(/(?:fill|stroke|stop-color)\s*[:=]\s*["']?\s*([^"';}\s>]+)/gi)].map((m) => (m[1].toLowerCase() === 'none' ? null : parseColor(m[1]))).filter((c): c is Rgba => !!c && c[3] > 0);
  return colors.length > 0 && colors.every((c) => relativeLuminance(toHex(c)) > 0.7);
}

/** How wide a logo is for its height; null when its file does not say. */
export function logoRatio(bytes: Buffer, mime: string): number | null {
  if (mime === 'image/svg+xml') {
    const tag = /<svg[^>]*>/i.exec(bytes.toString('utf8'))?.[0] ?? '';
    const box = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag);
    if (box) return Number(box[1]) / Number(box[2]) || null;
    const side = (n: string) => Number(new RegExp(`\\s${n}\\s*=\\s*["']([\\d.]+)`, 'i').exec(tag)?.[1]);
    return side('width') / side('height') || null;
  }
  if (mime === 'image/png' && bytes.length > 24) return bytes.readUInt32BE(16) / bytes.readUInt32BE(20) || null;
  if (mime === 'image/gif' && bytes.length > 10) return bytes.readUInt16LE(6) / bytes.readUInt16LE(8) || null;
  if (mime === 'image/jpeg') {
    for (let i = 2; i + 9 < bytes.length && bytes[i] === 0xff;) {
      const kind = bytes[i + 1];
      if (kind >= 0xc0 && kind <= 0xcf && kind !== 0xc4 && kind !== 0xc8 && kind !== 0xcc) return bytes.readUInt16BE(i + 7) / bytes.readUInt16BE(i + 5) || null;
      i += 2 + bytes.readUInt16BE(i + 2);
    }
  }
  return null;
}

/** A design with its logo in it (a data: URL); `logoOnly` for a wide one, which names the site itself. */
export function withLogo(design: SiteDesign, bytes: Buffer, mime: string): SiteDesign {
  const ratio = logoRatio(bytes, mime);
  let look: SiteLook | null = cleanSiteLook({ ...design.look, logo: `data:${mime};base64,${bytes.toString('base64')}`, logoOnly: ratio !== null && ratio >= 1.8 });
  if (look?.logo && mime === 'image/svg+xml' && isLightSvg(bytes.toString('utf8')) && look.bar && !isDarkColor(look.bar)) {
    look = { ...look, bar: look.foot && isDarkColor(look.foot) ? look.foot : '#1c1c1c' };
  }
  return { ...design, look };
}
