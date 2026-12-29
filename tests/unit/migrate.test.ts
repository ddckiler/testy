import Database from "better-sqlite3";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import { applyMigrations } from "@/server/migrate";

import { freshDb, MIGRATIONS } from "../helpers/db";

const tmp = () => mkdtempSync(join(tmpdir(), "testy-mig-"));

describe("applyMigrations", () => {
  test("applies init on empty file", () => {
    const file = join(tmp(), "a.db");
    const applied = applyMigrations(file, MIGRATIONS);
    expect(applied.length).toBeGreaterThan(0);
    const db = new Database(file);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
    expect(tables).toEqual(expect.arrayContaining(["Teacher", "Pupil", "Question", "Attempt", "Job", "_testy_migrations"]));
    expect(db.pragma("journal_mode", { simple: true })).toBe("wal");
    db.close();
  });

  test("second run applies nothing", () => {
    const file = join(tmp(), "b.db");
    applyMigrations(file, MIGRATIONS);
    expect(applyMigrations(file, MIGRATIONS)).toEqual([]);
  });

  test("failed migration rolls back, throws and keeps a backup", () => {
    const dir = tmp();
    const migrations = join(dir, "migrations");
    cpSync(MIGRATIONS, migrations, { recursive: true });
    const file = join(dir, "c.db");
    applyMigrations(file, migrations);
    mkdirSync(join(migrations, "29990101000000_broken"));
    writeFileSync(join(migrations, "29990101000000_broken", "migration.sql"), 'CREATE TABLE "Ok" (id TEXT);\nTHIS IS NOT SQL;');
    expect(() => applyMigrations(file, migrations, join(dir, "backups"))).toThrow();
    const db = new Database(file);
    const names = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
    expect(names).not.toContain("Ok");
    expect((db.prepare("SELECT count(*) AS n FROM _testy_migrations WHERE name LIKE '%broken'").get() as { n: number }).n).toBe(0);
    db.close();
    expect(readdirSync(join(dir, "backups")).length).toBe(1);
  });

  test("prisma client works with pragmas set", async () => {
    const { db } = await freshDb();
    const teacher = await db.teacher.create({ data: { name: "Вчитель", passwordHash: "x" } });
    expect(teacher.sessionEpoch).toBe(0);
    const [{ synchronous }] = await db.$queryRawUnsafe<{ synchronous: bigint }[]>("PRAGMA synchronous");
    expect(Number(synchronous)).toBe(2);
    await expect(db.pupil.create({ data: { classId: "немає", fullName: "А", pinHash: "x", position: 1 } })).rejects.toThrow();
    await db.$disconnect();
  });
});

test("three processes migrating the same fresh file at once all succeed", async () => {
  const { spawn } = await import("node:child_process");
  const dir = tmp();
  const file = join(dir, "race.db");
  const script = `import { applyMigrations } from ${JSON.stringify(join(import.meta.dirname, "../../src/server/migrate.ts"))}; console.log(JSON.stringify(applyMigrations(${JSON.stringify(file)}, ${JSON.stringify(MIGRATIONS)})));`;
  const run = () =>
    new Promise<{ code: number | null; out: string }>((resolve) => {
      const c = spawn("npx", ["tsx", "-e", script], { cwd: join(import.meta.dirname, "../..") });
      let out = "";
      c.stdout.on("data", (d) => (out += d));
      c.stderr.on("data", (d) => (out += d));
      c.on("exit", (code) => resolve({ code, out }));
    });
  const results = await Promise.all([run(), run(), run()]);
  for (const r of results) expect(r.code, r.out).toBe(0);
  const applied = results.map((r) => JSON.parse(r.out.trim().split("\n").at(-1)!) as string[]);
  expect(applied.flat()).toHaveLength(readdirSync(MIGRATIONS).filter((n) => !n.endsWith(".toml")).length);
}, 60_000);

test("a table-rebuild migration keeps child rows (foreign keys off during migration)", async () => {
  const dir = tmp();
  const migrations = join(dir, "migrations");
  cpSync(MIGRATIONS, migrations, { recursive: true });
  const file = join(dir, "fk.db");
  applyMigrations(file, migrations);
  const db = new Database(file);
  db.exec(`INSERT INTO "Teacher" (id, name, passwordHash) VALUES ('t','В','x');
    INSERT INTO "Presentation" (id, teacherId, title, fileName, fileHash, format) VALUES ('p','t','П','f','h','pptx');
    INSERT INTO "Test" (id, teacherId, presentationId, title, difficulty, choicePerPupil) VALUES ('ts','t','p','Т','easy',5);
    INSERT INTO "Question" (id, testId, type, level, text) VALUES ('q','ts','choice',1,'Питання?');
    INSERT INTO "GradeExample" (id, questionId, answerText, points, verdicts) VALUES ('g','q','відповідь',1,'[]');`);
  const create = (db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='Question'`).get() as { sql: string }).sql.replace('CREATE TABLE "Question"', 'CREATE TABLE "new_Question"');
  db.close();
  // Так Prisma перебудовує таблицю SQLite: нова таблиця з тією самою схемою, копія, DROP старої, RENAME.
  mkdirSync(join(migrations, "29990101000000_rebuild_question"));
  writeFileSync(join(migrations, "29990101000000_rebuild_question", "migration.sql"), `PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
${create};
INSERT INTO "new_Question" SELECT * FROM "Question";
DROP TABLE "Question";
ALTER TABLE "new_Question" RENAME TO "Question";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;`);
  expect(applyMigrations(file, migrations)).toEqual(["29990101000000_rebuild_question"]);
  const after = new Database(file);
  expect((after.prepare(`SELECT count(*) AS n FROM "GradeExample"`).get() as { n: number }).n).toBe(1);
  after.close();
});
