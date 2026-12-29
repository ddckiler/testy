import type { Question, Test } from "@/generated/prisma/client";
import { BANK_FORMAT, bankFileSchema, type BankFile } from "@/lib/questions/bank-file";

/** Єдине представлення банку для окремого файлу та комплекту презентації. */
export function bankData(test: Test & { questions: Question[] }, title: string): BankFile {
  return bankFileSchema.parse({
    format: BANK_FORMAT, version: 1,
    test: { title: test.title, difficulty: test.difficulty, choicePerPupil: test.choicePerPupil, writtenPerPupil: test.writtenPerPupil, timeLimitMin: test.timeLimitMin },
    presentation: { title },
    questions: test.questions.filter((q) => q.status === "active").map((q) => q.type === "choice"
      ? { ...(q.bankPart ? { bankPart: q.bankPart } : {}), type: q.type, source: q.source, level: q.level, text: q.text, answer: q.answer, distractors: JSON.parse(q.distractors), explanation: q.explanation, slides: JSON.parse(q.slides), quote: q.quote }
      : { ...(q.bankPart ? { bankPart: q.bankPart } : {}), type: q.type, source: q.source, level: q.level, text: q.text, reference: q.reference, criteria: JSON.parse(q.criteria), slides: JSON.parse(q.slides), quote: q.quote }),
  });
}

export function questionData(q: BankFile["questions"][number]) {
  const common = { bankPart: q.bankPart ?? 0, source: q.source ?? "ai", type: q.type, level: q.level, text: q.text, slides: JSON.stringify(q.slides), quote: q.quote };
  return q.type === "choice"
    ? { ...common, answer: q.answer, distractors: JSON.stringify(q.distractors), explanation: q.explanation, maxPoints: 1 }
    : { ...common, reference: q.reference, criteria: JSON.stringify(q.criteria), maxPoints: q.criteria.reduce((sum, c) => sum + c.points, 0) };
}
