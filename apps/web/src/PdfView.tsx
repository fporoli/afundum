import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, CircularProgress } from '@mui/material';
import { Button } from './Button';
import { GlobalWorkerOptions, getDocument, TextLayer, type PDFDocumentLoadingTask } from 'pdfjs-dist';
import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api';
import type { PageViewport } from 'pdfjs-dist/types/src/display/page_viewport';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useT } from './i18n';
import { findPassage, findQuote, type QuoteRange } from './pdfQuote';
import './pdfTextLayer.css';

// The worker is a file of the app's own origin (CSP worker-src 'self'); loaded only with this view (lazy, DocumentPreviewDialog).
GlobalWorkerOptions.workerSrc = workerUrl;

/** A page's highlight boxes, in CSS pixels of the rendered page; `note` names the note a box belongs to. */
interface Mark { left: number; top: number; width: number; height: number; note?: string }

/** A note shown on the PDF: its passage highlighted, its label ("1", "2", …) beside it. */
export interface PdfNote { id: string; label: string; quote: string; before?: string; after?: string }

/** A passage marked in the PDF: the text, a few words around it (to find it again), its page (1-based). */
export interface PdfPassage { quote: string; before: string; after: string; page: number }

/** Characters of context kept before and after a marked passage. */
const CONTEXT = 60;

/**
 * A PDF rendered in the page (pdf.js, no browser plugin, nothing leaves the browser): every page as a canvas, as wide
 * as the view. With `quote` the passage is marked (findQuote: spacing, case and punctuation aside) and scrolled to.
 * With `notes` each note's passage is highlighted and its label stands in the page's margin (a click calls onNoteClick); with onSelectPassage the
 * text can be selected and a button at the selection hands the passage over (a new note). The file is not changed.
 */
export default function PdfView({ data, quote, onQuoteFound, notes, focusNote, onNoteClick, onNotesFound, onSelectPassage, selectLabel }: {
  data: Blob;
  quote?: string | null;
  /** Whether the quote was found in the PDF's text (a scan has none). */
  onQuoteFound?: (found: boolean) => void;
  notes?: PdfNote[];
  /** The note to scroll to and mark. */
  focusNote?: string | null;
  onNoteClick?: (id: string) => void;
  /** Where each note's passage is, as a number to sort by (its order in the PDF), or null when it is gone. */
  onNotesFound?: (found: Record<string, number | null>) => void;
  onSelectPassage?: (passage: PdfPassage) => void;
  /** The label of the button at a selection (e.g. "Notiz"). */
  selectLabel?: string;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  /** The loaded PDF: each page's size and viewport, and its text items (to find the quote and the notes in). */
  const [doc, setDoc] = useState<{ pages: { width: number; height: number; scale: number; viewport: PageViewport }[]; items: TextItem[][] } | null>(null);
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const layers = useRef<(HTMLDivElement | null)[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selection, setSelection] = useState<(PdfPassage & { x: number; y: number }) | null>(null);
  const noteKey = (notes ?? []).map((n) => `${n.id}:${n.quote}:${n.before ?? ''}:${n.after ?? ''}`).join('|');
  const selectable = !!onSelectPassage;

  // The PDF is drawn once per file (and its text layer when passages can be marked); notes only move the marks.
  useEffect(() => {
    let cancelled = false;
    let task: PDFDocumentLoadingTask | null = null;
    setDoc(null);
    setError(false);
    setLoading(true);
    void (async () => {
      try {
        task = getDocument({ data: new Uint8Array(await data.arrayBuffer()) });
        const pdf = await task.promise;
        const width = Math.max(320, (box.current?.clientWidth ?? 800) - 16);
        const all = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)));
        const contents: TextContent[] = await Promise.all(all.map((p) => p.getTextContent()));
        const layout = all.map((p) => {
          const base = p.getViewport({ scale: 1 });
          const viewport = p.getViewport({ scale: width / base.width });
          return { page: p, viewport, width: viewport.width, height: viewport.height, scale: viewport.scale };
        });
        if (cancelled) return;
        setDoc({ pages: layout.map(({ width: w, height: h, scale, viewport }) => ({ width: w, height: h, scale, viewport })), items: contents.map((c) => c.items.filter((it): it is TextItem => 'str' in it)) });
        setLoading(false);
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const ratio = window.devicePixelRatio || 1;
        for (const [i, { page, viewport }] of layout.entries()) {
          const canvas = canvases.current[i];
          if (cancelled || !canvas) return;
          canvas.width = Math.floor(viewport.width * ratio);
          canvas.height = Math.floor(viewport.height * ratio);
          await page.render({ canvas, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined }).promise;
          const layer = layers.current[i];
          if (selectable && layer && !cancelled) {
            layer.replaceChildren();
            await new TextLayer({ textContentSource: contents[i], container: layer, viewport }).render();
          }
        }
      } catch {
        if (!cancelled) { setError(true); setLoading(false); }
      }
    })();
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [data, selectable]);

  // Where the quote and the notes' passages stand, as boxes on their pages.
  const { pages, quoteFound, notesFound } = useMemo(() => {
    if (!doc) return { pages: [] as { width: number; height: number; scale: number; marks: Mark[] }[], quoteFound: null, notesFound: null };
    const strings = doc.items.map((list) => list.map((it) => it.str));
    const ranges: (QuoteRange & { note?: string })[] = quote ? findQuote(strings, quote) : [];
    const qFound = quote ? ranges.length > 0 : null;
    const found: Record<string, number | null> = {};
    for (const n of notes ?? []) {
      const r = findPassage(strings, n.quote, n.before, n.after);
      found[n.id] = r.length ? r[0].page * 1e9 + r[0].item * 1e4 + r[0].start : null;
      ranges.push(...r.map((x) => ({ ...x, note: n.id })));
    }
    return {
      quoteFound: qFound,
      notesFound: notes ? found : null,
      pages: doc.pages.map(({ width: w, height: h, scale, viewport }, i) => ({
        width: w, height: h, scale,
        marks: ranges.filter((r) => r.page === i).map((r): Mark => {
          const it = doc.items[i][r.item];
          const chars = Math.max(1, Array.from(it.str).length);
          const [, , , d, x, y] = it.transform as number[];
          const ht = it.height || Math.abs(d) || 10;
          const x0 = x + (it.width * r.start) / chars;
          const x1 = x + (it.width * r.end) / chars;
          const [ax, ay] = viewport.convertToViewportPoint(x0, y + ht * 0.92) as number[];
          const [bx, by] = viewport.convertToViewportPoint(x1, y - ht * 0.18) as number[];
          return { left: Math.min(ax, bx), top: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay), note: r.note };
        }),
      })),
    };
  }, [doc, quote, noteKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (quoteFound !== null) onQuoteFound?.(quoteFound); }, [quoteFound]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (notesFound) onNotesFound?.(notesFound); }, [notesFound]); // eslint-disable-line react-hooks/exhaustive-deps

  // The first quote mark into view, once the pages stand (a note is scrolled to only when asked, focusNote).
  useEffect(() => {
    if (focusNote) return;
    box.current?.querySelector('[data-quote-mark]')?.scrollIntoView({ block: 'center' });
  }, [pages]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (focusNote) box.current?.querySelector(`[data-note-label="${CSS.escape(focusNote)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focusNote, pages]);

  /** A selection inside one page's text layer: the passage, its context and where to put the button. */
  function readSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || !box.current) { setSelection(null); return; }
    const range = sel.getRangeAt(0);
    const layer = (range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)?.closest('[data-text-layer]');
    const page = Number(layer?.getAttribute('data-text-layer'));
    const text = sel.toString().replace(/\s+/g, ' ').trim();
    if (!layer || !Number.isInteger(page) || !text) { setSelection(null); return; }
    const before = document.createRange();
    before.setStart(layer, 0);
    before.setEnd(range.startContainer, range.startOffset);
    const after = document.createRange();
    after.setStart(range.endContainer, range.endOffset);
    after.setEnd(layer, layer.childNodes.length);
    const rect = range.getBoundingClientRect();
    const outer = box.current.getBoundingClientRect();
    setSelection({
      quote: text,
      before: before.toString().replace(/\s+/g, ' ').slice(-CONTEXT).trim(),
      after: after.toString().replace(/\s+/g, ' ').slice(0, CONTEXT).trim(),
      page: page + 1,
      x: rect.right - outer.left,
      y: rect.bottom - outer.top + 4,
    });
  }

  const firstOf = (note: string) => {
    for (const [i, p] of pages.entries()) { const j = p.marks.findIndex((m) => m.note === note); if (j >= 0) return `${i}:${j}`; }
    return null;
  };
  const labels = new Map((notes ?? []).map((n) => [n.id, n.label]));
  const quotePage = pages.findIndex((x) => x.marks.some((m) => !m.note));

  return (
    <Box ref={box} onMouseUp={selectable ? () => setTimeout(readSelection, 0) : undefined} sx={{ position: 'relative', bgcolor: 'action.hover', p: 1, borderRadius: 1, minHeight: 200 }}>
      {loading && <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress size={28} /></Box>}
      {error && <Alert severity="warning">{t('preview.pdfFailed')}</Alert>}
      {pages.map((p, i) => (
        <Box key={i} sx={{ position: 'relative', width: p.width, height: p.height, mx: 'auto', mb: 1, bgcolor: '#fff', boxShadow: 1 }}>
          <canvas ref={(el) => { canvases.current[i] = el; }} style={{ width: p.width, height: p.height, display: 'block' }} aria-label={t('preview.page', { n: i + 1 })} />
          {p.marks.map((m, j) => {
            const focused = !!m.note && m.note === focusNote;
            return (
              <Box key={j} data-quote-mark={!m.note && i === quotePage && j === p.marks.findIndex((x) => !x.note) ? '' : undefined}
                sx={{
                  position: 'absolute', left: m.left - 2, top: m.top - 1, width: m.width + 4, height: m.height + 2, borderRadius: 0.5, pointerEvents: 'none', zIndex: 0,
                  ...(m.note
                    ? { bgcolor: focused ? 'rgba(124, 58, 237, 0.30)' : 'rgba(124, 58, 237, 0.16)', outline: focused ? '2px solid rgba(124, 58, 237, 0.9)' : 'none' }
                    : { bgcolor: 'rgba(255, 193, 7, 0.38)', outline: '2px solid rgba(255, 152, 0, 0.8)' }),
                }} />
            );
          })}
          {selectable && (
            <div ref={(el) => { layers.current[i] = el; }} data-text-layer={i} className="textLayer"
              style={{ zIndex: 1, ['--total-scale-factor' as string]: p.scale, ['--scale-round-x' as string]: '1px', ['--scale-round-y' as string]: '1px' }} />
          )}
          {/* Each note's label once, in the page's left margin at its passage's line (several on a line side by side); a click opens the note. */}
          {(() => {
            const perLine = new Map<number, number>();
            return p.marks.map((m, j) => {
              if (!m.note || firstOf(m.note) !== `${i}:${j}`) return null;
              const line = Math.round(m.top / 6);
              const n = perLine.get(line) ?? 0;
              perLine.set(line, n + 1);
              const focused = m.note === focusNote;
              return (
                <Box key={`l${j}`} component="button" type="button" data-note-label={m.note} onClick={() => onNoteClick?.(m.note!)}
                  aria-label={t('preview.openNote', { n: labels.get(m.note) ?? '' })}
                  sx={{
                    position: 'absolute', left: 6 + n * 24, top: m.top + m.height / 2 - 10, zIndex: 2, minWidth: 20, height: 20, px: 0.5,
                    borderRadius: 10, border: 0, cursor: 'pointer', font: '700 11px/20px system-ui, sans-serif', color: '#fff',
                    bgcolor: focused ? '#5b21b6' : '#7c3aed', boxShadow: focused ? '0 0 0 3px rgba(124, 58, 237, 0.35)' : 1,
                  }}>
                  {labels.get(m.note)}
                </Box>
              );
            });
          })()}
        </Box>
      ))}
      {selection && onSelectPassage && (
        <Button size="small" variant="contained" onMouseDown={(e) => e.preventDefault()}
          onClick={() => { const { x, y, ...passage } = selection; onSelectPassage(passage); window.getSelection()?.removeAllRanges(); setSelection(null); }}
          sx={{ position: 'absolute', left: Math.max(8, selection.x - 60), top: selection.y, zIndex: 3, bgcolor: '#7c3aed', '&:hover': { bgcolor: '#5b21b6' } }}>
          {selectLabel ?? t('preview.addNote')}
        </Button>
      )}
    </Box>
  );
}
