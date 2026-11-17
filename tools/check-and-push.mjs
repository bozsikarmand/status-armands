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

import { readFileSync } from 'node:fs';
import YAML from 'yaml';

const config = YAML.parse(readFileSync(new URL('../status.yml', import.meta.url), 'utf8'));
const services = config.services ?? [];
if (!services.length) {
  console.error('status.yml has no services');
  process.exit(1);
}

const ingestUrl = process.env.INGEST_URL;
const token = process.env.INGEST_TOKEN;

const results = [];
for (const s of services) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), s.timeout_ms ?? 10000);
  let ok = 0;
  let status_code = null;
  let error = null;
  try {
    const res = await fetch(s.url, {
      method: s.method ?? 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': 'vivace-ci-checker/0.1', accept: '*/*' },
    });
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

if (ingestUrl && token) {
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
