import { editDistance, findQuote, foreignWords, hasRussianLetters, normalizeForMatch, stemCoverage, stemSimilarity } from "@/lib/text/normalize";

import { lacksContext } from "./clarity";

import type { Check, DraftChoice, DraftWritten, SlideText } from "./types";

/** Причини відмови — показуються вчителю як є. */
export const FAIL = {
  quote: "цитати немає на слайдах",
  shape: "немає трьох неправильних варіантів",
  repeat: "варіанти повторюються",
  allNone: "«усі/жодна» у варіантах",
  russian: "російські літери",
  typo: "одруківка: три однакові літери поспіль",
  foreign: "слово іншою мовою",
  longest: "правильна відповідь помітно довша за інші",
  trueDistractor: "неправильний варіант — правда зі слайда",
  duplicate: "повтор питання",
  noReference: "немає зразкової відповіді",
  criteria: "критерії оцінювання неповні",
  markup: "формула LaTeX чи розмітка — пиши як на слайдах (CO₂, H₂O)",
  slideRef: "посилається на номер слайда — учень слайдів не бачить",
  unclear: "без слайда незрозуміло, про який об’єкт або умови йдеться",
  spelling: "слово з помилкою",
} as const;

const ALL_NONE = /(усі|всі)\s+(відповіді|варіанти|перелічен)|жодн(а|ий|е|у)\s+(з|із)\s|немає\s+правильн|обидва\s+варіант/i;

/**
 * LaTeX, markdown і службові символи. Запис 18.10: модель написала «$\text{CO}_2$»,
 * а «\t» у JSON — це табуляція, тож учень побачив би «$ ext{CO}_2$». «$100» і «CO₂» — можна.
 */
const MARKUP = /[\u0000-\u0009\u000B-\u001F]|\\[a-zA-Z]+|[_^]\{|\$[^$\n]*[\\_^{}][^$\n]*\$|\*\*/;
/** «зі слайдом 13», «на слайді № 3», «на 3-му слайді» (банк з PDF 18.10). «10 слайдів» — можна. */
const SLIDE_REF = /слайд\p{L}*\s*(№\s*)?\d|\d+(-?\p{L}{1,3})?\s+слайд(і|ом|у|а)?(?!\p{L})/iu;
const tripled = (t: string) => /([а-яіїєґ])\1\1/iu.test(t);

const sentences = (slides: SlideText[]) =>
  slides.flatMap((s) => s.text.split(/\n|(?<=[.!?])\s+/)).filter((t) => t.trim().length > 15);

/** Слова, що міняють зміст твердження, хоч і короткі: «не», «лише», «усі»… */
const LOGIC = /(?<!\p{L})(не|ні|без|лише|тільки|завжди|ніколи|жод\p{L}*|немає|усі|всі|кожн\p{L}*|або)(?!\p{L})/giu;
const numbersOf = (t: string) => (t.match(/\d+([.,]\d+)?/g) ?? []).join(" ");
const logicOf = (t: string) => (t.toLowerCase().match(LOGIC) ?? []).join(" ");
/** Назви (слова з великої літери, крім першого): міняти можна лише закінчення — «Яну Казимир» → «Ян Казимир», а не «Берестецька» → «Берестейська». */
const namesOf = (t: string) => (t.match(/(?<=\s)\p{Lu}\p{L}+/gu) ?? []).map((w) => w.toLowerCase());
const sameName = (a: string, b: string) => {
  let k = 0;
  while (k < a.length && k < b.length && a[k] === b[k]) k++;
  return k >= Math.max(a.length, b.length) - 3;
};

/**
 * Виправлення коректора годиться, лише якщо змінилися закінчення й дрібниці, а не
 * зміст: змінено не більше 3 літер чи 15% рядка, ті самі числа, назви, заперечення й
 * «лише/усі», і в ньому немає того, що відкидають перевірки (російські літери,
 * розмітка, одруківки). Перевірка 20.10: коректор плутав «Берестецька» з «Берестейська».
 */
export function keepsMeaning(orig: string, fixed: string): boolean {
  if (!fixed.trim() || Math.abs(fixed.length - orig.length) > Math.max(6, 0.2 * orig.length)) return false;
  if (numbersOf(fixed) !== numbersOf(orig) || logicOf(fixed) !== logicOf(orig)) return false;
  if (hasRussianLetters(fixed) || MARKUP.test(fixed) || tripled(fixed) || SLIDE_REF.test(fixed)) return false;
  const [a, b] = [namesOf(orig), namesOf(fixed)];
  if (a.length !== b.length || a.some((n, i) => !sameName(n, b[i]))) return false;
  return editDistance(orig, fixed) <= Math.max(3, 0.15 * Math.max(orig.length, fixed.length));
}

const quoteOverlap = (a: string, b: string) => {
  const A = normalizeForMatch(a), B = normalizeForMatch(b);
  return (A.length > 0 && B.length > 0 && (A.includes(B) || B.includes(A))) || stemSimilarity(a, b) >= 0.5;
};

/** Одна цитата міститься в іншій: питання про те саме речення слайда. */
const sameQuote = (a: string, b: string) => {
  const A = normalizeForMatch(a), B = normalizeForMatch(b);
  return A.length > 0 && B.length > 0 && (A.includes(B) || B.includes(A));
};

type ChoiceKey = Pick<DraftChoice, "question" | "quote" | "answer">;
/**
 * Повтор: те саме питання іншими словами або той самий факт — та сама цитата (оцінка 20.10:
 * «принцип доступу» і «як організовано доступ» з однієї цитати, хоч відповіді й різні) чи
 * близька цитата з близькою відповіддю.
 */
export const duplicateChoice = (q: ChoiceKey, accepted: ChoiceKey[]) =>
  accepted.some((b) => stemSimilarity(b.question, q.question) >= 0.6 || sameQuote(b.quote, q.quote) || (quoteOverlap(b.quote, q.quote) && stemSimilarity(b.answer, q.answer) >= 0.3));
export const duplicateWritten = (q: Pick<DraftWritten, "question">, accepted: Pick<DraftWritten, "question">[]) => accepted.some((b) => stemSimilarity(b.question, q.question) >= 0.6);

function quoteCheck(quote: string, slides: SlideText[], cited: number[], fails: string[]): number[] {
  const where = findQuote(quote, slides);
  if (!where.length) {
    fails.push(FAIL.quote);
    return cited;
  }
  return cited.some((n) => where.includes(n)) ? cited : where;
}

/**
 * Перевірки питання з варіантами кодом. `slides` — слайди групи,
 * з якої складалося питання; `accepted` — уже прийняті питання цієї
 * презентації (для повторів).
 */
export function validateChoice(q: DraftChoice, slides: SlideText[], accepted: ChoiceKey[]): Check {
  const fails: string[] = [];
  if (lacksContext(q.question)) fails.push(FAIL.unclear);
  const fixedSlides = quoteCheck(q.quote, slides, q.slides ?? [], fails);
  const distractors = q.distractors ?? [];
  if (distractors.length !== 3 || !q.answer?.trim()) fails.push(FAIL.shape);
  const options = [q.answer ?? "", ...distractors];

  let repeated = new Set(options.map(normalizeForMatch)).size !== options.length;
  for (let a = 0; a < options.length && !repeated; a++)
    for (let b = a + 1; b < options.length; b++) if (stemSimilarity(options[a], options[b]) >= 0.8) repeated = true;
  if (repeated) fails.push(FAIL.repeat);
  if (options.some((o) => ALL_NONE.test(o))) fails.push(FAIL.allNone);
  if ([q.question, q.explanation ?? "", ...options].some(hasRussianLetters)) fails.push(FAIL.russian);
  if ([q.question, ...options].some(tripled)) fails.push(FAIL.typo);
  if ([q.question, q.explanation ?? "", ...options].some((t) => MARKUP.test(t))) fails.push(FAIL.markup);
  if ([q.question, ...options].some((t) => SLIDE_REF.test(t))) fails.push(FAIL.slideRef);
  if (foreignWords([q.question, ...options].join(" "), slides.map((s) => s.text).join(" ")).length) fails.push(FAIL.foreign);

  const longestWrong = Math.max(0, ...distractors.map((d) => d.length));
  if (q.answer.length > 1.25 * longestWrong && q.answer.length - longestWrong > 10) fails.push(FAIL.longest);

  const truths = sentences(slides);
  // Схожий на речення слайда — або майже весь у ньому без іншого заперечення («Рослини поглинають вуглекислий газ», оцінка 20.10).
  const negated = (t: string) => /(?<!\p{L})(не|ні|без)(?!\p{L})/iu.test(t);
  const isTruth = (d: string, t: string) => stemSimilarity(d, t) >= 0.6 || (stemCoverage(d, t) >= 0.8 && normalizeForMatch(d).split(" ").filter((w) => w.length > 2).length >= 3 && negated(d) === negated(t));
  if (distractors.some((d) => stemSimilarity(d, q.answer) < 0.6 && truths.some((t) => isTruth(d, t)))) fails.push(FAIL.trueDistractor);

  if (duplicateChoice(q, accepted)) fails.push(FAIL.duplicate);

  return { pass: fails.length === 0, fails, slides: fixedSlides };
}

/** Перевірки письмового питання: цитата, зразок, 2–4 критерії з балами 1–2, мова, розмітка, номери слайдів. */
export function validateWritten(q: DraftWritten, slides: SlideText[], accepted: Pick<DraftWritten, "question">[]): Check {
  const fails: string[] = [];
  if (lacksContext(q.question)) fails.push(FAIL.unclear);
  const fixedSlides = quoteCheck(q.quote, slides, q.slides ?? [], fails);
  if (!q.reference_answer?.trim()) fails.push(FAIL.noReference);
  const criteria = q.criteria ?? [];
  if (criteria.length < 2 || criteria.length > 4 || criteria.some((c) => !c.text?.trim() || c.points < 1 || c.points > 2)) fails.push(FAIL.criteria);
  const texts = [q.question, q.reference_answer ?? "", ...criteria.map((c) => c.text ?? "")];
  if (texts.some(hasRussianLetters)) fails.push(FAIL.russian);
  if (texts.some(tripled)) fails.push(FAIL.typo);
  if (texts.some((t) => MARKUP.test(t))) fails.push(FAIL.markup);
  if (texts.some((t) => SLIDE_REF.test(t))) fails.push(FAIL.slideRef);
  if (duplicateWritten(q, accepted)) fails.push(FAIL.duplicate);
  return { pass: fails.length === 0, fails, slides: fixedSlides };
}
