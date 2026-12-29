import ExcelJS from "exceljs";

import { BRAND } from "@/lib/brand";
import type { CriterionResult } from "@/lib/grading/grade";
import { LEVEL_LABEL, type Level } from "@/lib/questions/levels";
import type { VariantItem } from "@/lib/variants/build";

import type { Db } from "./db";

const STATE: Record<string, string> = { ready: "не зайшов", in_progress: "не здав", submitted: "перевіряється", graded: "здав" };

/** Результати уроку в Excel: оцінки, усі відповіді, і які питання клас знав гірше (для журналу й аналізу). */
export async function resultsWorkbook(db: Db, sessionId: string): Promise<{ buffer: Buffer; fileName: string }> {
  const s = await db.session.findUniqueOrThrow({
    where: { id: sessionId },
    include: { test: true, class: true, attempts: { include: { pupil: true, answers: true }, orderBy: { pupil: { position: "asc" } } } },
  });
  const ids = [...new Set(s.attempts.flatMap((a) => (JSON.parse(a.variant) as VariantItem[]).map((v) => v.questionId)))];
  const questions = new Map((await db.question.findMany({ where: { id: { in: ids } } })).map((q) => [q.id, q]));

  const wb = new ExcelJS.Workbook();
  wb.creator = BRAND;
  const head = (ws: ExcelJS.Worksheet) => {
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
  };

  const grades = wb.addWorksheet("Оцінки");
  grades.columns = [
    { header: "№", key: "n", width: 5 },
    { header: "Учень", key: "name", width: 32 },
    { header: "Оцінка (12)", key: "grade", width: 12 },
    { header: "Бали", key: "points", width: 8 },
    { header: "З", key: "max", width: 6 },
    { header: "Стан", key: "state", width: 14 },
    { header: "Виходив з тесту", key: "tabs", width: 16 },
  ];
  s.attempts.forEach((a, i) => grades.addRow({ n: i + 1, name: a.pupil.fullName, grade: a.grade12 ?? "", points: a.points ?? "", max: a.maxPoints ?? "", state: STATE[a.status] ?? a.status, tabs: a.tabSwitches }));
  head(grades);

  const answers = wb.addWorksheet("Відповіді");
  answers.columns = [
    { header: "Учень", key: "name", width: 28 },
    { header: "№", key: "n", width: 5 },
    { header: "Питання", key: "q", width: 60 },
    { header: "Відповідь учня", key: "a", width: 50 },
    { header: "Правильна / зразок", key: "right", width: 50 },
    { header: "Бали", key: "points", width: 8 },
    { header: "З", key: "max", width: 6 },
    { header: "Перевірте", key: "flags", width: 30 },
  ];
  const stats = new Map<string, { given: number; points: number; max: number }>();
  for (const a of s.attempts) {
    const byQ = new Map(a.answers.map((x) => [x.questionId, x]));
    (JSON.parse(a.variant) as VariantItem[]).forEach((item, i) => {
      const q = questions.get(item.questionId);
      if (!q) return;
      const ans = byQ.get(q.id);
      const pts = ans?.teacherPoints ?? ans?.points ?? null;
      let given = "";
      if (q.type === "choice") {
        const options = [q.answer, ...(JSON.parse(q.distractors) as string[])];
        given = ans?.position !== null && ans?.position !== undefined && item.order ? options[item.order[ans.position]] : "";
      } else given = ans?.text ?? "";
      answers.addRow({ name: a.pupil.fullName, n: i + 1, q: q.text, a: given, right: q.type === "choice" ? q.answer : q.reference, points: pts ?? "", max: q.maxPoints, flags: (JSON.parse(ans?.flags ?? "[]") as string[]).join("; ") });
      if (a.status === "graded" && pts !== null) {
        const st = stats.get(q.id) ?? { given: 0, points: 0, max: 0 };
        st.given++;
        st.points += pts;
        st.max += q.maxPoints;
        stats.set(q.id, st);
      }
    });
  }
  answers.getColumn("q").alignment = { wrapText: true, vertical: "top" };
  answers.getColumn("a").alignment = { wrapText: true, vertical: "top" };
  head(answers);

  const byQuestion = wb.addWorksheet("Питання");
  byQuestion.columns = [
    { header: "Питання", key: "q", width: 70 },
    { header: "Рівень", key: "level", width: 14 },
    { header: "Дісталося учням", key: "given", width: 16 },
    { header: "Засвоєно, %", key: "pct", width: 12 },
  ];
  [...stats.entries()]
    .map(([id, st]) => ({ q: questions.get(id)!, st, pct: st.max ? Math.round((100 * st.points) / st.max) : 0 }))
    .sort((x, y) => x.pct - y.pct)
    .forEach(({ q, st, pct }) => byQuestion.addRow({ q: q.text, level: LEVEL_LABEL[q.level as Level], given: st.given, pct }));
  byQuestion.getColumn("q").alignment = { wrapText: true, vertical: "top" };
  head(byQuestion);

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  const date = s.openedAt.toISOString().slice(0, 10);
  return { buffer, fileName: `${s.test.title} — ${s.class.name} — ${date}.xlsx`.replace(/[\\/:*?"<>|]/g, "-") };
}

/** Для журналу: з вердиктами критеріїв (використовує сторінка спроби). */
export type { CriterionResult };
