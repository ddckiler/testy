import ExcelJS from "exceljs";
import { expect, test } from "vitest";

import type { VariantItem } from "@/lib/variants/build";
import { resultsWorkbook } from "@/server/export";
import { submitAttempt } from "@/server/sessions";

import { seedLesson } from "../helpers/lesson";

test("results workbook has grades, answers and per-question stats", async () => {
  const l = await seedLesson();
  const a = await l.db.attempt.findFirstOrThrow({ where: { pupilId: l.pupils[1].id } });
  await l.db.attempt.update({ where: { id: a.id }, data: { status: "in_progress", deviceId: "d" } });
  for (const item of JSON.parse(a.variant) as VariantItem[]) await l.db.answer.create({ data: { attemptId: a.id, questionId: item.questionId, position: item.order!.indexOf(0), changedAt: new Date() } });
  await submitAttempt(l.db, a.id);

  const { buffer, fileName } = await resultsWorkbook(l.db, l.session.id);
  expect(fileName).toMatch(/^Фотосинтез — перевірка — 7-Б — \d{4}-\d{2}-\d{2}\.xlsx$/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as never); // типи exceljs 4.4 старші за Buffer з Node 22
  const grades = wb.getWorksheet("Оцінки")!;
  expect(grades.getRow(1).values).toEqual([undefined, "№", "Учень", "Оцінка (12)", "Бали", "З", "Стан", "Виходив з тесту"]);
  const maria = grades.getRow(3).values as unknown[];
  expect(maria.slice(2, 7)).toEqual(["Петренко Марія", 12, 5, 5, "здав"]);
  expect(grades.getRow(2).getCell(6).value).toBe("не зайшов");
  expect(wb.getWorksheet("Відповіді")!.rowCount).toBe(1 + 4 * 5);
  expect(wb.getWorksheet("Питання")!.rowCount).toBe(1 + 5);
});
