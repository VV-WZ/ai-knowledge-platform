#!/bin/sh
# FunctionWeb build adapter for the pnpm monorepo root.
#
# It is copied to the deployment package root as `build.sh` by
# apps/web/deploy/prepare-source.ps1, so the working directory here is the
# package root (root package.json + pnpm-workspace.yaml + apps/web).
#
# Result: `dist/` contains the Next.js standalone server, its traced
# production node_modules, the built static assets, public/ files and run.sh.
set -eu

export NPM_CONFIG_REGISTRY='https://registry.npmjs.org/'
export NEXT_TELEMETRY_DISABLED=1
export CI=1

PNPM_VERSION='12.18.0'

npx --yes "pnpm@${PNPM_VERSION}" install \
  --frozen-lockfile \
  --registry='https://registry.npmjs.org/'

# next.config.ts enables `output: "standalone"` on non-Windows builds.
npx --yes "pnpm@${PNPM_VERSION}" --filter @kb/web run build

STANDALONE='apps/web/.next/standalone'
if [ ! -d "$STANDALONE" ]; then
  echo "build.sh: missing Next.js standalone output at $STANDALONE" >&2
  exit 1
fi

rm -rf dist
mkdir -p dist
cp -R "$STANDALONE"/. dist/

# Next.js never copies `public/` or `.next/static` into the standalone
# bundle; both are served by the standalone server from its own directory.
# In a pnpm workspace the bundle keeps the workspace-relative layout, so the
# application root may be `dist/apps/web` instead of `dist`.
if [ -f "$STANDALONE/server.js" ]; then
  APP_DIR='.'
else
  APP_DIR='apps/web'
fi

if [ ! -f "dist/$APP_DIR/server.js" ]; then
  echo "build.sh: cannot locate server.js in the standalone output" >&2
  exit 1
fi

mkdir -p "dist/$APP_DIR/.next"
cp -R apps/web/.next/static "dist/$APP_DIR/.next/static"

if [ -d apps/web/public ]; then
  mkdir -p "dist/$APP_DIR/public"
  cp -R apps/web/public/. "dist/$APP_DIR/public/"
fi

cp run.sh dist/run.sh
chmod 755 dist/run.sh

echo "build.sh: standalone artifact ready (app dir: $APP_DIR)"
