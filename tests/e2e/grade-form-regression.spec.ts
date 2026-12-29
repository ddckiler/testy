import { expect, test } from "@playwright/test";
import { join } from "node:path";

import { signTeacherToken, TEACHER_COOKIE } from "@/lib/auth/tokens";
import { openDb } from "@/server/db";
import { getSigningKey } from "@/server/keys";

// Regression: UI-06 — invalid thresholds reset all edited percentages.
// Found by /qa on 2026-11-04.
test("grade thresholds survive validation, save after correction and reset to defaults", async ({ page, context }) => {
  const db = await openDb(join(process.env.TESTY_E2E_DATA!, "testy.db"));
  const original = await db.setting.findUnique({ where: { key: "grade_table" } });
  const teacher = await db.teacher.create({ data: { name: "Перевірка шкали", passwordHash: "unused" } });
  try {
    await context.addCookies([{ name: TEACHER_COOKIE, value: await signTeacherToken({ teacherId: teacher.id, epoch: teacher.sessionEpoch }, await getSigningKey(db)), url: "http://127.0.0.1:47900" }]);
    await context.addInitScript(() => localStorage.setItem("testy:tour-done", "1"));
    await page.goto("/settings");
    const first = page.getByLabel("Оцінка 2 — від, %");
    const form = page.locator("form").filter({ has: first });
    const defaultValue = await first.inputValue();
    await first.fill("90");
    await page.getByLabel("Оцінка 3 — від, %").fill("20");
    await form.getByRole("button", { name: "Зберегти", exact: true }).click();
    await expect(form.getByRole("alert")).toBeVisible();
    await expect(first).toHaveValue("90");
    await expect(page.getByLabel("Оцінка 3 — від, %")).toHaveValue("20");
    await first.fill("9");
    await form.getByRole("button", { name: "Зберегти", exact: true }).click();
    await expect(page.getByRole("button", { name: "Повернути рівні смуги" })).toBeVisible();
    await page.reload();
    await expect(first).toHaveValue("9");
    await page.getByRole("button", { name: "Повернути рівні смуги" }).click();
    await expect(first).toHaveValue(defaultValue);
  } finally {
    if (original) await db.setting.upsert({ where: { key: "grade_table" }, create: original, update: { value: original.value } });
    else await db.setting.deleteMany({ where: { key: "grade_table" } });
    await db.teacher.delete({ where: { id: teacher.id } });
    await db.$disconnect();
  }
});
