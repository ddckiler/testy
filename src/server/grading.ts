import { FLAG, gradeWritten, MANIPULATION, type Criterion, type GradeExample, type GradeResult } from "@/lib/grading/grade";
import type { Llm } from "@/lib/llm/client";
import { toGrade12 } from "@/lib/scoring/grade12";
import type { VariantItem } from "@/lib/variants/build";

import type { Db } from "./db";
import { enqueue } from "./jobs";
import { gradeTableOf } from "./sessions";

/** Бали відповіді: виправлення вчителя важливіше за ШІ. */
const scored = (a: { points: number | null; teacherPoints: number | null }) => a.teacherPoints ?? a.points;

/**
 * Перераховує бали й оцінку спроби. Якщо всі відповіді оцінені — спроба
 * «graded» з оцінкою, інакше чекає перевірки.
 */
export async function recomputeAttempt(db: Db, attemptId: string, now = new Date()) {
  const a = await db.attempt.findUniqueOrThrow({ where: { id: attemptId }, include: { answers: true, session: true } });
  if (a.status !== "submitted" && a.status !== "graded") return a;
  const variant = JSON.parse(a.variant) as VariantItem[];
  const questions = new Map((await db.question.findMany({ where: { id: { in: variant.map((v) => v.questionId) } } })).map((q) => [q.id, q]));
  const answers = new Map(a.answers.map((x) => [x.questionId, x]));
  let points = 0, max = 0, pending = 0;
  for (const item of variant) {
    const q = questions.get(item.questionId);
    if (!q) continue;
    max += q.maxPoints;
    const ans = answers.get(q.id);
    const p = ans ? scored(ans) : null;
    if (p === null || p === undefined) pending++;
    else points += p;
  }
  const graded = pending === 0;
  return db.attempt.update({
    where: { id: attemptId },
    data: graded
      ? { status: "graded", points, maxPoints: max, grade12: toGrade12(points, max, gradeTableOf(a.session.gradeTable)), gradedAt: a.gradedAt ?? now }
      : { status: "submitted", points: null, maxPoints: max, grade12: null, gradedAt: null },
  });
}

const GRADE_MS = "grade_ms";

/** Скільки в середньому ШІ перевіряє одну письмову відповідь — для ходу перевірки в учня. */
export async function gradeMsPerAnswer(db: Db): Promise<number> {
  const v = Number((await db.setting.findUnique({ where: { key: GRADE_MS } }))?.value);
  return Number.isFinite(v) && v > 0 ? v : 9000;
}

async function recordGradeMs(db: Db, ms: number) {
  const known = await db.setting.findUnique({ where: { key: GRADE_MS } });
  const value = String(Math.round(known ? 0.7 * (await gradeMsPerAnswer(db)) + 0.3 * ms : ms));
  await db.setting.upsert({ where: { key: GRADE_MS }, create: { key: GRADE_MS, value }, update: { value } });
}

/** Задача worker «grade»: усі неоцінені письмові відповіді спроби. */
export async function handleGrade(db: Db, llm: Llm, payload: { attemptId: string }) {
  const a = await db.attempt.findUniqueOrThrow({ where: { id: payload.attemptId }, include: { answers: { include: { question: { include: { examples: { orderBy: { createdAt: "asc" } } } } } } } });
  for (const ans of a.answers) {
    const q = ans.question;
    if (q.type !== "written" || ans.points !== null || ans.teacherPoints !== null || ans.gradedBy === "held") continue;
    const examples: GradeExample[] = q.examples.map((e) => ({ answer: e.answerText, points: e.points }));
    const started = Date.now();
    // ШІ впав (немає моделі, тайм-аут) — відповідь іде вчителю, а не висить «перевіряється» назавжди.
    const r = await gradeWritten(llm, { question: q.text, reference: q.reference, criteria: JSON.parse(q.criteria) as Criterion[], answer: ans.text ?? "", examples }).catch(
      (): GradeResult => ({ points: 0, maxPoints: q.maxPoints, criteria: [], feedback: "", flags: [FLAG.failed], byAi: false, held: true }),
    );
    // held: бали ШІ не зараховуємо (points лишається порожнім) — спроба чекає вчителя.
    await db.answer.update({
      where: { id: ans.id },
      data: { points: r.held ? null : r.points, verdicts: JSON.stringify(r.criteria), feedback: r.feedback, flags: JSON.stringify(r.flags), gradedBy: r.held ? "held" : r.byAi ? "ai" : "auto" },
    });
    if (r.byAi) await recordGradeMs(db, Date.now() - started);
  }
  return recomputeAttempt(db, a.id);
}

/** Вчитель змінив бали письмової відповіді: оцінку перераховано, а відповідь стала прикладом для ШІ. */
export async function overrideAnswer(db: Db, input: { answerId: string; points: number }) {
  const ans = await db.answer.findUniqueOrThrow({ where: { id: input.answerId }, include: { question: true } });
  const points = Math.max(0, Math.min(ans.question.maxPoints, Math.round(input.points * 2) / 2));
  // Відповідь, що намагалася керувати перевіркою, прикладом для ШІ не стає (вона б потрапила в промпт).
  const suspicious = ans.gradedBy === "held" || MANIPULATION.test(ans.text ?? "") || ans.flags.includes(FLAG.manipulation);
  await db.$transaction([
    db.answer.update({ where: { id: ans.id }, data: { teacherPoints: points, gradedBy: "teacher" } }),
    ...(ans.question.type === "written" && !suspicious ? [db.gradeExample.create({ data: { questionId: ans.questionId, answerText: ans.text ?? "", points, verdicts: ans.verdicts } })] : []),
  ]);
  return recomputeAttempt(db, ans.attemptId);
}

/**
 * Страховка для «перевіряється» без кінця: спроби, здані понад хвилину тому, з
 * неоціненими письмовими відповідями і без живої задачі — знову в чергу.
 */
export async function requeueStuckGrading(db: Db, now = new Date()): Promise<number> {
  const stuck = await db.attempt.findMany({ where: { status: "submitted", submittedAt: { lt: new Date(now.getTime() - 60_000) } }, select: { id: true } });
  let n = 0;
  for (const a of stuck) {
    const live = await db.job.count({ where: { kind: "grade", status: { in: ["queued", "running"] }, payload: { contains: a.id } } });
    const pending = await db.answer.count({ where: { attemptId: a.id, points: null, teacherPoints: null, gradedBy: null, question: { type: "written" } } });
    if (!live && pending) {
      await enqueue(db, "grade", { attemptId: a.id });
      n++;
    }
  }
  return n;
}
