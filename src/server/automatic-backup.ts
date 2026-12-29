import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { cp, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { looksLikeOurDb, stageRestore } from "./backup";
import type { Db } from "./db";
import { readStoredFile } from "./files";
import { backupsDir, filesDir } from "./paths";

const DAY = 24 * 60 * 60 * 1000;
const KEEP = 7;
const NAME = /^auto-\d{13}-[0-9a-f-]{36}$/;
const rootDir = () => join(backupsDir(), "automatic");
export type AutomaticCopy = { id: string; at: number };

export async function automaticCopies(root = rootDir()): Promise<AutomaticCopy[]> {
  try {
    const entries = await readdir(root, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && NAME.test(e.name)).map((e) => ({ id: e.name, at: Number(e.name.slice(5, 18)) })).sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

function hashesIn(file: string): string[] {
  const copy = new Database(file, { readonly: true, fileMustExist: true });
  try {
    return (copy.prepare("SELECT DISTINCT fileHash FROM Presentation WHERE fileHash != ''").all() as { fileHash: string }[]).map((p) => p.fileHash).filter((h) => /^[0-9a-f]{64}$/.test(h));
  } finally { copy.close(); }
}

/** Цілісний SQLite snapshot + оригінали, на які посилається саме ця копія бази.
 * Незавершена копія прихована; старі прибираємо тільки після успішного запису нової. */
export async function ensureAutomaticBackup(db: Db, options: { now?: number; force?: boolean; root?: string; files?: string } = {}): Promise<string | null> {
  const root = options.root ?? rootDir();
  const now = options.now ?? Date.now();
  await mkdir(root, { recursive: true });
  const lock = join(root, ".lock");
  try { await mkdir(lock); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    // Після аварійного завершення блокування не має залишатися назавжди.
    if (now - (await stat(lock)).mtimeMs > 60 * 60 * 1000) await rm(lock, { recursive: true, force: true });
    return null;
  }
  let temp: string | undefined;
  try {
    const copies = await automaticCopies(root);
    if (!options.force && copies[0] && now - copies[0].at < DAY) return null;
    if (!(await db.teacher.count())) return null;
    const id = `auto-${now}-${randomUUID()}`;
    temp = join(root, `.pending-${id}`);
    await mkdir(join(temp, "files"), { recursive: true });
    const file = join(temp, "testy.db");
    await db.$executeRawUnsafe(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    if (!looksLikeOurDb(file)) throw new Error("Не вдалося перевірити копію бази.");
    for (const hash of hashesIn(file)) await cp(join(options.files ?? filesDir(), hash), join(temp, "files", hash));
    await rename(temp, join(root, id));
    temp = undefined;
    for (const old of (await automaticCopies(root)).slice(KEEP)) await rm(join(root, old.id), { recursive: true, force: true });
    return id;
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true });
    await rm(lock, { recursive: true, force: true });
  }
}

/** Спочатку перевіряємо всі оригінали, потім готуємо відновлення на наступний запуск. */
export async function stageAutomaticRestore(id: string, root = rootDir(), files = filesDir()): Promise<void> {
  if (!NAME.test(id) || !(await automaticCopies(root)).some((c) => c.id === id)) throw new Error("Цю копію не знайдено.");
  const dir = join(root, id), file = join(dir, "testy.db");
  if (!looksLikeOurDb(file)) throw new Error("Копія пошкоджена. Виберіть іншу.");
  const hashes = hashesIn(file);
  const { createHash } = await import("node:crypto");
  for (const hash of hashes) {
    if (createHash("sha256").update(readStoredFile(hash, join(dir, "files"))).digest("hex") !== hash) throw new Error("Оригінал презентації в копії пошкоджений.");
  }
  await mkdir(files, { recursive: true });
  for (const hash of hashes) await cp(join(dir, "files", hash), join(files, hash));
  stageRestore(new Uint8Array(readFileSync(file)));
}
