import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { cpus, platform, totalmem } from "node:os";
import { join } from "node:path";

import type { SystemCheck } from "@/lib/system/estimate";

import { dataDir } from "./paths";

/**
 * Замір для оцінки системи: один короткий запит до ШІ, швидкість — з відповіді llama-server.
 * Результат — файлом у теці даних: його читають «Налаштування», форма тесту й журнали для підтримки.
 */
const file = () => join(dataDir(), "system-check.json");

/** Звичайний абзац з уроку: ШІ дописує його, а ми міряємо швидкість. */
const PROMPT =
  "Фотосинтез — процес, під час якого зелені рослини на світлі утворюють органічні речовини з вуглекислого газу й води та виділяють кисень. " +
  "Відбувається він у хлоропластах, де є зелений пігмент хлорофіл. Світлова фаза йде на мембранах тилакоїдів, темнова — у стромі хлоропласта. " +
  "Склади п'ять коротких запитань до цього тексту для учнів сьомого класу:\n1.";

/** На чому працює ШІ: так записала оболонка програми; у розробці на Маку — Metal. */
export function aiBackend(): string {
  try {
    const prefs = JSON.parse(readFileSync(join(dataDir(), "desktop.json"), "utf8")) as { backend?: string };
    if (prefs.backend) return prefs.backend;
  } catch {
    /* оболонка ще не запускала ШІ */
  }
  return platform() === "darwin" ? "metal" : "невідомо";
}

export function lastSystemCheck(): SystemCheck | null {
  try {
    return existsSync(file()) ? (JSON.parse(readFileSync(file(), "utf8")) as SystemCheck) : null;
  } catch {
    return null;
  }
}

export async function runSystemCheck(fetchImpl: typeof fetch = fetch, now = new Date()): Promise<SystemCheck> {
  const key = process.env.TESTY_LLM_KEY;
  const res = await fetchImpl(`${process.env.TESTY_LLM_URL ?? "http://127.0.0.1:47801"}/completion`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({ prompt: PROMPT, n_predict: 96, temperature: 0, seed: 42, cache_prompt: false }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`ШІ не відповів на пробний запит (${res.status})`);
  const timings = ((await res.json()) as { timings?: { predicted_per_second?: number; prompt_per_second?: number } }).timings;
  if (!timings?.predicted_per_second) throw new Error("ШІ не повернув швидкість");
  const check: SystemCheck = {
    at: now.toISOString(),
    tokensPerSec: Math.round(timings.predicted_per_second * 10) / 10,
    promptPerSec: Math.round(timings.prompt_per_second ?? 0),
    cpu: cpus()[0]?.model.trim() ?? "?",
    cores: cpus().length,
    ramGb: Math.round(totalmem() / 2 ** 30),
    backend: aiBackend(),
  };
  writeFileSync(file() + ".tmp", JSON.stringify(check, null, 1));
  renameSync(file() + ".tmp", file());
  return check;
}
