# status.armands.dev

A [vivace](https://github.com/bozsikarmand/vivace) instance showing live availability of the armands sites.

## For reviewers

This repo is a **deployment overlay**, not an application: the status page
code lives in [vivace](https://github.com/bozsikarmand/vivace) (pinned here as
the git submodule `vendor/vivace`). This repo carries only the instance files —
`status.yml` (the monitored sites), `web/theme.css` (the skin), `wrangler.toml`
(Cloudflare Worker + D1 binding), the deploy script, and the independent
checker `tools/check-and-push.mjs` that a scheduled GitLab CI job runs.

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

## Production

- **Display + storage:** Cloudflare Worker (`armands-status`) + D1 — deployed from this repo via `./deploy.sh`.
- **Measurement:** independent — a scheduled GitLab CI job **in this repo** (`.gitlab-ci.yml` → `tools/check-and-push.mjs`) reads `status.yml` and pushes results to `POST /api/ingest`. No Cloudflare cron here on purpose.

## Setup (first run)

```bash
# 1. database
npx wrangler d1 create armands-status     # paste database_id into wrangler.toml
npx wrangler d1 execute armands-status --remote --file=../vivace/schema.sql   # schema.sql lives in vivace

# 2. token for the CI checker (same value as this repo's GitLab CI variable INGEST_TOKEN)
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
