import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { signTeacherToken, TEACHER_COOKIE } from "@/lib/auth/tokens";
import { openDb } from "@/server/db";
import { getSigningKey } from "@/server/keys";

// текстовий файл відкидався ще при завантаженні («Цей файл не вдалося прочитати»), і презентація не створювалась.
test("text files of any kind upload and become a presentation; an empty one says why not", async ({ page, context }) => {
  const db = await openDb(join(process.env.TESTY_E2E_DATA!, "testy.db"));
  const teacher = await db.teacher.create({ data: { name: "Перевірка txt", passwordHash: "unused" } });
  try {
    await context.addCookies([{ name: TEACHER_COOKIE, value: await signTeacherToken({ teacherId: teacher.id, epoch: teacher.sessionEpoch }, await getSigningKey(db)), url: "http://127.0.0.1:47900" }]);
    await context.addInitScript(() => localStorage.setItem("testy:tour-done", "1"));
    const upload = async (name: string, buffer: Buffer) => {
      await page.goto("/presentations");
      await page.locator('input[type="file"][accept*=".txt"]').setInputFiles({ name, mimeType: "text/plain", buffer });
      await page.getByRole("button", { name: "Завантажити" }).click();
    };

    // Кілька слів у старому кодуванні Windows — менше восьми байтів.
    await upload("коротко.txt", Buffer.from([0xd2, 0xe5, 0xf1, 0xf2]));
    await expect(page.getByRole("heading", { name: "коротко" })).toBeVisible();
    await expect(page.getByText("Тест", { exact: true }).first()).toBeVisible({ timeout: 30_000 });

    // Блокнот «Юнікод» без позначки на початку і з датами.
    await upload("дати.txt", Buffer.from("Хмельниччина\r\n1648 — битва під Жовтими Водами.\r\n1654 — Переяславська рада.\r\n", "utf16le"));
    await expect(page.getByRole("heading", { name: "дати" })).toBeVisible();
    await expect(page.getByText("1654 — Переяславська рада.").first()).toBeVisible({ timeout: 30_000 });

    // Звичайний конспект з Блокнота Windows у кожному кодуванні, яке він пропонує при збереженні, і довгий (> 4 КБ).
    const konspekt = "Тема 3. Будова світлового мікроскопа\r\n\r\nСвітловий мікроскоп — оптичний прилад для збільшення. Він призначений для вивчення дрібних об’єктів, яких не видно оком.\r\n\r\nДогляд за мікроскопом\r\nДогляд за мікроскопом проводиться для чищення лінз та огляду приладу. Спершу від'єднати окуляр.\r\n";
    const notepad: [string, Buffer][] = [
      ["utf8.txt", Buffer.from(konspekt)],
      ["utf8-bom.txt", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(konspekt)])],
      ["utf16le.txt", Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(konspekt, "utf16le")])],
      ["utf16be.txt", Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(konspekt, "utf16le").swap16()])],
      ["довгий.txt", Buffer.from(konspekt.repeat(30))],
    ];
    for (const [name, buffer] of notepad) {
      await upload(name, buffer);
      await expect(page.getByRole("heading", { name: name.replace(".txt", "") })).toBeVisible();
      await expect(page.getByText("Догляд за мікроскопом", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    }
    await upload("ansi.txt", readFileSync(join(import.meta.dirname, "../fixtures/decks/medytsyna-1251.txt")));
    await expect(page.getByText("Алгоритм MARCH", { exact: true }).first()).toBeVisible({ timeout: 30_000 });

    // Порожній файл: зрозуміла причина, а не «не вдалося прочитати».
    await upload("порожній.txt", Buffer.from("\r\n\r\n   \r\n"));
    await expect(page.getByText("У цьому текстовому файлі немає тексту")).toBeVisible();

    // 0 байт: Блокнот Windows 11 показує текст, якого немає у файлі, поки не натиснути Ctrl+S —
    // раніше програма відповідала «Виберіть файл презентації.», хоча файл вибрано.
    await upload("планети.txt", Buffer.alloc(0));
    await expect(page.getByText("Файл «планети.txt» порожній (0 байт)")).toBeVisible();
    await expect(page.getByText("натисніть Ctrl+S")).toBeVisible();

    // Вставити текст: без файлу, назва — перший рядок.
    await page.goto("/presentations");
    await page.getByLabel("Або вставте текст").fill(konspekt);
    await page.getByRole("button", { name: "Створити з тексту" }).click();
    await expect(page.getByRole("heading", { name: "Тема 3. Будова світлового мікроскопа" })).toBeVisible();
    await expect(page.getByText("Догляд за мікроскопом", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    expect(await db.presentation.count({ where: { teacherId: teacher.id, status: "ready" } })).toBe(9);
  } finally {
    await db.teacher.delete({ where: { id: teacher.id } });
    await db.$disconnect();
  }
});
