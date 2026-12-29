import { expect, test } from "@playwright/test";
import { join } from "node:path";

import { signTeacherToken, TEACHER_COOKIE } from "@/lib/auth/tokens";
import { openDb } from "@/server/db";
import { getSigningKey } from "@/server/keys";

// Тест без ШІ, питання вчитель додає сам.
test("compose questions yourself: a test without AI, own choice and written questions", async ({ page, context }) => {
  const db = await openDb(join(process.env.TESTY_E2E_DATA!, "testy.db"));
  const teacher = await db.teacher.create({ data: { name: "Скласти самому", passwordHash: "unused" } });
  try {
    await context.addCookies([{ name: TEACHER_COOKIE, value: await signTeacherToken({ teacherId: teacher.id, epoch: teacher.sessionEpoch }, await getSigningKey(db)), url: "http://127.0.0.1:47900" }]);
    await context.addInitScript(() => localStorage.setItem("testy:tour-done", "1"));

    await page.goto("/presentations");
    await page.getByLabel("Або вставте текст").fill("Марс\n- Діаметр: 6779 км\n- Відстань до Сонця: 228 млн км\n- Рік: 687 земних діб\n");
    await page.getByRole("button", { name: "Створити з тексту" }).click();
    await expect(page.getByRole("button", { name: "СКЛАСТИ САМОМУ" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "СКЛАСТИ САМОМУ" }).click();

    await expect(page.getByRole("heading", { name: "Банк питань" })).toBeVisible();
    await expect(page.getByText("Додайте свої питання нижче")).toBeVisible();
    const t = await db.test.findFirstOrThrow({ where: { teacherId: teacher.id } });
    expect(t.status).toBe("ready");
    expect(await db.job.count({ where: { kind: "generate", payload: { contains: t.id } } })).toBe(0);

    await page.getByText("Додати своє питання", { exact: true }).click();
    const choice = page.locator("details").filter({ has: page.getByText("Додати своє питання", { exact: true }) });
    await choice.getByPlaceholder("Питання", { exact: true }).fill("Який діаметр Марса?");
    await choice.getByPlaceholder("Правильна відповідь", { exact: true }).fill("6779 км");
    for (const [i, answer] of ["12 742 км", "4879 км", "12 104 км"].entries()) await choice.getByPlaceholder(`Неправильна відповідь ${i + 1}`).fill(answer);
    await choice.getByRole("button", { name: "Додати", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Який діаметр Марса?", exact: true })).toBeVisible();

    await page.locator("summary").filter({ hasText: /^Додати письмове питання$/ }).click();
    await page.getByLabel("Текст письмового питання").fill("Скільки триває рік на Марсі?");
    await page.getByLabel("Зразкова відповідь", { exact: true }).fill("Рік на Марсі триває 687 земних діб.");
    await page.getByLabel("Критерій 1", { exact: true }).fill("687 земних діб");
    await page.getByRole("button", { name: "Додати письмове питання", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Скільки триває рік на Марсі?", exact: true })).toBeVisible();
    expect(await db.question.count({ where: { testId: t.id, source: "teacher", status: "active" } })).toBe(2);

    // перейменувати створений тест.
    await page.getByText("✎ Перейменувати").click();
    await page.getByLabel("Назва тесту").fill("Планети");
    await page.getByRole("button", { name: "Зберегти", exact: true }).click();
    await expect(page.getByText("/ Планети")).toBeVisible();
    expect((await db.test.findUniqueOrThrow({ where: { id: t.id } })).title).toBe("Планети");
  } finally {
    await db.teacher.delete({ where: { id: teacher.id } });
    await db.$disconnect();
  }
});
