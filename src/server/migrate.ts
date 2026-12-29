import Database from "better-sqlite3";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Застосовує SQL-міграції `prisma/migrations/<назва>/migration.sql`, яких ще
 * немає в `_testy_migrations`. CLI Prisma на ноутбуці вчителя немає, тож
 * міграції ганяємо самі: кожну — в окремій транзакції; зламана відкочується
 * і зупиняє решту.
 *
 * Якщо в базі вже були міграції, перед новими робимо копію `VACUUM INTO` —
 * вона цілісна навіть у режимі WAL (простий copy файлу міг би загубити WAL).
 */
export function applyMigrations(file: string, migrationsDir: string, backupDir = join(dirname(file), "backups")): string[] {
  // Три процеси (вчитель, учень, worker) стартують разом і всі женуть міграції:
  // хто не встиг узяти блокування, чекає і пробує знову, доки інший не закінчить.
  for (let attempt = 0; ; attempt++) {
    try {
      return applyOnce(file, migrationsDir, backupDir);
    } catch (err) {
      const busy = err instanceof Error && "code" in err && String((err as { code: string }).code).startsWith("SQLITE_BUSY");
      if (!busy || attempt >= 100) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100 + Math.floor(Math.random() * 100));
    }
  }
}

function applyOnce(file: string, migrationsDir: string, backupDir: string): string[] {
  mkdirSync(dirname(file), { recursive: true });
  const db = new Database(file, { timeout: 10_000 });
  try {
    db.pragma("journal_mode = WAL");
    db.exec("CREATE TABLE IF NOT EXISTS _testy_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
    const done = new Set((db.prepare("SELECT name FROM _testy_migrations").all() as { name: string }[]).map((r) => r.name));
    const pending = readdirSync(migrationsDir)
      .filter((name) => statSync(join(migrationsDir, name)).isDirectory() && existsSync(join(migrationsDir, name, "migration.sql")))
      .sort()
      .filter((name) => !done.has(name));
    if (pending.length && done.size) {
      mkdirSync(backupDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      db.exec(`VACUUM INTO '${join(backupDir, `before-${pending[0]}-${stamp}.db`).replace(/'/g, "''")}'`);
    }
    const record = db.prepare("INSERT INTO _testy_migrations (name, applied_at) VALUES (?, ?)");
    const applied: string[] = [];
    // Prisma перебудовує таблиці SQLite через DROP + RENAME і пише PRAGMA foreign_keys=OFF —
    // але в транзакції цей PRAGMA не діє, а better-sqlite3 вмикає ключі за замовчуванням:
    // DROP TABLE "Question" каскадно стер би відповіді. Тож ключі вимикаємо ДО транзакції,
    // а цілісність перевіряємо foreign_key_check перед комітом.
    db.pragma("foreign_keys = OFF");
    for (const name of pending) {
      const sql = readFileSync(join(migrationsDir, name, "migration.sql"), "utf8");
      // IMMEDIATE — одразу блокування на запис; усередині ще раз перевіряємо, чи міграцію не застосував сусід.
      db.transaction(() => {
        if (db.prepare("SELECT 1 FROM _testy_migrations WHERE name = ?").get(name)) return;
        db.exec(sql);
        const broken = db.pragma("foreign_key_check") as unknown[];
        if (broken.length) throw new Error(`Міграція ${name} порушила зв'язки між таблицями (${broken.length}) — скасовано`);
        record.run(name, new Date().toISOString());
        applied.push(name);
      }).immediate();
    }
    db.pragma("foreign_keys = ON");
    return applied;
  } finally {
    db.close();
  }
}
