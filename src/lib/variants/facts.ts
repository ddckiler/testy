import { normalizeForMatch, stemSimilarity, stemUk } from "@/lib/text/normalize";

type FactQ = { id: string; type: string; quote: string; answer: string };
type TopicQ = { id: string; type: string; text: string; answer: string };

/** Коротша цитата — уже не ознака того самого факту (так само, як у findQuote). */
const MIN_QUOTE = 15;
const SAME_ANSWER = 0.7;
/**
 * Той самий зміст іншими словами. Заміри на трьох різних банках питань: «Який механізм захищає матеріали клієнтів, які підписали NDA…» і «Як система
 * забезпечує захист … угоду про нерозголошення (NDA)?» — 0,26; найнижча справжня пара, яку
 * не ловлять цитата й відповідь, — 0,20 (обидва питання про статус QA «Помилка»).
 */
const SAME_TOPIC = 0.2;

/** Слова-питання й службові — однакові майже в усіх питаннях, зміст не несуть. */
const STOP = new Set(["який", "яка", "які", "яке", "якого", "якій", "яким", "якими", "чому", "коли", "якщо", "щоб", "після", "перед", "через", "також", "цього", "цьому", "може", "можна", "бути", "буде", "його", "вона", "вони", "тому", "згідно", "слайді", "слайда", "скільки", "відбувається", "відбуваються", "відбуватися", "відбулася", "відбулися", "відбувся"].map(stemUk));

// Відмінки ловить stemUk, а синоніми — ні: у справжньому банку «комфортне
// положення» та «зручне положення» пропускали той самий факт двічі.
const SYNONYMS = new Map([[stemUk("комфортний"), stemUk("зручний")]]);

const topicWords = (q: TopicQ) =>
  normalizeForMatch(`${q.text} ${q.type === "choice" ? q.answer : ""}`)
    .split(" ")
    .filter((w) => w.length > 2)
    .map(stemUk)
    .map((w) => SYNONYMS.get(w) ?? w)
    .filter((w) => !STOP.has(w));

/**
 * Схожість змісту питань у банку: косинус векторів основ слів, де спільне рідкісне слово
 * («NDA», «крохмаль») важить більше за загальне для всієї презентації («система», «фотосинтез»).
 */
export function topicSimilarity(questions: TopicQ[]): (i: number, j: number) => number {
  const docs = questions.map(topicWords);
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  const vectors = docs.map((d) => {
    const v = new Map<string, number>();
    for (const w of d) v.set(w, (v.get(w) ?? 0) + Math.log(1 + docs.length / df.get(w)!));
    return v;
  });
  const norms = vectors.map((v) => Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0)));
  return (i, j) => {
    if (!norms[i] || !norms[j]) return 0;
    let dot = 0;
    for (const [w, x] of vectors[i]) dot += x * (vectors[j].get(w) ?? 0);
    return dot / (norms[i] * norms[j]);
  };
}

const longWords = (s: string) => normalizeForMatch(s).split(" ").filter((w) => w.length > 2).length;

/**
 * Ключ факту для кожного питання: однаковий у питань з тією самою цитатою (чи
 * однією всередині іншої) або з тією самою правильною відповіддю. Два такі
 * питання в одному тесті — це повтор, а варіанти одного підказують відповідь
 * на інше (оцінка 18.10: 8 таких груп на 53 питання, яких не впіймала перевірка повторів).
 */
export function factKeys(questions: FactQ[]): Map<string, string> {
  const parent = new Map(questions.map((q) => [q.id, q.id]));
  const root = (id: string): string => {
    while (parent.get(id) !== id) id = parent.get(id)!;
    return id;
  };
  const quotes = questions.map((q) => normalizeForMatch(q.quote));
  const answerable = questions.map((q) => q.type === "choice" && longWords(q.answer) >= 3);
  for (let i = 0; i < questions.length; i++)
    for (let j = i + 1; j < questions.length; j++) {
      const [a, b] = [quotes[i], quotes[j]];
      const sameQuote = a.length >= MIN_QUOTE && b.length >= MIN_QUOTE && (a.includes(b) || b.includes(a));
      const sameAnswer = answerable[i] && answerable[j] && stemSimilarity(questions[i].answer, questions[j].answer) >= SAME_ANSWER;
      if (sameQuote || sameAnswer) parent.set(root(questions[i].id), root(questions[j].id));
    }
  return new Map(questions.map((q) => [q.id, root(q.id)]));
}

/**
 * Питання, схожі змістом на кожне: той самий зміст іншими словами чи підказка
 * відповіді в тексті іншого питання. Це пари, а не групи, як у factKeys: схожість не
 * переходить далі (A схоже на B, B на C, а A на C — ні), і ланцюжок склеїв би пів банку
 * (на Фотосинтезі — 15 різних питань з 31), а учні отримували б майже однакові варіанти.
 */
export function nearDuplicates(questions: TopicQ[]): Map<string, string[]> {
  const topic = topicSimilarity(questions);
  const near = new Map(questions.map((q) => [q.id, [] as string[]]));
  for (let i = 0; i < questions.length; i++)
    for (let j = i + 1; j < questions.length; j++)
      if (topic(i, j) >= SAME_TOPIC) {
        near.get(questions[i].id)!.push(questions[j].id);
        near.get(questions[j].id)!.push(questions[i].id);
      }
  return near;
}
