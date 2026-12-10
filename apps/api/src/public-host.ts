import { lookup } from 'node:dns/promises';

/**
 * A server an organization names (its own SMTP account, organization_mail) must not lie in the instance's own networks:
 * otherwise an organization could reach the hosting network through the API. The sales module has the same check for
 * its mailbox.
 */

/** Loopback, private, link-local, carrier-grade NAT, multicast and reserved addresses (v4 and v6). */
export function isPrivateAddress(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i.exec(ip);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v6 = ip.toLowerCase();
  return v6 === '::' || v6 === '::1' || /^f[cd][0-9a-f]{2}:/.test(v6) || /^fe[89ab][0-9a-f]:/.test(v6) || /^ff/.test(v6);
}

/**
 * Refuses a host that resolves to one of the instance's own networks, unless `MAIL_PRIVATE_HOSTS=on` (development:
 * Mailpit on localhost). Throws an error with code EPRIVATEHOST.
 */
export async function publicHost(host: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (env.MAIL_PRIVATE_HOSTS === 'on') return;
  const found = await lookup(host, { all: true });
  if (!found.length || found.some((a) => isPrivateAddress(a.address))) throw Object.assign(new Error('private host'), { code: 'EPRIVATEHOST' });
}
