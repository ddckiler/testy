import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

import { applyPendingRestore, looksLikeOurDb, newSchoolYear, pendingRestoreFile, snapshot, stageRestore } from "@/server/backup";
import { openDb } from "@/server/db";
import { applyMigrations } from "@/server/migrate";

import { MIGRATIONS } from "../helpers/db";
import { seedLesson } from "../helpers/lesson";

describe("backup", () => {
  test("snapshot is our database, a random file is not", async () => {
    process.env.TESTY_DATA_DIR = mkdtempSync(join(tmpdir(), "testy-data-"));
    const l = await seedLesson();
    const file = await snapshot(l.db, "test");
    expect(looksLikeOurDb(file)).toBe(true);
    const junk = join(process.env.TESTY_DATA_DIR, "junk.db");
    writeFileSync(junk, "SQLite format 3\0 але насправді ні");
    expect(looksLikeOurDb(junk)).toBe(false);
  });

  test("pending restore replaces the database on next start and keeps the old one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "testy-data-"));
    process.env.TESTY_DATA_DIR = dir;
    const current = join(dir, "testy.db");
    applyMigrations(current, MIGRATIONS);
    const l = await seedLesson();
    const copy = await snapshot(l.db, "other-computer");
    stageRestore(new Uint8Array(readFileSync(copy)));
    expect(existsSync(pendingRestoreFile())).toBe(true);
    expect(applyPendingRestore()).toBe(true);
    expect(existsSync(pendingRestoreFile())).toBe(false);
    const db = await openDb(current);
    expect(await db.pupil.count()).toBe(4);
    expect(readdirSync(join(dir, "backups")).some((f) => f.includes("before-restore"))).toBe(true);
    await db.$disconnect();
  });

  test("new school year erases pupils and grades but keeps tests", async () => {
    process.env.TESTY_DATA_DIR = mkdtempSync(join(tmpdir(), "testy-data-"));
    const l = await seedLesson();
    const backup = await newSchoolYear(l.db);
    expect(looksLikeOurDb(backup)).toBe(true);
    expect(await l.db.pupil.count()).toBe(0);
    expect(await l.db.attempt.count()).toBe(0);
    expect(await l.db.class.count()).toBe(0);
    expect(await l.db.question.count()).toBeGreaterThan(0);
    const fresh = join(process.env.TESTY_DATA_DIR, "restored.db");
    copyFileSync(backup, fresh);
    expect(await (await openDb(fresh)).pupil.count()).toBe(4);
  });
});

test("a restore staged more than a day ago is not applied", async () => {
  const { utimesSync } = await import("node:fs");
  const dir = mkdtempSync(join(tmpdir(), "testy-data-"));
  process.env.TESTY_DATA_DIR = dir;
  const l = await seedLesson();
  stageRestore(new Uint8Array(readFileSync(await snapshot(l.db, "old"))));
  const old = (Date.now() - 2 * 24 * 60 * 60 * 1000) / 1000;
  utimesSync(pendingRestoreFile(), old, old);
  expect(applyPendingRestore()).toBe(false);
  expect(existsSync(pendingRestoreFile() + ".expired")).toBe(true);
});
