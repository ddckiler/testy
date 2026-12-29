import type { Llm } from "@/lib/llm/client";
import { generateBank, WORKERS } from "@/lib/questions/generate";
import { bankTargets, type Difficulty } from "@/lib/questions/levels";
import { langCheck, type LangCheck } from "@/lib/text/spell";
import type { Db } from "@/server/db";

/**
 * Складання банку питань тесту. Прогрес — у `Test.progressDone/Total`, нестача — у `shortfall`.
 * `lang` — перевірка мови офлайн: без параметра — словник правопису зі слайдами презентації, `null` — без неї.
 */
export async function handleGenerate(db: Db, llm: Llm, payload: { testId: string; slideIds?: string[] }, lang?: LangCheck | null): Promise<void> {
  const test = await db.test.findUniqueOrThrow({ where: { id: payload.testId }, include: { presentation: { include: { slides: { where: payload.slideIds ? { id: { in: payload.slideIds } } : { included: true }, orderBy: { n: "asc" } } } } } });
  const targets = bankTargets(test.choicePerPupil, test.writtenPerPupil, test.difficulty as Difficulty);
  const total = targets.choice.reduce((a, b) => a + b, 0) + targets.written;
  await db.test.update({ where: { id: test.id }, data: { status: "generating", progressDone: 0, progressTotal: total, shortfall: 0, error: null } });

  const slides = test.presentation.slides.map((s) => ({ n: s.n, text: [s.text, s.ocrText].filter(Boolean).join("\n"), notes: s.notes }));
  // Без словника (зіпсована установка) складаємо, як раніше, — лише без перевірки правопису.
  const check = lang === undefined ? await langCheck([test.presentation.title, ...slides.map((s) => `${s.text}\n${s.notes}`)].join("\n")).catch((err: unknown) => void console.error("worker: перевірка мови недоступна", err)) : lang;
  let last = 0;
  let result: Awaited<ReturnType<typeof generateBank>>;
  try {
    result = await generateBank(
      { title: test.presentation.title, slides, targets },
      llm,
      (done) => {
        if (done !== last) {
          last = done;
          void db.test.update({ where: { id: test.id }, data: { progressDone: done } }).catch(() => undefined);
        }
      },
      WORKERS,
      check ?? undefined,
    );
  } catch (err) {
    // Без моделі чи з її помилкою тест не має висіти «складаю» назавжди.
    await db.test.update({ where: { id: test.id }, data: { status: "failed", error: "ШІ не відповідає. Перезапустіть програму; якщо не допоможе — додайте питання вручну або завантажте банк з файлу." } });
    throw err;
  }

  const rows = [
    ...result.choice.map((q) => ({ testId: test.id, type: "choice", level: q.level, text: q.question, answer: q.answer, distractors: JSON.stringify(q.distractors), explanation: q.explanation, slides: JSON.stringify(q.slides), quote: q.quote, maxPoints: 1 })),
    ...result.written.map((q) => ({ testId: test.id, type: "written", level: q.level, text: q.question, reference: q.reference_answer, criteria: JSON.stringify(q.criteria), slides: JSON.stringify(q.slides), quote: q.quote, maxPoints: q.criteria.reduce((s, c) => s + c.points, 0) })),
  ];
  await db.$transaction([
    db.question.deleteMany({ where: { testId: test.id, source: "ai" } }),
    db.question.createMany({ data: rows }),
    db.test.update({
      where: { id: test.id },
      data: { status: rows.length ? "ready" : "failed", progressDone: rows.length, shortfall: result.shortfall, error: rows.length ? null : "ШІ не склав жодного питання, що пройшло перевірки. Спробуйте інші слайди." },
    }),
  ]);
}
