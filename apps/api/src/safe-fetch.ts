import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';

/**
 * Reading a page or picture of another website on someone's behalf (the website import, website-import.service.ts):
 * only public addresses on the ports of the web, never the instance's own network, whatever the name resolves to and
 * wherever a redirect leads (each hop checked, the address checked when the connection is made, so a name that
 * resolves differently the second time gains nothing); a size and a time limit; nothing sent but the request itself
 * (no cookies, no credentials).
 */

const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23],
  ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) blocked.addSubnet(net, bits, 'ipv6');

/** Development only (`WEBSITE_IMPORT_LOCAL=on`): the machine itself (127.0.0.1, ::1) counts as public, for a test site. */
function localAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.WEBSITE_IMPORT_LOCAL?.trim() === 'on' && env.NODE_ENV !== 'production';
}

/** Whether an IP address is one of the public internet (not private, loopback, link-local, reserved, multicast, documentation). */
export function isPublicAddress(ip: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const family = isIP(ip);
  if (!family) return false;
  if (localAllowed(env) && (ip === '127.0.0.1' || ip === '::1')) return true;
  if (family === 4) return !blocked.check(ip, 'ipv4');
  const lower = ip.toLowerCase();
  // An IPv4 address written as IPv6 (::ffff:10.0.0.1) is that IPv4 address.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (mapped) return isPublicAddress(mapped[1], env);
  return !blocked.check(lower, 'ipv6');
}

/** An address the import may read: http(s), no user or password, the web's ports, a host name or a public IP. */
export function fetchableUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (url.port && !(url.port === '80' || url.port === '443' || (localAllowed() && url.hostname === 'localhost') || (localAllowed() && url.hostname === '127.0.0.1'))) return null;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return isPublicAddress(host) ? url : null;
  if (host === 'localhost' || host.endsWith('.localhost')) return localAllowed() ? url : null;
  // A name with at least one dot, of letters, digits and hyphens (no internal single-label names).
  return /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i.test(host) ? url : null;
}

export class FetchRefused extends Error {
  constructor(readonly code: 'fetch-address' | 'fetch-too-big' | 'fetch-timeout' | 'fetch-status' | 'fetch-failed' | 'fetch-redirects', detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

/** The DNS lookup the connection uses: every address the name has must be public, else the connection is refused. */
function publicLookup(hostname: string, options: { all?: boolean; family?: number | string }, callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void): void {
  dnsLookup(hostname, { all: true, family: typeof options.family === 'number' ? options.family : 0 }, (err, addresses) => {
    if (err) return callback(err, '');
    const list = addresses as LookupAddress[];
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) {
      const refused = new FetchRefused('fetch-address', hostname) as unknown as NodeJS.ErrnoException;
      return callback(refused, '');
    }
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

export interface Fetched {
  /** The address that answered (after redirects). */
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
}

export interface SafeGetOptions {
  maxBytes: number;
  timeoutMs: number;
  accept?: string;
  maxRedirects?: number;
}

const USER_AGENT = 'Mozilla/5.0 (compatible; website-import; +https://www.w3.org/)';

/** One GET without following redirects. */
function getOnce(url: URL, options: SafeGetOptions, signal: AbortSignal): Promise<{ status: number; location: string | null; contentType: string; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(url, {
      method: 'GET',
      headers: { 'user-agent': USER_AGENT, accept: options.accept ?? '*/*', 'accept-encoding': 'gzip, deflate, br', 'accept-language': 'de,fr;q=0.8,it;q=0.7,en;q=0.6' },
      lookup: publicLookup as never,
      signal,
      agent: false,
    }, (res) => {
      const status = res.statusCode ?? 0;
      const location = status >= 300 && status < 400 ? (res.headers.location ?? null) : null;
      const contentType = String(res.headers['content-type'] ?? '').toLowerCase();
      if (location || status >= 400) {
        res.resume();
        return resolve({ status, location, contentType, body: Buffer.alloc(0) });
      }
      const declared = Number(res.headers['content-length']);
      if (Number.isFinite(declared) && declared > options.maxBytes) {
        res.destroy();
        return reject(new FetchRefused('fetch-too-big'));
      }
      const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase().trim();
      const stream = encoding === 'gzip' || encoding === 'x-gzip' ? res.pipe(createGunzip()) : encoding === 'deflate' ? res.pipe(createInflate()) : encoding === 'br' ? res.pipe(createBrotliDecompress()) : res;
      const chunks: Buffer[] = [];
      let size = 0;
      stream.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > options.maxBytes) {
          res.destroy();
          stream.destroy();
          reject(new FetchRefused('fetch-too-big'));
          return;
        }
        chunks.push(chunk);
      });
      stream.on('end', () => resolve({ status, location: null, contentType, body: Buffer.concat(chunks) }));
      stream.on('error', (e: Error) => reject(e instanceof FetchRefused ? e : new FetchRefused('fetch-failed', e.message)));
    });
    req.on('error', (e: Error) => reject(e instanceof FetchRefused ? e : (e as { cause?: unknown }).cause instanceof FetchRefused ? (e as { cause: FetchRefused }).cause : signal.aborted ? new FetchRefused('fetch-timeout') : new FetchRefused('fetch-failed', e.message)));
    req.end();
  });
}

/**
 * GETs a public address, following at most `maxRedirects` redirects (default 5), each checked like the first; throws
 * FetchRefused. A status of 400 or more is returned (empty body), not thrown.
 */
export async function safeGet(raw: string, options: SafeGetOptions): Promise<Fetched> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  let url = fetchableUrl(raw);
  if (!url) throw new FetchRefused('fetch-address', raw);
  for (let hop = 0; hop <= (options.maxRedirects ?? 5); hop++) {
    const answer = await getOnce(url, options, signal).catch((e: unknown) => {
      if (e instanceof FetchRefused) throw e;
      throw signal.aborted ? new FetchRefused('fetch-timeout') : new FetchRefused('fetch-failed', e instanceof Error ? e.message : String(e));
    });
    if (!answer.location) return { url: url.toString(), status: answer.status, contentType: answer.contentType, body: answer.body };
    let next: URL | null;
    try {
      next = fetchableUrl(new URL(answer.location, url).toString());
    } catch {
      next = null;
    }
    if (!next) throw new FetchRefused('fetch-address', answer.location);
    url = next;
  }
  throw new FetchRefused('fetch-redirects');
}
