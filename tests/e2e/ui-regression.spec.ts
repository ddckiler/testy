import { expect, test } from "@playwright/test";
import { join } from "node:path";

import { signTeacherToken, TEACHER_COOKIE } from "@/lib/auth/tokens";
import { openDb } from "@/server/db";
import { getSigningKey } from "@/server/keys";

// Regression: UI-03 — validation discarded the question and all answer fields.
// Found by /qa on 2026-11-04.
test("question forms keep input on validation errors and save after correction", async ({ page, context }) => {
  const db = await openDb(join(process.env.TESTY_E2E_DATA!, "testy.db"));
  const teacher = await db.teacher.create({ data: { name: "Перевірка форм", passwordHash: "unused" } });
  try {
    await context.addCookies([{ name: TEACHER_COOKIE, value: await signTeacherToken({ teacherId: teacher.id, epoch: teacher.sessionEpoch }, await getSigningKey(db)), url: "http://127.0.0.1:47900" }]);
    await context.addInitScript(() => localStorage.setItem("testy:tour-done", "1"));
    const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "Власні питання", fileName: "", fileHash: "", format: "import", status: "ready" } });
    const bank = await db.test.create({ data: { teacherId: teacher.id, presentationId: p.id, title: "Перевірка форм", difficulty: "medium", choicePerPupil: 3, status: "ready" } });
    await page.goto(`/tests/${bank.id}`);
    await page.getByText("Додати своє питання", { exact: true }).click();
    const add = page.locator("details").filter({ has: page.getByText("Додати своє питання", { exact: true }) });
    const text = "Який сигнал означає початок руху?";
    await add.locator('[name="text"]').fill(text);
    for (const name of ["answer", "d1", "d2", "d3"]) await add.locator(`[name="${name}"]`).fill("Зелений");
    await add.getByRole("button", { name: "Додати", exact: true }).click();
    await expect(add.getByRole("alert")).toHaveText("Варіанти відповіді мають бути різні.");
    await expect(add.locator('[name="text"]')).toHaveValue(text);
    await expect(add.locator('[name="answer"]')).toHaveValue("Зелений");
    for (const [i, value] of ["Червоний", "Жовтий", "Синій"].entries()) await add.locator(`[name="d${i + 1}"]`).fill(value);
    await add.getByRole("button", { name: "Додати", exact: true }).click();
    await expect(page.getByRole("heading", { name: text, exact: true })).toBeVisible();
    await expect(add.locator('[name="text"]')).toHaveValue("");

    const article = page.getByRole("article").filter({ has: page.getByRole("heading", { name: text, exact: true }) });
    await article.locator("summary").click();
    await article.locator('[name="text"]').fill("Виправлене питання про сигнал?");
    await article.locator('[name="d1"]').fill("Зелений");
    await article.getByRole("button", { name: "Зберегти", exact: true }).click();
    await expect(article.getByRole("alert")).toHaveText("Варіанти відповіді мають бути різні.");
    await expect(article.locator('[name="text"]')).toHaveValue("Виправлене питання про сигнал?");
    await article.locator('[name="d1"]').fill("Червоний");
    await article.getByRole("button", { name: "Зберегти", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Виправлене питання про сигнал?", exact: true })).toBeVisible();

    await page.locator("summary").filter({ hasText: /^Додати письмове питання$/ }).click();
    const written = page.locator("details").filter({ has: page.locator("summary").filter({ hasText: /^Додати письмове питання$/ }) });
    await written.locator('[name="text"]').fill("Поясніть правило безпеки.");
    await written.locator('[name="reference"]').fill(" ");
    await written.locator('[name="criterion1"]').fill("Зазначено правило");
    await written.getByRole("button", { name: "Додати письмове питання", exact: true }).click();
    await expect(written.getByRole("alert")).toContainText("Заповніть питання");
    await expect(written.locator('[name="text"]')).toHaveValue("Поясніть правило безпеки.");
    await expect(written.locator('[name="criterion1"]')).toHaveValue("Зазначено правило");
    await written.locator('[name="reference"]').fill("Перед рухом перевірити безпеку маршруту.");
    await written.getByRole("button", { name: "Додати письмове питання", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Поясніть правило безпеки.", exact: true })).toBeVisible();
    expect(await db.question.count({ where: { testId: bank.id } })).toBe(2);
  } finally {
    await db.teacher.delete({ where: { id: teacher.id } });
    await db.$disconnect();
  }
});
