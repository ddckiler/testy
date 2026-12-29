import type { Llm, LlmRequest, LlmResult } from "@/lib/llm/client";

/** Різні «слова» з різними першими 5 літерами — щоб перевірка повторів їх розрізняла. */
const C = "бвгджзклмнпрстфхцчшщ";
const V = "аеиоу";
export function token(n: number): string {
  const d = [n % 20, Math.floor(n / 20) % 5, Math.floor(n / 100) % 20, Math.floor(n / 2000) % 5, Math.floor(n / 10000) % 20];
  return `${C[d[0]]}${V[d[1]]}${C[d[2]]}${V[d[3]]}${C[d[4]]}ок`;
}

export type Kind = "choice" | "written" | "verify" | "proofread";
export const kindOf = (req: LlmRequest): Kind => {
  const props = (req.schema as { properties: { questions?: { items: { required: string[] } } } }).properties;
  if (!props.questions) return "proofread";
  const items = props.questions.items.required;
  return items.includes("distractors") ? "choice" : items.includes("reference_answer") ? "written" : "verify";
};
export const countOf = (req: LlmRequest) => {
  const props = (req.schema as { properties: { questions?: { minItems: number }; lines?: { minItems: number } } }).properties;
  return (props.questions ?? props.lines)!.minItems;
};
/** Рядки, які коректор отримав, у тому самому порядку. */
export const proofreadLines = (req: LlmRequest) => [...req.user.matchAll(/^\d+\. (.*)$/gm)].map((m) => m[1]);

/** Речення слайдів із промпту — з них беремо справжні цитати. */
export function sentencesOf(req: LlmRequest): string[] {
  return [...req.user.matchAll(/\[Слайд \d+\] (.*)/g)].flatMap((m) => m[1].replace(/ \(нотатки вчителя:.*\)$/, "").split(/(?<=[.!?])\s+/)).filter((s) => s.length > 20);
}

let counter = 0;
export function goodChoice(req: LlmRequest) {
  const sentences = sentencesOf(req);
  const n = counter++;
  return {
    slides: [Number(req.user.match(/\[Слайд (\d+)\]/)?.[1] ?? 1)],
    quote: sentences[n % sentences.length],
    question: `${token(n)} ${token(n + 1000)} ${token(n + 2000)}?`,
    answer: `${token(n + 3000)} ${token(n + 4000)}`,
    distractors: [`${token(n + 5000)} ${token(n + 6000)}`, `${token(n + 7000)} ${token(n + 8000)}`, `${token(n + 9000)} ${token(n + 9500)}`],
    explanation: "Пояснення.",
  };
}
export function goodWritten(req: LlmRequest) {
  const sentences = sentencesOf(req);
  const n = counter++;
  return { slides: [1], quote: sentences[n % sentences.length], question: `${token(n)} ${token(n + 1500)} ${token(n + 2500)}?`, reference_answer: "Зразок.", criteria: [{ text: "Перший факт", points: 1 }, { text: "Другий факт", points: 1 }] };
}

/** Перевірка: у першому варіанті «correct», якщо показали правильний першим, — але порядок знає лише генератор, тож рахуємо за текстом. */
export type Script = Partial<Record<Kind, (req: LlmRequest, call: number) => unknown>>;

export function fakeLlm(script: Script = {}) {
  const calls: { kind: Kind; req: LlmRequest }[] = [];
  const llm: Llm = {
    async chatJson<T>(req: LlmRequest): Promise<LlmResult<T>> {
      const kind = kindOf(req);
      calls.push({ kind, req });
      const k = countOf(req);
      const custom = script[kind]?.(req, calls.filter((c) => c.kind === kind).length);
      let data: unknown = custom;
      if (data === undefined) {
        if (kind === "choice") data = { questions: Array.from({ length: k }, () => goodChoice(req)) };
        else if (kind === "written") data = { questions: Array.from({ length: k }, () => goodWritten(req)) };
        else if (kind === "proofread") data = { lines: proofreadLines(req) };
        else data = verifyAllGood(req);
      }
      return { data: data as T, raw: JSON.stringify(data), ms: 1, outTokens: 1 };
    },
  };
  return { llm, calls };
}

/** Правильна відповідь у фальшивих питаннях має основу token(n+3000): шукаємо її серед варіантів. */
export function verifyAllGood(req: LlmRequest, mark: (opts: string[]) => boolean[] = defaultMark) {
  const blocks = req.user.split(/\n(?=\d+\. )/).filter((b) => /^\d+\. /.test(b));
  return { questions: blocks.map((b) => ({ options: markOptions(b, mark), ambiguous: false, language_ok: true })) };
}
function markOptions(block: string, mark: (opts: string[]) => boolean[]) {
  const opts = [...block.matchAll(/^\s+[АБВГ]\) (.*)$/gm)].map((m) => m[1]);
  return mark(opts).map((correct, j) => ({ label: "АБВГ"[j], correct, true_by_slides: correct }));
}
export const answerTexts = new Set<string>();
function defaultMark(opts: string[]): boolean[] {
  return opts.map((o) => answerTexts.has(o));
}
