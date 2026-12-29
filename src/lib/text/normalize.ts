/**
 * Нормалізація для порівняння текстів, а не для показу: ШІ переписує цитати
 * з іншими лапками, апострофами й тире, а формули — без нижніх індексів.
 * Обидві сторони порівняння проганяємо через ту саму функцію.
 */
export function normalizeForMatch(s: string): string {
  return String(s ?? "")
    .toLowerCase()
    .normalize("NFC")
    .replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080))
    .replace(/ґ/g, "г")
    .replace(/[ʼ’‘`´']/g, "'")
    .replace(/[«»„“”"]/g, " ")
    .replace(/[–—−]/g, "-")
    .replace(/→/g, "->")
    .replace(/[^\p{L}\p{N}'+\->=°%]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Літери, яких немає в українській абетці: ы э ъ ё. */
export function hasRussianLetters(s: string): boolean {
  return /[ыэъё]/i.test(s);
}

// Найчастіші закінчення іменників, прикметників і дієслів — від довших до коротших.
const ENDINGS = ["ями", "ами", "ові", "еві", "ого", "ому", "ими", "іми", "ій", "ою", "ею", "ом", "ем", "ам", "ям", "ах", "ях", "ів", "їв", "их", "іх", "ий", "ій", "ої", "ує", "ють", "ать", "ять", "ити", "ати", "ися", "ться", "а", "я", "у", "ю", "і", "и", "е", "о", "ї"];

/** Слово без закінчення (якщо лишається ≥3 літери): «Суботові» і «Суботів» — «субот», а «Посполітій» і «Посполитій» — різні. */
export function stripEnding(word: string): string {
  for (const e of ENDINGS) if (word.length - e.length >= 3 && word.endsWith(e)) return word.slice(0, word.length - e.length);
  return word;
}

/** Груба основа слова: без закінчення (якщо лишається ≥3 літери), не довша за 6 літер. */
export function stemUk(word: string): string {
  return stripEnding(word).slice(0, 6);
}

const words = (s: string, stem: boolean) =>
  new Set(normalizeForMatch(s).split(" ").filter((w) => w.length > 2).map((w) => (stem ? stemUk(w) : w)));

function jaccard(A: Set<string>, B: Set<string>): number {
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  const union = A.size + B.size - common;
  return union === 0 ? 0 : common / union;
}

/** Схожість за словами (Jaccard): 1 — ті самі слова, 0 — жодного спільного. */
export function similarity(a: string, b: string): number {
  return jaccard(words(a, false), words(b, false));
}

/**
 * Те саме, але за основами слів (stemUk): «реєстрові козаки» і «реєстрових
 * козаків», «йод» і «йоду» — одне й те саме. Грубо, але досить, щоб ловити
 * повтори й «неправильні» варіанти, що насправді правда.
 */
export function stemSimilarity(a: string, b: string): number {
  return jaccard(words(a, true), words(b, true));
}

/** Частка основ слів `part`, що є в `whole`: «Рослини поглинають вуглекислий газ» цілком міститься в реченні слайда. */
export function stemCoverage(part: string, whole: string): number {
  const P = words(part, true), W = words(whole, true);
  return P.size ? [...P].filter((x) => W.has(x)).length / P.size : 0;
}

/** Скільки літер треба змінити, щоб з одного рядка вийшов інший (відстань Левенштейна): «козацке» → «козацьке» — 1. */
export function editDistance(a: string, b: string): number {
  const A = normalizeForMatch(a), B = normalizeForMatch(b);
  let prev = Array.from({ length: B.length + 1 }, (_, j) => j);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[B.length];
}

const MIN_QUOTE = 15;

/**
 * Номери слайдів, на яких дослівно є цитата. Частини, розділені «…» чи «...»,
 * шукаються окремо (ШІ так скорочує довгі речення). Коротша за 15 знаків
 * цитата нічого не доводить — тоді порожньо.
 */
export function findQuote(quote: string, slides: { n: number; text: string }[]): number[] {
  if (normalizeForMatch(quote).length < MIN_QUOTE) return [];
  const parts = String(quote).split(/\.\.\.|…/).map(normalizeForMatch).filter(Boolean);
  // Частини через «…» не можуть бути крихтами: кожна ≥ 6 знаків, а найдовша ≥ 15.
  if (parts.some((p) => p.length < 6) || Math.max(...parts.map((p) => p.length)) < MIN_QUOTE) return [];
  return slides.filter((s) => {
    const text = normalizeForMatch(s.text);
    return parts.every((p) => text.includes(p));
  }).map((s) => s.n);
}

/** Слова латиницею (від 4 літер), яких немає у тексті слайдів: «wydarzenie» посеред українського питання. */
export function foreignWords(text: string, slidesText: string): string[] {
  const known = new Set(normalizeForMatch(slidesText).split(" "));
  return [...new Set((normalizeForMatch(text).match(/\b[a-z]{4,}\b/g) ?? []).filter((w) => !known.has(w)))];
}
