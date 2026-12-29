import { expect, test } from "@playwright/test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { signTeacherToken, TEACHER_COOKIE } from "@/lib/auth/tokens";
import { openDb } from "@/server/db";
import { storeFile } from "@/server/files";
import { getSigningKey } from "@/server/keys";

const bank = (title: string) => ({
  format: "testy-bank", version: 1,
  test: { title, difficulty: "medium", choicePerPupil: 3, writtenPerPupil: 0, timeLimitMin: null },
  presentation: { title: "Джерело" },
  questions: [
    { type: "choice", level: 1, text: "Який порядок дій?", answer: "Перевірити безпеку", distractors: ["Залишити місце", "Чекати", "Поспішати"], explanation: "", slides: [], quote: "" },
    { type: "choice", level: 2, text: "ЯКИЙ ПОРЯДОК ДІЙ!!!", answer: "Оцінити обстановку", distractors: ["Не дивитися", "Кричати", "Бігти"], explanation: "", slides: [], quote: "" },
    { type: "written", level: 2, text: "Поясніть правило", reference: "Зразок", criteria: [{ text: "Правило", points: 2 }], slides: [], quote: "" },
  ],
});

test("preview imports without writes, reset preview on a new file, and restore a full automatic copy", async ({ page, context }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  const dir = process.env.TESTY_E2E_DATA!;
  const db = await openDb(join(dir, "testy.db"));
  const teacher = await db.teacher.create({ data: { name: "Імпорт і копії", passwordHash: "unused" } });
  try {
    await context.addCookies([{ name: TEACHER_COOKIE, value: await signTeacherToken({ teacherId: teacher.id, epoch: teacher.sessionEpoch }, await getSigningKey(db)), url: "http://127.0.0.1:47900" }]);
    await context.addInitScript(() => localStorage.setItem("testy:tour-done", "1"));
    const source = new TextEncoder().encode("Оригінал для автоматичного відновлення");
    const hash = storeFile(source, join(dir, "files"));
    const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "Наявна презентація", fileName: "file.txt", fileHash: hash, format: "txt", status: "ready" } });
    const t = await db.test.create({ data: { teacherId: teacher.id, presentationId: p.id, title: "Наявний тест", difficulty: "medium", choicePerPupil: 3, status: "ready", questions: { create: [{ type: "choice", level: 1, text: "Який порядок дій?", answer: "Безпека", distractors: '["А","Б","В"]' }] } } });
    const questionCount = await db.question.count({ where: { test: { teacherId: teacher.id } } });
    await page.goto("/tests");
    await page.getByLabel("Файл банку питань").setInputFiles({ name: "first.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(bank("Перший банк"))) });
    await page.getByRole("button", { name: "Переглянути перед імпортом" }).click();
    const preview = page.getByRole("region", { name: "Перегляд імпорту" });
    await expect(preview).toContainText("Перший банк");
    await expect(preview).toContainText("Додасться питань: 3");
    await expect(preview).toContainText("Повторів у файлі: 1 · Уже є у ваших матеріалах: 2");
    expect(await db.question.count({ where: { test: { teacherId: teacher.id } } })).toBe(questionCount);
    // Новий файл прибирає старе підтвердження; його треба переглянути окремо.
    await page.getByLabel("Файл банку питань").setInputFiles({ name: "second.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(bank("Другий банк"))) });
    await expect(page.getByRole("button", { name: "Завантажити банк" })).toHaveCount(0);
    await page.getByRole("button", { name: "Переглянути перед імпортом" }).click();
    await expect(preview).toContainText("Другий банк");
    await page.setViewportSize({ width: 375, height: 812 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.screenshot({ path: join(import.meta.dirname, "../../build/import-preview.png"), fullPage: true, animations: "disabled" });
    await page.getByRole("button", { name: "Завантажити банк" }).click();
    await expect(page).toHaveURL(/\/tests\/[^/]+$/);
    await expect(page.getByRole("heading", { name: "Банк питань", exact: true, level: 1 })).toBeVisible();
    expect(await db.test.count({ where: { teacherId: teacher.id } })).toBe(2);
    expect(await db.test.count({ where: { title: "Перший банк", teacherId: teacher.id } })).toBe(0);
    expect(await db.question.count({ where: { test: { teacherId: teacher.id } } })).toBe(questionCount + 3);
    // Пошкоджений файл: помилка без створення матеріалів, можна одразу вибрати інший.
    await page.goto("/tests");
    await page.getByLabel("Файл банку питань").setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("broken") });
    await page.getByRole("button", { name: "Переглянути перед імпортом" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("JSON");
    expect(await db.test.count({ where: { teacherId: teacher.id } })).toBe(2);

    await page.goto("/settings");
    const backup = page.locator("section").filter({ has: page.getByRole("heading", { name: "Автоматичні резервні копії" }) });
    await backup.getByRole("button", { name: "Зберегти копію зараз" }).click();
    await expect(backup.getByRole("status")).toContainText("збережено");
    const id = await backup.getByLabel("Автоматична копія").inputValue();
    expect(existsSync(join(dir, "backups/automatic", id, "testy.db"))).toBe(true);
    expect(readFileSync(join(dir, "backups/automatic", id, "files", hash))).toEqual(Buffer.from(source));
    expect((await backup.getByLabel("Автоматична копія").locator("option").count())).toBeLessThanOrEqual(7);
    await db.test.delete({ where: { id: t.id } });
    rmSync(join(dir, "files", hash));
    await backup.getByRole("checkbox").check();
    await backup.getByRole("button", { name: "Відновити вибрану копію" }).click();
    await expect(backup.getByRole("status").filter({ hasText: "підготовлено" })).toBeVisible();
    expect(existsSync(join(dir, "restore-pending.db"))).toBe(true);
    expect(readFileSync(join(dir, "files", hash))).toEqual(Buffer.from(source));
    expect(await db.test.count({ where: { id: t.id } })).toBe(0); // Поточна база не замінюється до перезапуску.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.screenshot({ path: join(import.meta.dirname, "../../build/automatic-backup.png"), fullPage: true, animations: "disabled" });
    expect(errors).toEqual([]);
  } finally {
    rmSync(join(dir, "restore-pending.db"), { force: true });
    await db.teacher.delete({ where: { id: teacher.id } });
    await db.$disconnect();
  }
});
