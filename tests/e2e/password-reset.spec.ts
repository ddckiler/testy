import { expect, test } from "@playwright/test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { hashSecret, verifySecret } from "@/lib/auth/password";
import { openDb } from "@/server/db";

// Новий пароль за ключем від значка програми.
test("forgotten teacher password: a key from the tray icon sets a new one, data stays", async ({ page }) => {
  const data = process.env.TESTY_E2E_DATA!;
  const db = await openDb(join(data, "testy.db"));
  const created = (await db.teacher.count()) === 0 ? await db.teacher.create({ data: { name: "Учитель", passwordHash: await hashSecret("старий-пароль") } }) : null;
  const teacher = await db.teacher.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  const klass = await db.class.create({ data: { teacherId: teacher.id, name: "Перевірка пароля" } });
  try {
    // Без ключа — звичайний вхід і підказка, де скинути пароль.
    await page.goto("/login?reset=навмання");
    await expect(page.getByText("Забули пароль? Правою кнопкою на значок")).toBeVisible();
    await expect(page.getByLabel("Новий пароль", { exact: true })).toHaveCount(0);

    const token = "a".repeat(48);
    writeFileSync(join(data, "password-reset.json"), JSON.stringify({ token, at: Date.now() }));
    await page.goto(`/login?reset=${token}`);
    await page.getByLabel("Новий пароль", { exact: true }).fill("новий-пароль");
    await page.getByLabel("Новий пароль ще раз").fill("новий-пароль");
    await page.getByRole("button", { name: "ЗБЕРЕГТИ Й УВІЙТИ ▸" }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:47900\/$/);

    const after = await db.teacher.findUniqueOrThrow({ where: { id: teacher.id } });
    expect(await verifySecret("новий-пароль", after.passwordHash)).toBe(true);
    expect(after.sessionEpoch).toBe(teacher.sessionEpoch + 1);
    expect(existsSync(join(data, "password-reset.json"))).toBe(false);
    expect(await db.class.count({ where: { id: klass.id } })).toBe(1);

    // Ключ одноразовий.
    await page.context().clearCookies();
    await page.goto(`/login?reset=${token}`);
    await expect(page.getByLabel("Новий пароль", { exact: true })).toHaveCount(0);
  } finally {
    await db.class.delete({ where: { id: klass.id } });
    // Інші перевірки входять зі старим паролем.
    if (created) await db.teacher.delete({ where: { id: created.id } });
    else await db.teacher.update({ where: { id: teacher.id }, data: { passwordHash: teacher.passwordHash } });
    await db.$disconnect();
  }
});
