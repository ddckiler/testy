import { setTimeout as sleep } from "node:timers/promises";

import { llmFromEnv } from "@/lib/llm/client";
import { getDb } from "@/server/db";
import { handleGrade, requeueStuckGrading } from "@/server/grading";
import { claimNext, finish, requeueStale, type JobRow } from "@/server/jobs";
import { closeExpiredSessions } from "@/server/sessions";
import { applyMigrations } from "@/server/migrate";
import { dbFile } from "@/server/paths";
import { aiBackend, lastSystemCheck, runSystemCheck } from "@/server/system-check";

import { handleGenerate } from "./handlers/generate";
import { handleParse } from "./handlers/parse";

/** Worker: по одній задачі за раз (одна модель на ноутбуці), черга — таблиця Job. */
async function main() {
  applyMigrations(dbFile(), process.env.TESTY_MIGRATIONS ?? "prisma/migrations");
  const db = await getDb();
  const llm = llmFromEnv();
  // Worker один: усе, що «running» на старті, — перерване попереднім запуском.
  const back = await requeueStale(db, 0);
  if (back) console.log(`worker: повернув у чергу ${back} задач після перезапуску`);
  let stopping = false;
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (stopping = true));

  const run = async (job: JobRow) => {
    const payload = JSON.parse(job.payload);
    if (job.kind === "parse") return handleParse(db, payload);
    if (job.kind === "generate") return handleGenerate(db, llm, payload);
    if (job.kind === "grade") return handleGrade(db, llm, payload);
    throw new Error(`Невідома задача ${job.kind}`);
  };

  // Оцінка системи: коли черга порожня, а заміру ще немає (чи ШІ тепер працює на іншому), — пробний запит.
  let nextCheck = (process.env.TESTY_LLM ?? "live") === "live" ? 0 : Infinity;
  const checkWhenIdle = async () => {
    const last = lastSystemCheck();
    if (last && last.backend === aiBackend()) return void (nextCheck = Infinity);
    const up = await fetch(`${process.env.TESTY_LLM_URL ?? "http://127.0.0.1:47801"}/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false);
    if (!up) return void (nextCheck = Date.now() + 15_000);
    nextCheck = Date.now() + 60_000;
    try {
      const c = await runSystemCheck();
      console.log(`worker: оцінка системи — ШІ ${c.tokensPerSec} токенів/с (${c.backend})`);
      nextCheck = Infinity;
    } catch (err) {
      console.error("worker: оцінка системи не вдалася, спробую за хвилину —", err instanceof Error ? err.message : err);
    }
  };

  let lastSweep = 0;
  while (!stopping) {
    try {
      if (Date.now() - lastSweep > 15_000) {
        lastSweep = Date.now();
        await closeExpiredSessions(db).catch((err) => console.error("worker: закриття прострочених тестів", err));
        await requeueStuckGrading(db).catch((err) => console.error("worker: зависла перевірка", err));
      }
      const job = await claimNext(db);
      if (!job) {
        if (Date.now() >= nextCheck) await checkWhenIdle();
        await sleep(500);
        continue;
      }
      try {
        await run(job);
        await finish(db, job.id);
      } catch (err) {
        console.error(`worker: задача ${job.kind} ${job.id} впала`, err);
        await finish(db, job.id, err instanceof Error ? err.message : String(err));
      }
    } catch (err) {
      // База зайнята чи недоступна — не падати, спробувати знову.
      console.error("worker: помилка циклу", err);
      await sleep(2000);
    }
  }
  await db.$disconnect();
}

void main();
