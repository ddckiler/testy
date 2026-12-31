#!/usr/bin/env bash
# Локальний гейт: те саме, що перевіряє GitHub Actions (.github/workflows/ci.yml).
set -euo pipefail
cd "$(dirname "$0")/.."
export NEXT_TELEMETRY_DISABLED=1
echo "▶ типи";  npm run -s typecheck
echo "▶ лінт";  npm run -s lint
echo "▶ unit";  npm test --silent
echo "▶ збірка"; npm run -s build
if ls tests/e2e/*.spec.ts >/dev/null 2>&1; then echo "▶ e2e"; npm run -s e2e; fi
echo "✅ гейт зелений"
