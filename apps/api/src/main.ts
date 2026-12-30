import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { RequestMethod } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { WsAdapter } from '@nestjs/platform-ws';
import { AppModule } from './app.module';
import { verifySmtp } from './mailer';
import { corsOrigins, corsOriginsFor } from './cors';
import { WELL_KNOWN } from './mcp-oauth';
import { devSiteAddress } from './website.controller';
import { siteRobotsTag } from './website-limits';

async function bootstrap() {
  // forceCloseConnections: on a stop, open keep-alive connections (the edge Caddy holds some) and WebSockets are
  // closed at once, so app.close() does not wait for them.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { forceCloseConnections: true });
  // A stop (docker stop at a deploy: SIGTERM; Ctrl-C: SIGINT) ends the API cleanly in well under a second: the
  // services stop their timers (onModuleDestroy), then the process exits. Without it Docker waited its full 10 s
  // and killed it. In a container this needs `init: true` (compose), as Node as PID 1 ignores SIGTERM.
  app.enableShutdownHooks();
  // Only the web app and the website (cors.ts), the public paths for every origin; without APP_BASE_URL every origin, as before.
  const origins = corsOrigins();
  app.enableCors((req: { url?: string }, done: (err: Error | null, options: object) => void) =>
    done(null, { origin: corsOriginsFor(req.url, origins), exposedHeaders: ['X-Document-Encryption', 'X-Document-Id', 'Content-Disposition', 'WWW-Authenticate', 'Mcp-Session-Id', 'Mcp-Protocol-Version'] }));
  // A website's redirects (an imported one has hundreds) are more than Express's 100 kB.
  app.useBodyParser('json', { limit: '1mb' });
  // In development a website is reached without its path of the API: http://<name>.localhost:8001/kontakt.
  // A test instance's websites stay out of search engines (SITES_NOINDEX).
  app.use((req: Request, res: Response, next: NextFunction) => {
    const robots = siteRobotsTag(req.originalUrl);
    if (robots) res.set('X-Robots-Tag', robots);
    const to = req.method === 'GET' ? devSiteAddress(req.headers.host, req.originalUrl) : null;
    if (to) res.redirect(302, to);
    else next();
  });
  // The OAuth metadata AI clients look for (MCP, mcp-oauth.controller.ts) lives at the origin's root.
  app.setGlobalPrefix('api/v1', { exclude: WELL_KNOWN.map((path) => ({ path, method: RequestMethod.GET })) });
  // Notifications' WebSocket gateway (path '/ws/notifications') shares this same HTTP
  // server/port — only upgrade requests on that path are intercepted, every REST route
  // is untouched. No Caddy changes needed: reverse_proxy already forwards WS upgrades.
  app.useWebSocketAdapter(new WsAdapter(app));
  const port = Number(process.env.API_PORT ?? 8001);
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`api listening on ${port}`);
  if (!process.env.DOCUMENTS_KEY) {
    // eslint-disable-next-line no-console
    console.warn('WARNING: DOCUMENTS_KEY is not set: uploaded documents are stored unencrypted. Generate one with `openssl rand -base64 32`.');
  }
  // In the background: a slow or unreachable relay must not hold up the start.
  void verifySmtp();
  if (!process.env.DATABASE_URL) {
    // Offline mode is deliberate (endpoints return empty/offline shapes), but it looks like
    // success from the UI — e.g. every login "works" and does nothing — so say so loudly.
    // eslint-disable-next-line no-console
    console.warn(
      'WARNING: DATABASE_URL is not set — running in OFFLINE mode, nothing is read or written. ' +
        'Start it with npm run dev:api, or set DATABASE_URL.',
    );
  }
}
bootstrap().catch((err: NodeJS.ErrnoException) => {
  // eslint-disable-next-line no-console
  console.error(
    err?.code === 'EADDRINUSE'
      ? `ERROR: port ${process.env.API_PORT ?? 8001} is already in use (another API still running?)`
      : err,
  );
  process.exit(1);
});
