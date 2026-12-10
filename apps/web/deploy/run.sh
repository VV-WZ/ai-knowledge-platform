#!/bin/sh
# FunctionWeb runtime entry for the Next.js standalone server.
#
# `build.sh` copies this file next to the standalone output, so `$0` lives in
# the runtime artifact root. The server binds the platform-required port from
# `PORT`, on all interfaces, and stays in the foreground.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

if [ -f "$here/apps/web/server.js" ]; then
  app_dir="$here/apps/web"
else
  app_dir="$here"
fi

cd "$app_dir"

export NODE_ENV=production
export PORT="${PORT:-8000}"
# Containers usually export HOSTNAME with the pod name; force the wildcard
# address so the platform health check can reach the process.
export HOSTNAME=0.0.0.0

exec node server.js
