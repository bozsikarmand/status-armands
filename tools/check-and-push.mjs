#!/usr/bin/env node
// Checker for the status-armands GitLab CI job.
//
// Single source of truth: reads services straight from this repo's
// status.yml — the service list lives in exactly one place. Checks each
// URL, pushes the batch to the vivace ingest endpoint (Mode B), and exits
// non-zero if any check failed (GitLab e-mail alert preserved).
//
// Env: INGEST_URL, INGEST_TOKEN (CI variables). Without them the script
// only checks and reports.
//
// Flags / local use:
//   --dry-run            check and print the ingest payload, never POST
//   STATUS_FILE=path     read services from another YAML file (tests)
//
// Per-service options besides url: method, expect_status (default 200),
// expect_body (substring), timeout_ms (default 10000), cookies (true: follow
// redirects with a cookie jar).

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import YAML from 'yaml';

const dryRun = process.argv.includes('--dry-run');
const statusFile = process.env.STATUS_FILE
  ? resolve(process.env.STATUS_FILE)
  : new URL('../status.yml', import.meta.url);
const config = YAML.parse(readFileSync(statusFile, 'utf8'));
const services = config.services ?? [];
if (!services.length) {
  console.error('status.yml has no services');
  process.exit(1);
}

const ingestUrl = process.env.INGEST_URL;
const token = process.env.INGEST_TOKEN;

// Follows redirects by hand, carrying cookies like a browser. Needed for apps
// such as Oracle APEX that redirect until a session cookie comes back.
async function fetchWithCookies(url, init, maxRedirects = 10) {
  const jar = new Map();
  for (let i = 0; i <= maxRedirects; i++) {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(url, {
      ...init,
      redirect: 'manual',
      headers: { ...init.headers, ...(cookie ? { cookie } : {}) },
    });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [pair] = c.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
    const location = res.headers.get('location');
    if (res.status < 300 || res.status >= 400 || !location) return res;
    url = new URL(location, url).href;
  }
  throw new Error(`more than ${maxRedirects} redirects`);
}

const results = [];
for (const s of services) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), s.timeout_ms ?? 10000);
  let ok = 0;
  let status_code = null;
  let error = null;
  try {
    const init = {
      method: s.method ?? 'GET',
      signal: controller.signal,
      headers: { 'user-agent': 'vivace-ci-checker/0.1', accept: '*/*' },
    };
    const res = s.cookies
      ? await fetchWithCookies(s.url, init)
      : await fetch(s.url, { ...init, redirect: 'follow' });
    status_code = res.status;
    ok = res.status === (s.expect_status ?? 200) ? 1 : 0;
    if (ok && s.expect_body) {
      const text = await res.text();
      if (!text.includes(s.expect_body)) {
        ok = 0;
        error = `body does not contain ${JSON.stringify(s.expect_body)}`;
      }
    }
  } catch (cause) {
    error = cause?.name === 'AbortError' ? `timeout after ${s.timeout_ms ?? 10000}ms` : String(cause?.message ?? cause);
  } finally {
    clearTimeout(timer);
  }
  const response_ms = Date.now() - started;
  console.log(`${s.url} -> HTTP ${status_code ?? '—'} (${response_ms} ms)${error ? ` [${error}]` : ''}`);
  results.push({
    service: s.id,
    ok,
    status_code,
    response_ms,
    ts: Math.floor(started / 1000),
    ...(error ? { error } : {}),
  });
}

if (dryRun) {
  console.log(`--dry-run: not pushing. Payload${ingestUrl ? ` for ${ingestUrl}` : ''}:`);
  console.log(JSON.stringify({ checks: results }, null, 2));
} else if (ingestUrl && token) {
  const res = await fetch(ingestUrl, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ checks: results }),
  });
  console.log(`ingest -> HTTP ${res.status} ${await res.text()}`);
  if (!res.ok) {
    // Checks were fine — a push failure (e.g. temporary D1 quota) must not
    // trigger the e-mail alert. Warn only.
    console.error(`WARNING: ingest failed HTTP ${res.status} — not failing the job`);
  }
} else {
  console.log('INGEST_URL/INGEST_TOKEN not set — skipping status page push');
}

process.exit(results.every((r) => r.ok) ? 0 : 1);
