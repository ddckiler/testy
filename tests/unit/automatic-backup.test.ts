import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";

import { automaticCopies, ensureAutomaticBackup, stageAutomaticRestore } from "@/server/automatic-backup";
import { applyPendingRestore, looksLikeOurDb, pendingRestoreFile } from "@/server/backup";
import { openDb } from "@/server/db";
import { storeFile } from "@/server/files";

import { seedLesson } from "../helpers/lesson";

afterEach(() => vi.unstubAllEnvs());
const DAY = 86400000;
const start = 1793780000000;
function dirs() {
  const dir = mkdtempSync(join(tmpdir(), "testy-auto-"));
  return { dir, root: join(dir, "automatic"), files: join(dir, "files") };
}

test("daily full copies recover deleted questions, results and the original presentation on restart", async () => {
  const l = await seedLesson();
  const d = dirs();
  vi.stubEnv("TESTY_DATA_DIR", d.dir);
  try {
    const source = new TextEncoder().encode("Оригінал презентації");
    const hash = storeFile(source, d.files);
    await l.db.presentation.update({ where: { id: l.test.presentationId }, data: { fileHash: hash } });
    const id = await ensureAutomaticBackup(l.db, { ...d, now: start });
    expect(id).toBeTruthy();
    expect(looksLikeOurDb(join(d.root, id!, "testy.db"))).toBe(true);
    expect(readFileSync(join(d.root, id!, "files", hash))).toEqual(Buffer.from(source));
    expect(await ensureAutomaticBackup(l.db, { ...d, now: start + DAY - 1 })).toBeNull();
    await l.db.presentation.deleteMany();
    rmSync(join(d.files, hash));
    await stageAutomaticRestore(id!, d.root, d.files);
    expect(await l.db.question.count()).toBe(0); // Відновлення відкладене до перезапуску.
    expect(existsSync(pendingRestoreFile())).toBe(true);
    expect(applyPendingRestore()).toBe(true);
    const restored = await openDb(join(d.dir, "testy.db"));
    try {
      expect(await restored.question.count()).toBe(17);
      expect(await restored.pupil.count()).toBe(4);
      expect(await restored.session.count()).toBe(1);
      expect(readFileSync(join(d.files, hash))).toEqual(Buffer.from(source));
    } finally { await restored.$disconnect(); }
  } finally { await l.db.$disconnect(); }
});

test("keeps seven successful automatic copies, leaves manual copies, and preserves older copies on failure", async () => {
  const l = await seedLesson();
  const d = dirs();
  try {
    await l.db.presentation.updateMany({ data: { fileHash: "" } });
    for (let i = 0; i < 8; i++) await ensureAutomaticBackup(l.db, { ...d, now: start + i * DAY });
    const copies = await automaticCopies(d.root);
    expect(copies).toHaveLength(7);
    expect(copies.at(-1)?.at).toBe(start + DAY);
    const manual = join(d.root, "manual.db");
    writeFileSync(manual, "Не автоматична копія");
    await l.db.presentation.updateMany({ data: { fileHash: "a".repeat(64) } });
    await expect(ensureAutomaticBackup(l.db, { ...d, now: start + 8 * DAY })).rejects.toThrow();
    expect(await automaticCopies(d.root)).toEqual(copies);
    expect(existsSync(manual)).toBe(true);
    expect(readdirSync(d.root).some((name) => name.startsWith(".pending") || name === ".lock")).toBe(false);
  } finally { await l.db.$disconnect(); }
});

test("concurrent triggers make one copy; corrupt sources and traversal cannot stage a restore", async () => {
  const l = await seedLesson();
  const d = dirs();
  vi.stubEnv("TESTY_DATA_DIR", d.dir);
  try {
    const hash = storeFile(new TextEncoder().encode("source"), d.files);
    await l.db.presentation.updateMany({ data: { fileHash: hash } });
    await Promise.all([ensureAutomaticBackup(l.db, { ...d, now: start }), ensureAutomaticBackup(l.db, { ...d, now: start })]);
    const copies = await automaticCopies(d.root);
    expect(copies).toHaveLength(1);
    writeFileSync(join(d.root, copies[0].id, "files", hash), "broken");
    await expect(stageAutomaticRestore(copies[0].id, d.root, d.files)).rejects.toThrow(/пошкоджений/);
    await expect(stageAutomaticRestore("../testy.db", d.root, d.files)).rejects.toThrow(/не знайдено/);
    expect(existsSync(pendingRestoreFile())).toBe(false);
  } finally { await l.db.$disconnect(); }
});
