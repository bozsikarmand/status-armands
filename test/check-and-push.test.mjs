// tools/check-and-push.mjs against local fake targets and a fake ingest
// endpoint — no network, no Cloudflare.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../tools/check-and-push.mjs', import.meta.url));
const TOKEN = 'test-token';

let target;
let ingest;
let received = [];
let ingestStatus = 200;
let statusFile;

function listen(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(handler);
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

function run(args, env) {
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, ...args], { env: { ...process.env, ...env } }, (err, stdout, stderr) => {
      resolve({ code: err ? err.code : 0, stdout, stderr });
    });
  });
}

before(async () => {
  target = await listen((req, res) => {
    if (req.url === '/ok') return res.end('hello world');
    if (req.url === '/wrong-body') return res.end('something else');
    // Like Oracle APEX: redirects until the session cookie comes back.
    if (req.url.startsWith('/app')) {
      if ((req.headers.cookie ?? '').includes('SID=abc')) return res.end('app page');
      return res.writeHead(302, { location: `/app?try=${Date.now()}`, 'set-cookie': 'SID=abc; Path=/; HttpOnly' }).end();
    }
    res.writeHead(500).end('boom');
  });
  ingest = await listen((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received.push({ auth: req.headers.authorization, body: JSON.parse(body) });
      res.writeHead(ingestStatus, { 'content-type': 'application/json' }).end('{"recorded":3}');
    });
  });
  const base = `http://127.0.0.1:${target.address().port}`;
  const dir = mkdtempSync(path.join(tmpdir(), 'status-armands-test-'));
  statusFile = path.join(dir, 'status.yml');
  writeFileSync(
    statusFile,
    `services:
  - { id: up, name: Up, url: ${base}/ok, expect_body: hello }
  - { id: body, name: Body, url: ${base}/wrong-body, expect_body: hello }
  - { id: down, name: Down, url: ${base}/fail }
`,
  );
});

after(() => {
  target.close();
  ingest.close();
});

const env = () => ({
  STATUS_FILE: statusFile,
  INGEST_URL: `http://127.0.0.1:${ingest.address().port}/api/ingest`,
  INGEST_TOKEN: TOKEN,
});

test('pushes one batch with the bearer token and fails the job on a failed check', async () => {
  received = [];
  const { code } = await run([], env());
  assert.equal(code, 1);
  assert.equal(received.length, 1);
  assert.equal(received[0].auth, `Bearer ${TOKEN}`);
  const byId = Object.fromEntries(received[0].body.checks.map((c) => [c.service, c]));
  assert.equal(byId.up.ok, 1);
  assert.equal(byId.up.status_code, 200);
  assert.equal(byId.body.ok, 0);
  assert.match(byId.body.error, /body does not contain/);
  assert.equal(byId.down.ok, 0);
  assert.equal(byId.down.status_code, 500);
  for (const c of received[0].body.checks) assert.ok(Number.isInteger(c.ts) && Number.isInteger(c.response_ms));
});

test('--dry-run prints the payload and never POSTs', async () => {
  received = [];
  const { code, stdout } = await run(['--dry-run'], env());
  assert.equal(code, 1);
  assert.equal(received.length, 0);
  assert.match(stdout, /--dry-run: not pushing/);
  assert.match(stdout, /"service": "up"/);
});

test('an ingest failure is only a warning', async () => {
  received = [];
  ingestStatus = 503;
  const all_ok = path.join(path.dirname(statusFile), 'ok.yml');
  writeFileSync(all_ok, `services:\n  - { id: up, name: Up, url: http://127.0.0.1:${target.address().port}/ok }\n`);
  const { code, stderr } = await run([], { ...env(), STATUS_FILE: all_ok });
  ingestStatus = 200;
  assert.equal(received.length, 1);
  assert.equal(code, 0);
  assert.match(stderr, /WARNING: ingest failed HTTP 503/);
});

test('cookies: true follows a session-cookie redirect; without it the check fails', async () => {
  const file = path.join(path.dirname(statusFile), 'cookies.yml');
  const base = `http://127.0.0.1:${target.address().port}`;
  writeFileSync(
    file,
    `services:
  - { id: jar, name: Jar, url: ${base}/app, cookies: true, expect_body: app page }
  - { id: nojar, name: NoJar, url: ${base}/app }
`,
  );
  const { stdout } = await run(['--dry-run'], { STATUS_FILE: file });
  const payload = JSON.parse(stdout.slice(stdout.indexOf('{')));
  const byId = Object.fromEntries(payload.checks.map((c) => [c.service, c]));
  assert.equal(byId.jar.ok, 1);
  assert.equal(byId.jar.status_code, 200);
  assert.equal(byId.nojar.ok, 0);
});
