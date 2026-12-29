import { join } from "node:path";

import { ensureAutomaticBackup } from "@/server/automatic-backup";
import { getDb } from "@/server/db";
import { applyPendingRestore } from "@/server/backup";
import { applyMigrations } from "@/server/migrate";
import { dbFile } from "@/server/paths";

// Відновлення з копії (якщо вчитель його попросив) і міграції — до першого запиту.
if (applyPendingRestore()) console.log("teacher: базу відновлено з копії");
applyMigrations(dbFile(), process.env.TESTY_MIGRATIONS ?? join(process.cwd(), "prisma", "migrations"));

// У сервері вчителя працює один таймер; під час збирання копії не створюємо.
if (process.env.NEXT_PHASE !== "phase-production-build") {
  const backup = async () => {
    try { await ensureAutomaticBackup(await getDb()); }
    catch (err) { console.error("teacher: автоматична копія не вдалася", err); }
  };
  void backup();
  setInterval(() => void backup(), 60 * 60 * 1000).unref();
}
