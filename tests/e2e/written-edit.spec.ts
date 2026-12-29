import { expect, test } from "@playwright/test";
import { join } from "node:path";

import { signTeacherToken, TEACHER_COOKIE } from "@/lib/auth/tokens";
import { openDb } from "@/server/db";
import { getSigningKey } from "@/server/keys";

test("edit a written question and rubric, preserve invalid input, and revise the same bank after a closed lesson", async ({ page, context }) => {
  const db = await openDb(join(process.env.TESTY_E2E_DATA!, "testy.db"));
  const teacher = await db.teacher.create({ data: { name: "Редагування письмових", passwordHash: "unused" } });
  try {
    await context.addCookies([{ name: TEACHER_COOKIE, value: await signTeacherToken({ teacherId: teacher.id, epoch: teacher.sessionEpoch }, await getSigningKey(db)), url: "http://127.0.0.1:47900" }]);
    await context.addInitScript(() => localStorage.setItem("testy:tour-done", "1"));
    const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "Перевірка", fileName: "", fileHash: "", format: "import", status: "ready" } });
    const bank = await db.test.create({ data: { teacherId: teacher.id, presentationId: p.id, title: "Письмова перевірка", difficulty: "medium", choicePerPupil: 3, writtenPerPupil: 1, status: "ready" } });
    const q = await db.question.create({ data: { testId: bank.id, type: "written", level: 2, text: "Як це працює?", reference: "Початковий зразок", criteria: JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ text: `Критерій ${i + 1}`, points: 1 }))), maxPoints: 6 } });
    await page.goto(`/tests/${bank.id}`);
    await expect(page.getByText("Учневі може бракувати контексту.", { exact: false })).toBeVisible();
    await page.getByText("✎ Виправити письмове", { exact: true }).click();
    const edit = page.locator("details").filter({ has: page.getByText("✎ Виправити письмове", { exact: true }) });
    await expect(edit.getByLabel("Критерій 6", { exact: true })).toHaveValue("Критерій 6");
    await edit.getByLabel("Питання", { exact: true }).fill("Поясніть порядок перевірки безпеки.");
    await edit.getByLabel("Зразкова відповідь", { exact: true }).fill(" ");
    await edit.getByLabel("Критерій 1", { exact: true }).fill("Названо перевірку маршруту");
    await edit.getByRole("button", { name: "Зберегти письмове питання" }).click();
    await expect(edit.getByRole("alert")).toContainText("Заповніть");
    await expect(edit.getByLabel("Питання", { exact: true })).toHaveValue("Поясніть порядок перевірки безпеки.");
    await expect(edit.getByLabel("Критерій 6", { exact: true })).toHaveValue("Критерій 6");
    await edit.getByLabel("Зразкова відповідь", { exact: true }).fill("Спочатку перевіряють безпеку маршруту.");
    await edit.getByLabel("Бали за критерій 1", { exact: true }).fill("2");
    for (let i = 2; i <= 6; i++) await edit.getByLabel(`Критерій ${i}`, { exact: true }).fill("");
    await edit.getByRole("button", { name: "Зберегти письмове питання" }).click();
    await expect(page.getByRole("heading", { name: "Поясніть порядок перевірки безпеки.", exact: true })).toBeVisible();
    expect(await db.question.findUniqueOrThrow({ where: { id: q.id } })).toMatchObject({ reference: "Спочатку перевіряють безпеку маршруту.", maxPoints: 2 });
    const exported = await (await page.request.get(`/tests/${bank.id}/export`)).json();
    expect(exported.questions[0].criteria).toEqual([{ text: "Названо перевірку маршруту", points: 2 }]);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({ path: join(import.meta.dirname, "../../build/written-edit.png"), fullPage: true, animations: "disabled" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    expect((await edit.getByLabel("Критерій 1", { exact: true }).boundingBox())!.width).toBeGreaterThan(180);
    const klass = await db.class.create({ data: { teacherId: teacher.id, name: "Група" } });
    await db.session.create({ data: { testId: bank.id, classId: klass.id, status: "closed" } });
    await page.reload();
    await page.getByText("✎ Виправити письмове", { exact: true }).click();
    await edit.getByLabel("Питання", { exact: true }).fill("Які документи потрібні для реєстрації у бібліотеці?");
    await edit.getByRole("button", { name: "Зберегти письмове питання" }).click();
    await expect(page.getByRole("heading", { name: "Які документи потрібні для реєстрації у бібліотеці?" })).toBeVisible();
    await expect(page).toHaveURL(new RegExp("/tests/" + bank.id + "$"));
    expect(await db.question.findUniqueOrThrow({ where: { id: q.id } })).toMatchObject({ status: "superseded", maxPoints: 2, text: "Поясніть порядок перевірки безпеки." });
    await expect(page.getByText("Прибрані питання")).toHaveCount(0);
    await expect(page.getByText("Учневі може бракувати контексту.", { exact: false })).toHaveCount(0);
    await page.screenshot({ path: join(import.meta.dirname, "../../build/bank-revision.png"), fullPage: true });

  } finally {
    await db.teacher.delete({ where: { id: teacher.id } });
    await db.$disconnect();
  }
});
