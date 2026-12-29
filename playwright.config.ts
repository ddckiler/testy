import { defineConfig } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Свіжа тека даних на кожен прогін; воркери Playwright успадковують її через env.
if (!process.env.TESTY_E2E_DATA) {
  process.env.TESTY_E2E_DATA = join(tmpdir(), `testy-e2e-${Date.now()}`);
  mkdirSync(process.env.TESTY_E2E_DATA, { recursive: true });
}

export const TEACHER_URL = "http://127.0.0.1:47900";
export const PUPIL_URL = "http://127.0.0.1:47901";

// Кожна спроба вийти в мережу з будь-якого процесу записується сюди; тест вимагає, щоб файл був порожній.
export const NO_NETWORK_LOG = join(process.env.TESTY_E2E_DATA, "no-network.log");

const env = {
  TESTY_DATA_DIR: process.env.TESTY_E2E_DATA,
  TESTY_MIGRATIONS: join(import.meta.dirname, "prisma/migrations"),
  TESTY_NO_NETWORK_LOG: NO_NETWORK_LOG,
  TESTY_LLM: "replay",
  TESTY_LLM_FIXTURES: join(import.meta.dirname, "tests/fixtures/llm"),
  TESTY_PUPIL_PORT: "47901",
  NEXT_TELEMETRY_DISABLED: "1",
  // npx інакше питає реєстр npm про оновлення — а мережу в e2e заборонено.
  npm_config_update_notifier: "false",
  NODE_OPTIONS: `--require ${join(import.meta.dirname, "tests/setup/no-network.cjs")}`,
};

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  globalSetup: "./tests/e2e/global-setup.ts",
  use: { baseURL: TEACHER_URL, trace: "retain-on-failure" },
  webServer: [
    // Без npx: npm сам ходить у реєстр, а мережу тут заборонено — запобіжник має ловити лише програму.
    { command: "bash scripts/e2e-teacher.sh", url: `${TEACHER_URL}/login`, env, reuseExistingServer: false, timeout: 240_000 },
    { command: "node scripts/build-pupil.mjs && node node_modules/tsx/dist/cli.mjs src/pupil/server.ts", url: `${PUPIL_URL}/api/sessions`, env, reuseExistingServer: false },
  ],
});
