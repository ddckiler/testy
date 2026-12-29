import type { Db } from "./db";

export type JobKind = "parse" | "generate" | "grade";
export type JobRow = { id: string; kind: JobKind; payload: string; attempts: number };

/** Перевірка відповідей учнів чекає менше, ніж складання банку: учні вже здали тест. */
export const PRIORITY: Record<JobKind, number> = { grade: 10, parse: 5, generate: 0 };

export async function enqueue(db: Db, kind: JobKind, payload: object, priority = PRIORITY[kind]): Promise<string> {
  const job = await db.job.create({ data: { kind, payload: JSON.stringify(payload), priority } });
  return job.id;
}

/** Забирає наступну задачу: спершу важливіші, серед рівних — старіші. Одну задачу не забере двічі. */
export async function claimNext(db: Db, now = new Date()): Promise<JobRow | null> {
  for (let tries = 0; tries < 5; tries++) {
    const next = await db.job.findFirst({ where: { status: "queued" }, orderBy: [{ priority: "desc" }, { createdAt: "asc" }, { id: "asc" }] });
    if (!next) return null;
    const { count } = await db.job.updateMany({ where: { id: next.id, status: "queued" }, data: { status: "running", startedAt: now, attempts: { increment: 1 } } });
    if (count === 1) return { id: next.id, kind: next.kind as JobKind, payload: next.payload, attempts: next.attempts + 1 };
  }
  return null;
}

export async function finish(db: Db, id: string, error?: string): Promise<void> {
  await db.job.update({ where: { id }, data: { status: error ? "failed" : "done", error: error ?? null, finishedAt: new Date() } });
}

/** Після падіння чи вимкнення світла «running» лишаються висіти — повертаємо їх у чергу. */
export async function requeueStale(db: Db, olderThanMs = 10 * 60_000, now = new Date()): Promise<number> {
  const { count } = await db.job.updateMany({ where: { status: "running", startedAt: { lt: new Date(now.getTime() - olderThanMs) } }, data: { status: "queued" } });
  return count;
}
