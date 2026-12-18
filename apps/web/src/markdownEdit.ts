// The website editor's toolbar (Website.tsx): changes to a page's Markdown at the selection, each returning the new
// text and what is selected after it. Plain TypeScript so Node tests import it (markdownEdit.test.mjs).

export interface Edit { text: string; start: number; end: number }

/**
 * Marks the selection (`**` bold, `*` italic): a selection marked already loses its marks; with nothing selected the
 * placeholder goes in marked, and is selected to be typed over.
 */
export function toggleMark(text: string, start: number, end: number, mark: string, placeholder: string): Edit {
  const m = mark.length;
  const selected = text.slice(start, end);
  if (selected.length >= 2 * m && selected.startsWith(mark) && selected.endsWith(mark)) {
    const inner = selected.slice(m, selected.length - m);
    return { text: text.slice(0, start) + inner + text.slice(end), start, end: start + inner.length };
  }
  if (text.slice(start - m, start) === mark && text.slice(end, end + m) === mark && (mark !== '*' || (text[start - 2] !== '*' && text[end + 1] !== '*'))) {
    return { text: text.slice(0, start - m) + selected + text.slice(end + m), start: start - m, end: end - m };
  }
  const inner = selected || placeholder;
  return { text: text.slice(0, start) + mark + inner + mark + text.slice(end), start: start + m, end: start + m + inner.length };
}

/** The lines the selection touches: where the first starts and the last ends. */
export function lineRange(text: string, start: number, end: number): [number, number] {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const nl = text.indexOf('\n', Math.max(end - (end > start && text[end - 1] === '\n' ? 1 : 0), start));
  return [from, nl < 0 ? text.length : nl];
}

const HEADING = /^#{1,6}\s+/;
const PREFIXES: Record<string, RegExp> = { '## ': HEADING, '### ': HEADING, '- ': /^[-*]\s+/, '1. ': /^\d+[.)]\s+/, '> ': /^>\s?/ };

/**
 * Starts each line of the selection with `prefix` (a heading, a list, a quote): when all have it already, it comes
 * off; a heading replaces another, a numbered list counts on. Empty lines stay empty.
 */
export function toggleLines(text: string, start: number, end: number, prefix: '## ' | '### ' | '- ' | '1. ' | '> '): Edit {
  const [from, to] = lineRange(text, start, end);
  const lines = text.slice(from, to).split('\n');
  const own = PREFIXES[prefix];
  const has = (l: string) => (prefix === '1. ' ? own.test(l) : l.startsWith(prefix) && (prefix !== '## ' || !l.startsWith('###')));
  const filled = lines.filter((l) => l.trim());
  const off = filled.length > 0 && filled.every(has);
  let n = 0;
  const changed = lines.map((l) => {
    if (!l.trim()) return l;
    if (off) return l.replace(own, '');
    n += 1;
    const bare = l.replace(own, '');
    return `${prefix === '1. ' ? `${n}. ` : prefix}${bare}`;
  }).join('\n');
  return { text: text.slice(0, from) + changed + text.slice(to), start: from, end: from + changed.length };
}

/** Puts a link in place of the selection: `[label](href)`, the label selected. */
export function insertLink(text: string, start: number, end: number, label: string, href: string): Edit {
  const shown = (label || href).replace(/[[\]]/g, '');
  const link = `[${shown}](${href.replace(/[\s)]/g, (c) => encodeURIComponent(c))})`;
  return { text: text.slice(0, start) + link + text.slice(end), start: start + 1, end: start + 1 + shown.length };
}

/**
 * Puts lines of their own (a block, a picture) at the cursor: an empty line before and after, never more than one.
 * A cursor inside a line puts them after that line, so the line is not cut in two.
 */
export function insertBlock(text: string, cursor: number, snippet: string): Edit {
  const nl = text.indexOf('\n', cursor);
  const at = cursor === 0 || text[cursor - 1] === '\n' ? cursor : nl < 0 ? text.length : nl;
  const before = text.slice(0, at).replace(/\s+$/, '');
  const after = text.slice(at).replace(/^\s+/, '');
  const head = before ? `${before}\n\n` : '';
  const out = `${head}${snippet.trim()}${after ? `\n\n${after}` : '\n'}`;
  const pos = head.length + snippet.trim().length;
  return { text: out, start: pos, end: pos };
}

/** The line the cursor is on: where it starts and ends, and its text. */
export function lineAt(text: string, at: number): { start: number; end: number; line: string } {
  const pos = Math.min(Math.max(at, 0), text.length);
  const start = text.lastIndexOf('\n', pos - 1) + 1;
  const nl = text.indexOf('\n', pos);
  const end = nl < 0 ? text.length : nl;
  return { start, end, line: text.slice(start, end) };
}
