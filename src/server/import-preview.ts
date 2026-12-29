import { createHash } from "node:crypto";

import { parseBankFile, type BankFile } from "@/lib/questions/bank-file";
import { hasRussianLetters, normalizeForMatch } from "@/lib/text/normalize";

import type { Db } from "./db";

export type ImportPreview = {
  hash: string; title: string; slides?: number; banks: number; choice: number; written: number;
  duplicatesInFile: number; duplicatesHere: number; excluded: number;
};
export type ImportState = { error?: string; preview?: ImportPreview } | null;
export const importHash = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** Ті самі обмеження, що діяли при імпорті банку до появи перегляду. */
export function prepareBank(text: string): { bank: BankFile; excluded: number } {
  const parsed = parseBankFile(text);
  if (!parsed.ok) throw new Error(parsed.error);
  const { bank } = parsed;
  const total = bank.questions.length;
  bank.questions = bank.questions.filter((q) => q.type !== "choice" || (
    new Set([q.answer, ...q.distractors].map(normalizeForMatch)).size === 4 &&
    ![q.text, q.answer, ...q.distractors].some(hasRussianLetters)
  ));
  if (!bank.questions.length) throw new Error("У файлі немає жодного придатного питання.");
  return { bank, excluded: total - bank.questions.length };
}

/** Лише читає базу; повтори рахуємо за текстом без регістру та пунктуації. */
export async function previewImport(db: Db, teacherId: string, data: Uint8Array, title: string, banks: BankFile[], slides?: number, excluded = 0): Promise<ImportPreview> {
  const questions = banks.flatMap((b) => b.questions);
  const local = new Set((await db.question.findMany({ where: { test: { teacherId }, status: "active" }, select: { text: true } })).map((q) => normalizeForMatch(q.text)));
  const seen = new Set<string>();
  let duplicatesInFile = 0, duplicatesHere = 0;
  for (const q of questions) {
    const key = normalizeForMatch(q.text);
    if (seen.has(key)) duplicatesInFile++;
    if (local.has(key)) duplicatesHere++;
    seen.add(key);
  }
  return { hash: importHash(data), title, slides, banks: banks.length, choice: questions.filter((q) => q.type === "choice").length, written: questions.filter((q) => q.type === "written").length, duplicatesInFile, duplicatesHere, excluded };
}
