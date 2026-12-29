#!/usr/bin/env bash
# Вчитель для e2e — той самий зібраний сервер (standalone), що їде в інсталятор, а не next dev.
set -euo pipefail
cd "$(dirname "$0")/.."
node node_modules/next/dist/bin/next build > /dev/null
rm -rf .next/standalone/.next/static && cp -R .next/static .next/standalone/.next/static
cd .next/standalone
exec env PORT=47900 HOSTNAME=127.0.0.1 node server.js
