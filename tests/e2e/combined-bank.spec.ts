import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { signTeacherToken, TEACHER_COOKIE } from "@/lib/auth/tokens";
import { openDb } from "@/server/db";
import { getSigningKey } from "@/server/keys";
import { createSession } from "@/server/sessions";

test("two teaching materials in one lesson; edit one copied question after the lesson", async ({ page, context }) => {
  const db = await openDb(join(process.env.TESTY_E2E_DATA!, "testy.db"));
  const teacher = await db.teacher.create({ data: { name: "Перевірка банків", passwordHash: "unused" } });
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  try {
    await context.addCookies([{ name: TEACHER_COOKIE, value: await signTeacherToken({ teacherId: teacher.id, epoch: teacher.sessionEpoch }, await getSigningKey(db)), url: "http://127.0.0.1:47900" }]);
    await context.addInitScript(() => localStorage.setItem("testy:tour-done", "1"));
    for (const [title, question, answer] of [["Ботаніка", "Яка частина рослини поглинає воду?", "Корінь"], ["Музика", "Який інструмент має клавіші?", "Піаніно"]]) {
      const p = await db.presentation.create({ data: { teacherId: teacher.id, title, format: "import", fileName: "", fileHash: "", status: "ready", slides: { create: { n: 1, title, text: answer } } } });
      await db.test.create({ data: { teacherId: teacher.id, presentationId: p.id, title, status: "ready", difficulty: "medium", choicePerPupil: 3, questions: { create: { level: 1, type: "choice", text: question, answer, distractors: JSON.stringify(["А", "Б", "В"]), slides: "[1]", quote: answer } } } });
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/tests");
    await page.getByText("Об’єднати тести для уроку", { exact: true }).click();
    await page.screenshot({ path: join(import.meta.dirname, "../../build/combined-lesson.png"), fullPage: true });
    for (const name of [/Ботаніка/, /Музика/]) await page.getByRole("checkbox", { name }).check();
    await page.getByLabel("Назва спільного тесту").fill("Спільний урок");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await page.getByRole("button", { name: "Створити спільний тест" }).click();
    await expect(page.getByRole("heading", { name: "Банк питань" })).toBeVisible();
    const t = await db.test.findFirstOrThrow({ where: { teacherId: teacher.id, title: "Спільний урок" }, include: { questions: true } });
    const group = await db.class.create({ data: { name: "Група", teacherId: teacher.id, pupils: { create: { fullName: "Учень", pinHash: "unused", position: 1 } } } });
    const session = await createSession(db, { testId: t.id, classId: group.id });
    const attempt = await db.attempt.findFirstOrThrow({ where: { sessionId: session.id } });
    expect(JSON.parse(attempt.variant).map((v: { questionId: string }) => v.questionId).sort()).toEqual(t.questions.map(q => q.id).sort());
    await page.reload();
    await page.locator("article").filter({ hasText: "інструмент" }).getByRole("button", { name: "Редагувати в копії" }).click();
    const editor = page.locator("article").filter({ hasText: "інструмент" }).locator("details[open]");
    await editor.getByPlaceholder("Питання", { exact: true }).fill("На якому інструменті грає піаніст?");
    await editor.getByRole("button", { name: "Зберегти" }).click();
    await expect(page.getByRole("heading", { name: "На якому інструменті грає піаніст?" })).toBeVisible();
    expect(await db.question.count({ where: { testId: t.id, text: "Який інструмент має клавіші?" } })).toBe(1);
    expect(errors).toEqual([]);
  } finally { await db.teacher.delete({ where: { id: teacher.id } }); await db.$disconnect(); }
});
