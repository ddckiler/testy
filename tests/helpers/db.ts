import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { openDb, type Db } from "@/server/db";
import { applyMigrations } from "@/server/migrate";

export const MIGRATIONS = join(import.meta.dirname, "../../prisma/migrations");

/** Свіжа база в тимчасовій теці з усіма міграціями. */
export async function freshDb(): Promise<{ db: Db; file: string; dir: string }> {
  const dir = mkdtempSync(join(tmpdir(), "testy-"));
  const file = join(dir, "testy.db");
  applyMigrations(file, MIGRATIONS);
  return { db: await openDb(file), file, dir };
}
