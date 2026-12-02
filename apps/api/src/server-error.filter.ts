import { ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';

/** Crockford's base 32 without the letters people mix up (I, L, O, U): easy to read out on the phone. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A short reference for one server error, e.g. `F7K2-9QXA`: in the log and in the answer, so support finds the one. */
export function serverErrorRef(bytes: Buffer = randomBytes(8)): string {
  const chars = [...bytes].map((b) => ALPHABET[b % 32]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

/** The request's path for the log line, without its query (a search may hold a name). */
export function loggedPath(req: Pick<Request, 'originalUrl' | 'url'>): string {
  return (req.originalUrl ?? req.url ?? '').split('?')[0];
}

/**
 * Every error a handler did not answer itself (handlers return `{ ok: false, error }`, CLAUDE.md): a thrown exception,
 * a bug, a database that went away. The answer is `{ ok: false, error: 'server-error', ref }` with status 500 (or the
 * exception's own 5xx), the web app shows the reference to copy (errorText.ts, ApiErrorAlert.tsx) and the log has the
 * same reference with the method, the path and the stack, never the request's body or query.
 * Nest's own refusals below 500 (401 from the guard, 404 for an unknown route, 413 for a too large upload) stay as
 * Nest answers them. Registered for every module as APP_FILTER (app.module.ts).
 */
@Catch()
export class ServerErrorFilter extends BaseExceptionFilter {
  private readonly log = new Logger('ServerError');

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      // The notifications' WebSocket and others have their own handling; only say it happened.
      this.log.error(`${serverErrorRef()} in ${host.getType()}`, exception instanceof Error ? exception.stack : String(exception));
      return;
    }
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    if (status < 500) {
      super.catch(exception, host);
      return;
    }
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const ref = serverErrorRef();
    this.log.error(`${ref} ${req.method} ${loggedPath(req)} -> ${status}`, exception instanceof Error ? exception.stack : String(exception));
    if (res.headersSent) return;
    res.status(status).json({ ok: false, error: 'server-error', ref });
  }
}
