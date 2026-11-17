# status.armands.dev

A [vivace](../vivace) instance showing live availability of the armands sites.

- **Display + storage:** Cloudflare Worker (`armands-status`) + D1 — deployed from this repo via `./deploy.sh`.
- **Measurement:** independent — a scheduled GitLab CI job **in this repo** (`.gitlab-ci.yml` → `tools/check-and-push.mjs`) reads `status.yml` and pushes results to `POST /api/ingest`. No Cloudflare cron here on purpose.

## Setup (first run)

```bash
# 1. database
npx wrangler d1 create armands-status     # paste database_id into wrangler.toml
npx wrangler d1 execute armands-status --remote --file=schema.sql

# 2. token for the CI checker (shared with the uptime repo's INGEST_TOKEN variable)
npx wrangler secret put INGEST_TOKEN

# 3. deploy (status.armands.dev must be DNS-on-Cloudflare for the custom domain)
./deploy.sh
```

## Day-to-day

- Add/remove a service → edit `status.yml`, then `./deploy.sh`.
- Report an incident → drop a markdown file in `incidents/` (front matter format in `../vivace/docs/config-reference.md`), then `./deploy.sh`.
- Change the look → edit `web/theme.css`, then `./deploy.sh`.

The `.build/` directory is a throwaway merge of vivace core + this overlay; it is gitignored.
