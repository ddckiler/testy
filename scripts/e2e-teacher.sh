#!/usr/bin/env bash
# Вчитель для e2e — той самий зібраний сервер (standalone), що їде в інсталятор, а не next dev.
# TESTY_E2E_TEACHER=<тека> — узяти готовий сервер (копію build/res/teacher з модулем бази під цю машину).
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -n "${TESTY_E2E_TEACHER:-}" ]; then
  cd "$TESTY_E2E_TEACHER"
else
  node node_modules/next/dist/bin/next build > /dev/null
  rm -rf .next/standalone/.next/static && cp -R .next/static .next/standalone/.next/static
  cd .next/standalone
fi
exec env PORT=47900 HOSTNAME=127.0.0.1 node server.js
