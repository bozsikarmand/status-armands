**English** · [Magyar](README.hu.md)

# status.armands.dev

A [vivace](https://github.com/bozsikarmand/vivace) instance showing live availability of the armands sites:
<https://status.armands.dev>.

## Status

Active since November 2026. The page is bilingual (Hungarian by default, with
an English switch) and has a light/dark toggle that defaults to the system
preference. The checker job moved here from the earlier `uptime` repo, so
the service list exists in one place only.

## What it monitors

The service list lives in `status.yml` (single source of truth for both the
page and the checker). It currently holds eleven services, each checked every
15 minutes: armands.dev, armands.site, armands.blog, armands.cv,
neumann.armands.dev, bar.armands.dev, labs.armands.dev,
kesesfigyelo.armands.dev (Késésfigyelő – Budapest transit delay tracker), its
Laravel and Oracle APEX demos (the APEX check follows redirects with a cookie
jar, `cookies: true`, because APEX redirects until its session cookie comes
back) and the health endpoint of the gtfsrt-delays collector (gtfsrt.armands.dev/healthz),
which fails when no minute has been stored for 5 minutes.
History is kept for 90 days.

## For reviewers

This repo is a **deployment overlay**, not an application: the status page
code lives in [vivace](https://github.com/bozsikarmand/vivace) (pinned here as
the git submodule `vendor/vivace`). This repo carries only the instance files —
`status.yml` (the monitored sites), `web/theme.css` (the skin), `wrangler.toml`
(Cloudflare Worker + D1 binding), the deploy script, and the independent
checker `tools/check-and-push.mjs` that a scheduled GitHub Actions workflow runs
every 15 minutes.

Run it locally — no Cloudflare account, Node.js 22.13+:

```bash
git clone --recurse-submodules https://github.com/bozsikarmand/status-armands.git
cd status-armands
npm ci
npm test            # checker against fake targets + a fake ingest endpoint
npm run local       # merge overlay onto vendor/vivace in .build/, seed ~90 days of demo history, serve :8787
```

Open <http://localhost:8787> (another port: `PORT=8790 npm run local`). The
local server runs vivace's Node adapter with its scheduler off — like
production, where checks only arrive via `POST /api/ingest`. To push real
checks of the listed sites into the local page (Mode B), in a second terminal:

```bash
npm run check                                   # check only, print the payload (--dry-run)
INGEST_URL=http://localhost:8787/api/ingest INGEST_TOKEN=local-dev-token \
  node tools/check-and-push.mjs                 # check and push to the local server
```

`local-dev-token` is only the default for `npm run local`; set `INGEST_TOKEN`
to override it. If you cloned without `--recurse-submodules`, run `git
submodule update --init`, or point `VIVACE_DIR` at any vivace checkout
(`../vivace` is used as a fallback, as in `deploy.sh`).

## Repository layout

| Path | Contents |
|---|---|
| `status.yml` | Page settings, colour tokens and the monitored services |
| `incidents/` | Incident posts (Markdown with front matter); empty for now |
| `web/theme.css` | The skin |
| `wrangler.toml` | Cloudflare Worker `armands-status`, D1 binding, custom domain; no cron trigger |
| `deploy.sh` | Merges the overlay onto a vivace checkout in `.build/` and deploys |
| `tools/check-and-push.mjs` | Independent checker run by GitHub Actions |
| `tools/local.mjs` | Local run on vivace's Node server (`npm run local`) |
| `test/` | `node:test` tests for the checker |
| `vendor/vivace` | vivace, pinned as a git submodule |
| `.github/workflows/check.yml` | Scheduled `check` workflow (every 15 minutes) |
| `.gitlab-ci.yml` | The same check, manual runs only |

## Production

- **Display + storage:** Cloudflare Worker (`armands-status`) + D1 — deployed from this repo via `./deploy.sh`.
- **Measurement:** independent — a scheduled GitHub Actions workflow **in this repo** (`.github/workflows/check.yml` → `tools/check-and-push.mjs`, every 15 minutes) reads `status.yml` and pushes results to `POST /api/ingest`. No Cloudflare cron here on purpose: the checks run outside the infrastructure that serves the page.
- **Checker behaviour:** a `GET` per service (10 s default timeout, `expect_status` 200 unless set), one batch POST with a bearer token. `cookies: true` follows redirects with a cookie jar, for apps such as APEX. A failed check fails the run, so GitHub sends its e-mail alert; a failed ingest is only a warning.
- **Why GitHub Actions:** Actions minutes are free for public repositories. The GitLab.com free tier (400 compute minutes a month) could not carry a 15-minute schedule, so the GitLab job is kept for manual runs only. Cloudflare Bot Fight Mode is off on the monitored zones: on the Free plan it cannot be bypassed, and it challenged the Actions runners (every check returned 403).
- **Repository secrets** (names only): `INGEST_URL`, `INGEST_TOKEN`. The workflow runs on its schedule, or by hand (`workflow_dispatch`).

## Setup (first run)

```bash
# 1. database
npx wrangler d1 create armands-status     # paste database_id into wrangler.toml
npx wrangler d1 execute armands-status --remote --file=vendor/vivace/schema.sql   # schema.sql comes from the vivace submodule

# 2. token for the checker (same value as this repo's GitHub secret INGEST_TOKEN)
npx wrangler secret put INGEST_TOKEN

# 3. deploy (status.armands.dev must be DNS-on-Cloudflare for the custom domain)
./deploy.sh
```

## Day-to-day

- Add/remove a service → edit `status.yml`, then `./deploy.sh`.
- Report an incident → drop a markdown file in `incidents/` (front matter format in vivace's [`docs/config-reference.md`](https://github.com/bozsikarmand/vivace/blob/main/docs/config-reference.md)), then `./deploy.sh`.
- Change the look → edit `web/theme.css`, then `./deploy.sh`.

- Dry-run the checker → `npm run check` (prints the results and the payload, never POSTs).

`./deploy.sh` uses the sibling checkout `../vivace` (override with
`VIVACE_DIR`, e.g. `VIVACE_DIR=vendor/vivace ./deploy.sh`). The `.build/`
directory is a throwaway merge of vivace core + this overlay, shared by
`deploy.sh` and `npm run local`; it is gitignored.

## Licence

No licence file in this repo. vivace itself is [MIT](https://github.com/bozsikarmand/vivace/blob/main/LICENSE).

## Author

Armand Viktor Bozsik
