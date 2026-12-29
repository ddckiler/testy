import type { Question } from "@/generated/prisma/client";

import type { Db } from "./db";

/** Нові ідентифікатори, щоб редагування копії не змінювало питань у старих уроках. */
export function copyQuestion(q: Question) {
  return {
    bankPart: q.bankPart, type: q.type, level: q.level, text: q.text, answer: q.answer,
    distractors: q.distractors, explanation: q.explanation, slides: q.slides, quote: q.quote,
    reference: q.reference, criteria: q.criteria, maxPoints: q.maxPoints, source: q.source,
  };
}

export async function combineTests(db: Db, teacherId: string, selection: string[], title: string) {
  const ids = [...new Set(selection)];
  if (ids.length < 2) throw new Error("Позначте щонайменше два різні тести.");
  return db.$transaction(async (tx) => {
    const tests = await tx.test.findMany({
      where: { id: { in: ids }, teacherId, status: "ready" },
      include: { questions: { where: { status: "active" } }, presentation: { include: { slides: true } } },
      orderBy: { createdAt: "asc" },
    });
    if (tests.length !== ids.length || tests.some((t) => !t.questions.length))
      throw new Error("Виберіть готові тести, кожен з активними питаннями.");
    const size = tests.reduce((n, t) => n + t.questions.length, 0);
    if (size > 500) throw new Error("У спільному банку може бути до 500 питань. Виберіть менше тестів.");
    const sources = new Map<string, { n: number; title: string; text: string; notes: string; ocrText: string }>();
    const questions = tests.flatMap((test, index) => {
      const original = new Map(test.presentation.slides.map((s) => [s.n, s]));
      return test.questions.map((q) => {
        const numbers = (JSON.parse(q.slides) as number[]).map((n) => {
          const key = test.presentationId + "/" + n;
          let slide = sources.get(key);
          if (!slide) {
            const s = original.get(n);
            slide = { n: sources.size + 1, title: [test.presentation.title, "слайд " + n, s?.title].filter(Boolean).join(" · "), text: s?.text ?? "", notes: s?.notes ?? "", ocrText: s?.ocrText ?? "" };
            sources.set(key, slide);
          }
          return slide.n;
        });
        return { ...copyQuestion(q), bankPart: index + 1, slides: JSON.stringify(numbers) };
      });
    });
    const name = title.trim().slice(0, 120) || tests.map((t) => t.title).join(" + ").slice(0, 120);
    const presentation = await tx.presentation.create({ data: {
      teacherId, title: name, fileName: "", fileHash: "", format: "import", status: "ready",
      slides: { create: [...sources.values()] },
    } });
    return tx.test.create({ data: {
      teacherId, title: name, presentationId: presentation.id, status: "ready", difficulty: "medium",
      choicePerPupil: Math.min(40, tests.reduce((n, t) => n + t.choicePerPupil, 0)),
      writtenPerPupil: Math.min(40, tests.reduce((n, t) => n + t.writtenPerPupil, 0)),
      progressDone: size, progressTotal: size, questions: { create: questions },
    } });
  });
}
