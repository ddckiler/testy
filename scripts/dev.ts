/**
 * `npm run dev`: усі процеси програми разом — llama-server, вчитель (Next),
 * учень (Hono), worker. Дані розробки — у ./data, модель — TESTY_MODEL
 * (за замовчуванням Gemma 4 E4B з ~/.cache/testy/models).
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const model = process.env.TESTY_MODEL ?? join(homedir(), ".cache/testy/models/gemma-4-E4B_q4_0-it.gguf");
const env = {
  ...process.env,
  TESTY_DATA_DIR: process.env.TESTY_DATA_DIR ?? join(root, "data"),
  TESTY_LLM: process.env.TESTY_LLM ?? "live",
  TESTY_LLM_URL: process.env.TESTY_LLM_URL ?? "http://127.0.0.1:47801",
  NEXT_TELEMETRY_DISABLED: "1",
};

const children: ChildProcess[] = [];
function run(name: string, cmd: string, args: string[]) {
  const child = spawn(cmd, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  const tag = `[${name}]`.padEnd(9);
  for (const stream of [child.stdout, child.stderr]) stream?.on("data", (d: Buffer) => d.toString().split("\n").filter(Boolean).forEach((l) => console.log(tag, l)));
  child.on("exit", (code) => console.log(tag, `вийшов з кодом ${code}`));
  children.push(child);
}

/** Модель уже запущена окремо (наприклад, для запису зразків) — беремо її, а не запускаємо другу на тому самому порту. */
async function modelRunning(): Promise<boolean> {
  try {
    return (await fetch(`${env.TESTY_LLM_URL}/health`, { signal: AbortSignal.timeout(1000) })).ok;
  } catch {
    return false;
  }
}

spawnSync("node", ["scripts/build-pupil.mjs"], { cwd: root, stdio: "inherit" });
if (env.TESTY_LLM !== "replay") {
  if (!existsSync(model)) console.warn(`Моделі немає: ${model}. ШІ не працюватиме, решта — так.`);
  else if (await modelRunning()) console.log(`[llm]     модель уже працює на ${env.TESTY_LLM_URL} — використовую її`);
  else run("llm", "llama-server", ["-m", model, "--host", "127.0.0.1", "--port", "47801", "-c", "16384", "-np", "2", "-ngl", "99", "-fa", "on", "--no-webui", "--reasoning", "off", "-s", "42"]);
}
run("teacher", "npx", ["next", "dev", "-H", "127.0.0.1", "-p", process.env.TESTY_TEACHER_PORT ?? "47800"]);
run("pupil", "npx", ["tsx", "watch", "src/pupil/server.ts"]);
run("worker", "npx", ["tsx", "watch", "src/worker/main.ts"]);

const stop = () => {
  for (const c of children) c.kill("SIGTERM");
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
