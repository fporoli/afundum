// What a person reads for an API error code, in one place: a code with a text of its own (`errors.<code>`, also a
// plugin's) gets that, a server error its reference to quote to support, any other code is shown as it is (a page
// may have its own texts for its codes and fall back to this). The result fits into a sentence ("Could not save:
// {{error}}"). The details to copy for support (ApiErrorAlert, ErrorBoundary) come from `errorDetails`.
// Pure, tested in errorText.test.mjs.

type Translate = (key: string, vars?: Record<string, string>) => string;

/** A code, or an answer that carries one (`{ ok: false, error, ref }`, an ApiResult, a raw `res.json()`). */
export type ErrorSource = string | null | undefined | { error?: unknown; ref?: unknown };

function parts(source: ErrorSource): { code: string; ref: string | null } {
  if (source && typeof source === 'object') {
    return {
      code: typeof source.error === 'string' ? source.error : '',
      ref: typeof source.ref === 'string' && source.ref ? source.ref : null,
    };
  }
  return { code: source ?? '', ref: null };
}

/** Whether the code means the server failed (not a refusal): then a reference helps support. */
export function isServerError(code: string | null | undefined): boolean {
  return code === 'server-error' || /^http-5\d\d$/.test(code ?? '');
}

/** The text for an error code or answer, short enough to go into a page's sentence. */
export function errorText(t: Translate, source: ErrorSource): string {
  const { code, ref } = parts(source);
  if (!code) return t('common.unknownError');
  if (isServerError(code)) return ref ? t('errors.server-error-ref', { ref }) : t('errors.server-error');
  const key = `errors.${code}`;
  const text = t(key);
  return text === key ? code : text;
}

/** The reference of a server error in an answer, else null. */
export function errorRef(source: ErrorSource): string | null {
  return parts(source).ref;
}

export interface ErrorDetails {
  ref?: string | null;
  code?: string | null;
  /** A crash's message (`TypeError: …`), never data of people. */
  message?: string | null;
  /** The page's hash without its query (`#/flows`, not the id of what was open). */
  page: string;
  /** Already formatted with the app's locale. */
  time: string;
  version?: string | null;
}

/** The lines to copy and pass on to support, in the person's language. */
export function errorDetails(t: Translate, d: ErrorDetails): string {
  const lines: [string, string | null | undefined][] = [
    ['errors.details.ref', d.ref],
    ['errors.details.code', d.code],
    ['errors.details.message', d.message],
    ['errors.details.page', d.page || '#/'],
    ['errors.details.time', d.time],
    ['errors.details.version', d.version],
  ];
  return [t('errors.details.title'), ...lines.filter(([, v]) => v).map(([k, v]) => `${t(k)}: ${v}`)].join('\n');
}

/** The hash of a location without its query, for `ErrorDetails.page`. */
export function pageOf(hash: string): string {
  return hash.split('?')[0];
}

/** Whether a crash is a part of the app that could not be loaded: after a deploy, a reload fixes it. */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Unable to preload CSS/i.test(message);
}
