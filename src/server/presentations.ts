import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { Db } from "./db";
import { filesDir } from "./paths";
import { LESSON_GOING } from "./removal";

/**
 * Прибрати презентацію. В архів — тести й оцінки лишаються. Видалити можна
 * будь-яку: разом з нею зникають тести з неї й уроки з оцінками (учитель бачить скільки й
 * підтверджує). Не можна лише поки йде урок чи ШІ ще працює з нею.
 */
export async function deletionBlock(db: Db, presentationId: string): Promise<string | null> {
  const p = await db.presentation.findUnique({ where: { id: presentationId }, select: { status: true } });
  if (!p) return "Презентацію не знайдено.";
  if (await db.session.count({ where: { test: { presentationId }, status: "open" } })) return LESSON_GOING;
  if (p.status === "queued" || p.status === "parsing" || (await db.test.count({ where: { presentationId, status: "generating" } }))) return "ШІ ще працює з цією презентацією — зачекайте, поки закінчить.";
  return null;
}

export async function setArchived(db: Db, presentationId: string, archived: boolean, now = new Date()) {
  return db.presentation.update({ where: { id: presentationId }, data: { archivedAt: archived ? now : null } });
}

/** Видаляє презентацію з її слайдами й тестами; файл — якщо його не ділить інша презентація. */
export async function deletePresentation(db: Db, presentationId: string, dir = filesDir()): Promise<void> {
  const block = await deletionBlock(db, presentationId);
  if (block) throw new Error(block);
  const p = await db.presentation.delete({ where: { id: presentationId } });
  if (/^[0-9a-f]{64}$/.test(p.fileHash) && !(await db.presentation.count({ where: { fileHash: p.fileHash } }))) {
    const file = join(dir, p.fileHash);
    if (existsSync(file)) rmSync(file);
  }
}
