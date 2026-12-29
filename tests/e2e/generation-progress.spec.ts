import { expect, test } from "@playwright/test";
import { join } from "node:path";

import { signTeacherToken, TEACHER_COOKIE } from "@/lib/auth/tokens";
import { openDb } from "@/server/db";
import { getSigningKey } from "@/server/keys";

test("a slow first question shows elapsed time at 375 px", async ({ page, context }) => {
  const db = await openDb(join(process.env.TESTY_E2E_DATA!, "testy.db"));
  const teacher = await db.teacher.create({ data: { name: "Перевірка прогресу", passwordHash: "unused" } });
  const presentation = await db.presentation.create({ data: { teacherId: teacher.id, title: "Фотосинтез", fileName: "test.txt", fileHash: "fixture", format: "txt", status: "ready" } });
  const bank = await db.test.create({ data: { teacherId: teacher.id, presentationId: presentation.id, title: presentation.title, difficulty: "medium", choicePerPupil: 10, status: "generating", progressDone: 1, progressTotal: 33 } });
  const job = await db.job.create({ data: { kind: "generate", status: "running", payload: JSON.stringify({ testId: bank.id }), startedAt: new Date(Date.now() - 1_046_250) } });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await context.addCookies([{ name: TEACHER_COOKIE, value: await signTeacherToken({ teacherId: teacher.id, epoch: teacher.sessionEpoch }, await getSigningKey(db)), url: "http://127.0.0.1:47900" }]);
    await context.addInitScript(() => localStorage.setItem("testy:tour-done", "1"));
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/tests/${bank.id}`);
    await expect(page.getByText(/Залишилось/i)).toHaveCount(0);
    await expect(page.getByText(/^У роботі\s*(17|18) хв$/)).toBeVisible();
    await expect(page.getByText("/ 33", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    expect(errors).toEqual([]);
    if (process.env.TESTY_PROGRESS_SHOT) await page.screenshot({ path: process.env.TESTY_PROGRESS_SHOT, animations: "disabled", fullPage: true });
  } finally {
    await db.job.delete({ where: { id: job.id } });
    await db.teacher.delete({ where: { id: teacher.id } });
    await db.$disconnect();
  }
});
