#!/usr/bin/env bash
# Deploy status.armands.dev: merge this instance overlay onto a vivace
# checkout and push to Cloudflare.
#
# Usage:
#   ./deploy.sh                 # deploy
#   VIVACE_DIR=../vivace ./deploy.sh
#
# First run also needs:
#   npx wrangler d1 create armands-status        # -> database_id into wrangler.toml
#   npx wrangler d1 execute armands-status --remote --file=schema.sql
#   npx wrangler secret put INGEST_TOKEN
set -euo pipefail

cd "$(dirname "$0")"
VIVACE_DIR="$(realpath "${VIVACE_DIR:-../vivace}")"
BUILD_DIR=".build"

if [ ! -f "$VIVACE_DIR/src/platforms/cloudflare/worker.js" ]; then
  echo "vivace checkout not found at $VIVACE_DIR (set VIVACE_DIR)" >&2
  exit 1
fi

echo "▸ syncing vivace core from $VIVACE_DIR"
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR"
rsync -a \
  --exclude node_modules --exclude .git --exclude data --exclude .build \
  --exclude 'src/generated' --exclude 'status.yml' --exclude 'wrangler.toml' \
  --exclude '/incidents' \
  "$VIVACE_DIR"/ "$BUILD_DIR"/

echo "▸ applying instance overlay"
cp status.yml wrangler.toml "$BUILD_DIR"/
mkdir -p "$BUILD_DIR/web" "$BUILD_DIR/incidents"
cp web/theme.css "$BUILD_DIR/web/theme.css"
rsync -a --exclude '.gitkeep' incidents/ "$BUILD_DIR/incidents/" 2>/dev/null || true

echo "▸ building + deploying"
cd "$BUILD_DIR"
npm install --no-audit --no-fund
npm run build
npx wrangler deploy "$@"

echo "✔ deployed — https://status.armands.dev"
