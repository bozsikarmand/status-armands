#!/usr/bin/env node
// Run this instance locally on vivace's Node server — no Cloudflare account.
//
//   npm run local                    # merge overlay into .build/, seed demo history, serve :8787
//   PORT=8790 npm run local
//   npm run local -- --no-seed       # start with an empty database
//
// vivace is taken from $VIVACE_DIR, else the pinned submodule vendor/vivace,
// else ../vivace (the same default as deploy.sh). The merge mirrors deploy.sh;
// the database lives in .build/data/ and is thrown away on the next run.
// Production deploys are unaffected: deploy.sh rebuilds .build/ from scratch.
import { spawnSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BUILD = path.join(ROOT, '.build');
const args = new Set(process.argv.slice(2));

const candidates = [process.env.VIVACE_DIR, path.join(ROOT, 'vendor/vivace'), path.join(ROOT, '../vivace')]
  .filter(Boolean)
  .map((p) => path.resolve(ROOT, p));
const vivace = candidates.find((p) => existsSync(path.join(p, 'src/platforms/node/server.js')));
if (!vivace) {
  console.error(
    'vivace checkout not found. Run `git submodule update --init`, or clone\n' +
      'https://github.com/bozsikarmand/vivace next to this repo, or set VIVACE_DIR.\n' +
      `Looked in: ${candidates.join(', ')}`,
  );
  process.exit(1);
}

console.log(`▸ syncing vivace core from ${vivace}`);
rmSync(BUILD, { recursive: true, force: true });
const SKIP = new Set(['node_modules', '.git', 'data', '.build', '.wrangler', '.env', 'status.yml', 'wrangler.toml', 'incidents', path.join('src', 'generated')]);
cpSync(vivace, BUILD, { recursive: true, filter: (src) => !SKIP.has(path.relative(vivace, src)) });

console.log('▸ applying instance overlay');
cpSync(path.join(ROOT, 'status.yml'), path.join(BUILD, 'status.yml'));
cpSync(path.join(ROOT, 'web/theme.css'), path.join(BUILD, 'web/theme.css'));
mkdirSync(path.join(BUILD, 'incidents'), { recursive: true });
for (const f of readdirSync(path.join(ROOT, 'incidents'))) {
  if (f !== '.gitkeep') cpSync(path.join(ROOT, 'incidents', f), path.join(BUILD, 'incidents', f), { recursive: true });
}

function sh(cmd, cmdArgs, env = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: BUILD, stdio: 'inherit', env: { ...process.env, ...env }, shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

console.log('▸ installing + building');
sh('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error']);
sh('npm', ['run', 'build']);

const DB_PATH = path.join(BUILD, 'data', 'vivace.db');
if (!args.has('--no-seed')) {
  if (existsSync(path.join(BUILD, 'tools/seed-demo.mjs'))) {
    sh(process.execPath, ['tools/seed-demo.mjs', '--reset'], { DB_PATH });
  } else {
    console.warn('! this vivace version has no tools/seed-demo.mjs — starting without demo history');
  }
}

// Local-only token so the checker can push to this server (Mode B):
//   INGEST_URL=http://localhost:8787/api/ingest INGEST_TOKEN=local-dev-token node tools/check-and-push.mjs
const INGEST_TOKEN = process.env.INGEST_TOKEN || 'local-dev-token';
const PORT = process.env.PORT || '8787';
console.log(`▸ starting vivace (checks off, like production; ingest token for this local run: ${INGEST_TOKEN === 'local-dev-token' ? 'local-dev-token' : '<from env>'})`);
const child = spawn(process.execPath, ['src/platforms/node/server.js'], {
  cwd: BUILD,
  stdio: 'inherit',
  env: { ...process.env, PORT, DB_PATH, INGEST_TOKEN, CHECKS: 'off' },
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
child.on('exit', (code) => process.exit(code ?? 0));
