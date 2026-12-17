import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createServer } from 'node:net';
import { redirectedAddress, sendMail, senderOf, setHeldMailHandler, smtpConfig } from '../../apps/api/src/mailer';

/** Minimal fake SMTP catcher: records envelope + message, then accepts. */
async function withFakeSmtp(fn: (port: number, seen: { mailFrom: string; rcptTo: string; data: string }) => Promise<void>) {
  const seen = { mailFrom: '', rcptTo: '', data: '' };
  const server = createServer((socket) => {
    socket.write('220 fake ESMTP\r\n');
    let buffer = '';
    let inData = false;
    let dataLines: string[] = [];
    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\r\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (inData) {
          if (line === '.') {
            inData = false;
            seen.data = dataLines.join('\n');
            dataLines = [];
            socket.write('250 OK\r\n');
          } else {
            dataLines.push(line);
          }
          continue;
        }
        if (line.startsWith('EHLO')) socket.write('250-fake\r\n250 HELP\r\n');
        else if (line.startsWith('MAIL FROM:')) {
          seen.mailFrom = line;
          socket.write('250 OK\r\n');
        } else if (line.startsWith('RCPT TO:')) {
          seen.rcptTo = line;
          socket.write('250 OK\r\n');
        } else if (line === 'DATA') {
          inData = true;
          socket.write('354 End data\r\n');
        } else if (line === 'QUIT') socket.write('221 Bye\r\n');
      }
    });
  });
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
  } catch {
    server.close();
    return null; // localhost bind blocked (sandboxed CI) — caller skips
  }
  const port = (server.address() as { port: number }).port;
  try {
    await fn(port, seen);
  } catch (e: any) {
    if (e?.code === 'EPERM' || e?.code === 'ESOCKET') {
      server.close();
      return null;
    }
    throw e;
  } finally {
    server.close();
  }
  return seen;
}

test('sendMail delivers envelope and message to SMTP', async (t) => {
  process.env.SMTP_HOST = '127.0.0.1';
  try {
    const seen = await withFakeSmtp(async (port) => {
      process.env.SMTP_PORT = String(port);
      await sendMail({ to: 'user@acme.example', subject: 'Welcome', text: 'Hello\n.Second line' });
    });
    if (!seen) {
      t.skip('localhost bind blocked in this environment');
      return;
    }
    assert.match(seen.mailFrom, /worktime@localhost/);
    assert.match(seen.rcptTo, /user@acme\.example/);
    assert.match(seen.data, /Subject: Welcome/);
    assert.match(seen.data, /Hello/);
    assert.match(seen.data, /^\.\.Second line/m);
  } finally {
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
  }
});

test('sendMail fails fast when nothing listens', async () => {
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = '1';
  await assert.rejects(() => sendMail({ to: 'a@b.c', subject: 'x', text: 'y' }, 1000));
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_PORT;
});

test('smtpConfig has no auth/secure by default (local catcher), picks both up when set', () => {
  const bare = smtpConfig();
  assert.equal(bare.auth, undefined);
  assert.equal(bare.secure, false);

  process.env.SMTP_USER = 'relay-user';
  process.env.SMTP_PASSWORD = 'relay-pass';
  process.env.SMTP_SECURE = 'true';
  try {
    const configured = smtpConfig();
    assert.deepEqual(configured.auth, { user: 'relay-user', pass: 'relay-pass' });
    assert.equal(configured.secure, true);
  } finally {
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASSWORD;
    delete process.env.SMTP_SECURE;
  }
});

test('smtpConfig requires both user and password — one alone does not enable auth', () => {
  process.env.SMTP_USER = 'only-user';
  try {
    assert.equal(smtpConfig().auth, undefined);
  } finally {
    delete process.env.SMTP_USER;
  }
});

test('a failed send is logged and reported as smtp failed, without the password', async () => {
  const { sendMail, lastSmtpStatus } = await import('../../apps/api/src/mailer');
  const saved = { ...process.env };
  const warnings: string[] = [];
  const warn = console.warn;
  console.warn = (m: string) => warnings.push(m);
  try {
    Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: '9', SMTP_USER: 'info@example.ch', SMTP_PASSWORD: 'very-secret-pw' });
    await assert.rejects(sendMail({ to: 'a@example.ch', subject: 'Test', text: 'x' }, 2000));
    assert.equal(lastSmtpStatus(), 'failed');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /127\.0\.0\.1:9 failed/);
    assert.doesNotMatch(warnings[0], /very-secret-pw/);
  } finally {
    console.warn = warn;
    process.env = saved;
  }
});

test('the sender: from as given, else a name with the configured address alone', () => {
  assert.equal(senderOf({ from: 'a@x.ch', fromName: 'Club' }, 'app@x.ch'), 'a@x.ch');
  assert.equal(senderOf({}, '"App" <app@x.ch>'), '"App" <app@x.ch>');
  assert.deepEqual(senderOf({ fromName: 'FC Social' }, '"App" <app@x.ch>'), { name: 'FC Social', address: 'app@x.ch' });
  assert.deepEqual(senderOf({ fromName: 'FC "Social"\r\nBcc: x@y' }, 'app@x.ch'), { name: 'FC Social Bcc: x@y', address: 'app@x.ch' });
  assert.equal(senderOf({ fromName: '  ' }, 'app@x.ch'), 'app@x.ch');
});

test('MAIL_REDIRECT: a demo seed\'s address goes to the rule, any other stays', () => {
  const rule = 'info+dev+{local}+{company}@example.org';
  assert.equal(redirectedAddress('admin@acme.com', rule), 'info+dev+admin+acme@example.org');
  assert.equal(redirectedAddress('Marco.Rossi@social.example', rule), 'info+dev+marco.rossi+social@example.org');
  assert.equal(redirectedAddress('ueli@SOCIAL.COM', rule), 'info+dev+ueli+social@example.org');
  assert.equal(redirectedAddress('factures@banque.example', rule), 'info+dev+factures+banque@example.org');
  assert.equal(redirectedAddress('Uma S <uma@social.com>', rule), 'Uma S <info+dev+uma+social@example.org>');
  assert.equal(redirectedAddress('someone@gmail.com', rule), 'someone@gmail.com');
  assert.equal(redirectedAddress('x@notacme.com', rule), 'x@notacme.com');
  assert.equal(redirectedAddress('admin@acme.com', ''), 'admin@acme.com');
  assert.equal(redirectedAddress('admin@acme.com', undefined), 'admin@acme.com');
});

test('sendMail sends a demo seed\'s address to MAIL_REDIRECT', async (t) => {
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.MAIL_REDIRECT = 'info+test+{local}+{company}@example.org';
  try {
    const seen = await withFakeSmtp(async (port) => {
      process.env.SMTP_PORT = String(port);
      await sendMail({ to: 'admin@acme.com', subject: 'Hi', text: 'Hello' });
    });
    if (!seen) {
      t.skip('localhost bind blocked in this environment');
      return;
    }
    assert.match(seen.rcptTo, /info\+test\+admin\+acme@example\.org/);
    assert.doesNotMatch(seen.data, /admin@acme\.com/);
  } finally {
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    delete process.env.MAIL_REDIRECT;
  }
});

test('an organization\'s mail passes the test mailbox first: held, sent on for the rest, or sent as it is', async () => {
  process.env.SMTP_HOST = '127.0.0.1';
  process.env.SMTP_PORT = '1'; // nothing listens: a mail that is sent fails
  const asked: { orgId: string; to: unknown }[] = [];
  try {
    setHeldMailHandler(async (orgId, mail) => {
      asked.push({ orgId, to: mail.to });
      return null; // all held
    });
    await sendMail({ to: 'anna@club.example', subject: 'Invitation', text: 'Hi', organizationId: 'org-1' }, 1000);
    await sendMail({ to: 'x@club.example', subject: 'News', text: 'Hi', bulk: { organizationId: 'org-2' } }, 1000);
    assert.deepEqual(asked, [{ orgId: 'org-1', to: 'anna@club.example' }, { orgId: 'org-2', to: 'x@club.example' }]);

    // A mail of no organization (sign-in, the operator's) and a released one are not asked about: sent (and fail here).
    await assert.rejects(() => sendMail({ to: 'a@b.ch', subject: 'x', text: 'y' }, 1000));
    await assert.rejects(() => sendMail({ to: 'a@b.ch', subject: 'x', text: 'y', organizationId: 'org-1', release: true }, 1000));
    assert.equal(asked.length, 2);

    // What the mailbox gives back is sent.
    setHeldMailHandler(async (_orgId, mail) => ({ ...mail, to: 'real@club.ch' }));
    await assert.rejects(() => sendMail({ to: ['real@club.ch', 'anna@club.example'], subject: 'x', text: 'y', organizationId: 'org-1' }, 1000));
  } finally {
    setHeldMailHandler(null);
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
  }
});
