import Database from "better-sqlite3";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Db } from "./db";
import { backupsDir, dataDir, dbFile } from "./paths";

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

/** Цілісна копія бази (VACUUM INTO): працює й під час уроку, WAL не губиться. */
export async function snapshot(db: Db, reason: string): Promise<string> {
  mkdirSync(backupsDir(), { recursive: true });
  const file = join(backupsDir(), `${stamp()}-${reason}.db`);
  await db.$executeRawUnsafe(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  return file;
}

/** Чи це наша база: SQLite з таблицями програми і журналом міграцій. */
export function looksLikeOurDb(file: string): boolean {
  try {
    const head = readFileSync(file).subarray(0, 16).toString("latin1");
    if (!head.startsWith("SQLite format 3")) return false;
    const db = new Database(file, { readonly: true, fileMustExist: true });
    try {
      const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name));
      return ["Teacher", "Test", "Question", "_testy_migrations"].every((t) => tables.has(t));
    } finally {
      db.close();
    }
  } catch {
    return false;
  }
}

export const pendingRestoreFile = () => join(dataDir(), "restore-pending.db");

/** Копію для відновлення кладемо поруч; підміна — під час наступного запуску, до будь-якого з'єднання. */
export function stageRestore(data: Uint8Array): void {
  writeFileSync(pendingRestoreFile(), data);
}

/**
 * Викликається на старті вчительського сервера, ДО міграцій: стара база йде в
 * копії, відновлена стає поточною. WAL старої бази прибираємо разом з нею.
 */
export function applyPendingRestore(): boolean {
  const pending = pendingRestoreFile();
  if (!existsSync(pending)) return false;
  // Відновлення, якого вчитель просив більш як добу тому, не застосовуємо (могло б зіпсувати свіжий урок).
  if (Date.now() - statSync(pending).mtimeMs > 24 * 60 * 60 * 1000) {
    renameSync(pending, pending + ".expired");
    return false;
  }
  if (!looksLikeOurDb(pending)) {
    renameSync(pending, pending + ".rejected");
    return false;
  }
  mkdirSync(backupsDir(), { recursive: true });
  const current = dbFile();
  for (const suffix of ["", "-wal", "-shm"]) if (existsSync(current + suffix)) renameSync(current + suffix, join(backupsDir(), `${stamp()}-before-restore.db${suffix}`));
  renameSync(pending, current);
  return true;
}

/**
 * Новий навчальний рік: спершу копія, потім стираємо учнів, класи, уроки й
 * оцінки (закон «Про захист персональних даних» — не тримати зайвого).
 * Тести, питання й презентації лишаються.
 */
export async function newSchoolYear(db: Db): Promise<string> {
  const file = await snapshot(db, "before-new-year");
  await db.$transaction([db.answer.deleteMany(), db.attempt.deleteMany(), db.session.deleteMany(), db.pupil.deleteMany(), db.class.deleteMany(), db.authAttempt.deleteMany()]);
  return file;
}
