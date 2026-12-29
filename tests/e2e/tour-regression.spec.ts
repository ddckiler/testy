import { expect, test } from "@playwright/test";
import { join } from "node:path";

import { signTeacherToken, TEACHER_COOKIE } from "@/lib/auth/tokens";
import { openDb } from "@/server/db";
import { getSigningKey } from "@/server/keys";

// Regression: UI-07 — the next/finish button fell below the viewport in steps 5/6.
// Found by /qa on 2026-11-04.
test("all six tour cards and their buttons fit small and low laptop screens", async ({ page, context }) => {
  const db = await openDb(join(process.env.TESTY_E2E_DATA!, "testy.db"));
  const teacher = await db.teacher.create({ data: { name: "Інструктор перевірки", passwordHash: "unused" } });
  try {
    await context.addCookies([{ name: TEACHER_COOKIE, value: await signTeacherToken({ teacherId: teacher.id, epoch: teacher.sessionEpoch }, await getSigningKey(db)), url: "http://127.0.0.1:47900" }]);
    await context.addInitScript(() => localStorage.setItem("testy:tour-done", "1"));
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const size of [{ width: 375, height: 568 }, { width: 1366, height: 720 }]) {
      await page.setViewportSize(size);
      await page.goto("/");
      await page.getByRole("button", { name: "БРИФІНГ", exact: true }).click();
      await page.getByRole("button", { name: /ПОКАЗАТИ ТУР ЩЕ РАЗ/ }).click();
      for (let step = 1; step <= 6; step++) {
        const dialog = page.getByRole("dialog");
        await expect(dialog).toContainText(`КРОК ${step} З 6`);
        await expect.poll(async () => {
          const box = await dialog.boundingBox();
          return !!box && box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height;
        }).toBe(true);
        const next = dialog.getByRole("button").last();
        const button = await next.boundingBox();
        expect(button!.y + button!.height).toBeLessThanOrEqual(size.height);
        await next.click();
      }
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  } finally {
    await db.teacher.delete({ where: { id: teacher.id } });
    await db.$disconnect();
  }
});
