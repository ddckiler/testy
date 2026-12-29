import { z } from "zod";

/**
 * Банк питань у файлі: скласти тест на потужному комп'ютері, провести
 * на слабкому, або перенести на новий ноутбук. Лише питання й налаштування —
 * жодних даних учнів.
 */
export const BANK_FORMAT = "testy-bank";

const level = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export const bankFileSchema = z.object({
  format: z.literal(BANK_FORMAT),
  version: z.literal(1),
  test: z.object({
    title: z.string().min(1).max(120),
    difficulty: z.enum(["easy", "medium", "hard"]),
    choicePerPupil: z.number().int().min(3).max(40),
    writtenPerPupil: z.number().int().min(0).max(40),
    timeLimitMin: z.number().int().min(5).max(180).nullable(),
  }),
  presentation: z.object({ title: z.string().max(120) }),
  questions: z
    .array(
      z.discriminatedUnion("type", [
        z.object({ type: z.literal("choice"), bankPart: z.number().int().positive().max(500).optional(), source: z.enum(["ai", "teacher"]).optional(), level, text: z.string().min(1), answer: z.string().min(1), distractors: z.array(z.string().min(1)).length(3), explanation: z.string(), slides: z.array(z.number().int()), quote: z.string() }),
        z.object({ type: z.literal("written"), bankPart: z.number().int().positive().max(500).optional(), source: z.enum(["ai", "teacher"]).optional(), level, text: z.string().min(1), reference: z.string(), criteria: z.array(z.object({ text: z.string().min(1), points: z.number().min(0.5).max(5) })).min(1).max(6), slides: z.array(z.number().int()), quote: z.string() }),
      ]),
    )
    .min(1)
    .max(500),
});
export type BankFile = z.infer<typeof bankFileSchema>;

export function parseBankFile(text: string): { ok: true; bank: BankFile } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: "Це не файл банку питань (не JSON)." };
  }
  const r = bankFileSchema.safeParse(json);
  return r.success ? { ok: true, bank: r.data } : { ok: false, error: "Файл банку пошкоджений або з іншої програми." };
}
