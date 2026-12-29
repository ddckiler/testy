import { spawn } from "node:child_process";
import { join } from "node:path";

/** Worker не має своєї адреси для webServer, тож запускаємо його тут і гасимо після прогону. */
export default async function globalSetup() {
  const root = join(import.meta.dirname, "../..");
  const worker = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "src/worker/main.ts"], {
    cwd: root,
    env: {
      ...process.env,
      TESTY_DATA_DIR: process.env.TESTY_E2E_DATA,
      TESTY_LLM: "replay",
      TESTY_LLM_FIXTURES: join(root, "tests/fixtures/llm"),
      npm_config_update_notifier: "false",
      TESTY_NO_NETWORK_LOG: join(process.env.TESTY_E2E_DATA!, "no-network.log"),
      NODE_OPTIONS: `--require ${join(root, "tests/setup/no-network.cjs")}`,
    },
    stdio: ["ignore", "inherit", "inherit"],
  });
  return () => {
    worker.kill("SIGTERM");
  };
}
