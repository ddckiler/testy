/**
 * Учень сам вписує ім'я й прізвище. Тут — як привести вписане до ладу
 * і як упізнати учня, що вже є в класі: порядок слів і великі літери не важать,
 * а «Олег Іваненко» — це той самий «Іваненко Олег Петрович» зі списку.
 */
export type CleanName = { name: string; words: string[] } | { error: string };

const APOSTROPHE = /['ʼ`´‘]/g;
// Цифри теж: позивний, номер у групі, клас — «Сокіл 21», «Олег 7Б»; слово з цифрою лишаємо, як вписали.
const WORD = /^[\p{L}\p{N}][\p{L}\p{N}’-]*$/u;
const HAS_DIGIT = /\p{N}/u;

const words = (s: string) =>
  s
    .normalize("NFC")
    .replace(APOSTROPHE, "’")
    .split(/\s+/)
    .filter(Boolean);

const cap = (w: string) =>
  HAS_DIGIT.test(w)
    ? w
    : w
        .split("-")
        .map((part) => (part ? part[0].toLocaleUpperCase("uk") + part.slice(1).toLocaleLowerCase("uk") : part))
        .join("-");

/** Слова імені для порівняння: малими літерами, апостроф один і той самий. */
export const nameWords = (fullName: string) => words(fullName).map((w) => w.toLocaleLowerCase("uk"));

export function cleanPupilName(raw: string): CleanName {
  const ws = words(raw);
  if (ws.length < 2) return { error: "Впиши ім’я та прізвище — двома словами." };
  if (ws.length > 4) return { error: "Досить імені та прізвища." };
  if (ws.some((w) => !WORD.test(w) || (w.length < 2 && !HAS_DIGIT.test(w)))) return { error: "Лише літери й цифри, без знаків." };
  const name = ws.map(cap).join(" ");
  if (name.length > 60) return { error: "Задовге ім’я." };
  return { name, words: ws.map((w) => w.toLocaleLowerCase("uk")) };
}

/** Чи вписане — це учень зі списку: усі вписані слова є в його імені. */
export function sameName(typed: string[], fullName: string): boolean {
  const have = new Set(nameWords(fullName));
  return typed.every((w) => have.has(w));
}
