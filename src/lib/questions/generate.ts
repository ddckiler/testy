import type { Llm } from "@/lib/llm/client";
import type { LangCheck } from "@/lib/text/spell";
import { normalizeForMatch } from "@/lib/text/normalize";
import { seededRng, shuffle } from "@/lib/variants/rng";

import { chunkSlides, distribute } from "./chunks";
import { LEVELS, type BankTargets, type Level } from "./levels";
import { choicePrompt, proofreadPrompt, SYSTEM_GENERATE, SYSTEM_PROOFREAD, SYSTEM_VERIFY, verifyPrompt, writtenPrompt, type PromptSlide } from "./prompts";
import { choiceSchema, OPTION_LABELS, proofreadSchema, verifySchema, writtenSchema } from "./schemas";
import type { AcceptedChoice, AcceptedWritten, DraftChoice, DraftWritten } from "./types";
import { duplicateChoice, duplicateWritten, FAIL, keepsMeaning, validateChoice, validateWritten } from "./validate";

export type Rejected = { kind: "choice" | "written"; level: Level; draft: unknown; fails: string[] };
export type BankResult = { choice: AcceptedChoice[]; written: AcceptedWritten[]; rejected: Rejected[]; shortfall: number; calls: number };

/** Перша спроба і ще дві: далі питання просто не буде, а вчитель побачить «склалося X з Y». */
export const MAX_TRIES = 3;

/** Скільки груп слайдів складати одночасно: llama-server запущено на 2 потоки (`-np 2` у scripts/dev.ts і src/desktop/main.ts). */
export const WORKERS = 2;

/**
 * Скільки чернеток просити, коли треба `need`: удвічі більше й ще одну. Чернетка без
 * роздумів дешева (~300 токенів), а суворі перевірки відсіюють більшість — щоб було з чого вибирати.
 */
export const overAsk = (need: number) => Math.min(MAX_ASK, 2 * need + 1);

/** Чернеток за один запит і питань на одну самоперевірку — щоб запит із роздумами й відповіддю вміщався в 8192 токени потоку. */
export const MAX_ASK = 8;
export const VERIFY_BATCH = 6;
/** Рядків на один запит коректора (питання й 4 варіанти — 5 рядків). */
const PROOF_BATCH = 30;
/** Токенів на чернетку з варіантами: 250–350 (записи 18.10), з запасом; роздуми самоперевірки — до ~2500. */
const DRAFT_TOKENS = 400;
/** Письмових за один запит: одне зі зразком і критеріями — 320–370 токенів (записи), три вміщаються в типові 2048. */
const WRITTEN_ASK = 3;
const THINK_TOKENS = 3000;

const VERIFY = {
  ambiguous: "самоперевірка: питання неоднозначне",
  count: (n: number) => `самоперевірка: правильних варіантів ${n}`,
  other: "самоперевірка: правильний інший варіант",
  trueDistractor: "самоперевірка: неправильний варіант правдивий за слайдами",
  language: "самоперевірка: помилки в мові",
  silent: "самоперевірка не відповіла",
  incomplete: "самоперевірка: неповна або некоректна перевірка варіантів",
  unsupported: "самоперевірка: правильну відповідь не підтверджено слайдами",
} as const;
const CROSS_DUPLICATE = "повтор питання з іншої групи слайдів";

/**
 * Друга думка моделі: показуємо питання без позначки правильної відповіді,
 * варіанти в іншому порядку, і питаємо про КОЖЕН варіант, чи він відповідає
 * на питання і чи правдивий за слайдами, а ще — чи грамотна мова. Проходить
 * лише питання з одним правильним (нашим) варіантом і хибними рештою
 * (проба 18.10: без цього 7 з 33 питань мали «неправильний» варіант, що теж правда).
 */
async function selfCheck(llm: Llm, title: string, slides: PromptSlide[], qs: DraftChoice[]): Promise<(string | null)[]> {
  if (!qs.length) return [];
  if (qs.length > VERIFY_BATCH) return [...(await selfCheck(llm, title, slides, qs.slice(0, VERIFY_BATCH))), ...(await selfCheck(llm, title, slides, qs.slice(VERIFY_BATCH)))];
  const orders = qs.map((q) => shuffle([0, 1, 2, 3], seededRng(q.question)));
  const items = qs.map((q, i) => {
    const all = [q.answer, ...q.distractors];
    return { question: q.question, options: orders[i].map((j) => all[j]) };
  });
  const r = await llm.chatJson<{ questions: { options: { label: string; correct: boolean; true_by_slides: boolean }[]; ambiguous: boolean; language_ok: boolean }[] }>({
    system: SYSTEM_VERIFY,
    user: verifyPrompt(title, slides, items),
    schema: verifySchema(qs.length),
    temperature: 0,
    // З роздумами: без них модель не бачить, що «неправильний» варіант правдивий за слайдами (проба 20.10).
    maxTokens: THINK_TOKENS + 250 * qs.length,
    thinking: "on",
  });
  if (!Array.isArray(r.data?.questions) || r.data.questions.length !== qs.length) return qs.map(() => VERIFY.silent);
  return qs.map((_, i) => {
    const v = r.data?.questions?.[i];
    if (!v) return VERIFY.silent;
    if (typeof v.ambiguous !== "boolean" || typeof v.language_ok !== "boolean" || !Array.isArray(v.options) || v.options.length !== 4 || new Set(v.options.map((o) => o?.label)).size !== 4 || v.options.some((o) => !o || !OPTION_LABELS.includes(o.label as typeof OPTION_LABELS[number]) || typeof o.correct !== "boolean" || typeof o.true_by_slides !== "boolean")) return VERIFY.incomplete;
    if (v.ambiguous) return VERIFY.ambiguous;
    if (v.language_ok === false) return VERIFY.language;
    const options = OPTION_LABELS.map((label) => v.options.find((o) => o.label === label)!);
    const trues = options.map((o, j) => (o.correct ? j : -1)).filter((j) => j >= 0);
    if (trues.length !== 1) return VERIFY.count(trues.length);
    if (orders[i][trues[0]] !== 0) return VERIFY.other;
    if (!options[trues[0]].true_by_slides) return VERIFY.unsupported;
    // Жоден неправильний варіант не може бути правдою за слайдами — інакше учень, що знає тему, засумнівається.
    return options.some((o, j) => orders[i][j] !== 0 && o.true_by_slides) ? VERIFY.trueDistractor : null;
  });
}

type ChunkBank = { choice: AcceptedChoice[]; written: AcceptedWritten[]; rejected: Rejected[] };

/**
 * Питання однієї групи слайдів. Група бачить лише свої питання: тоді запити
 * до ШІ не залежать від того, яка група скінчилася раніше, і записані зразки
 * збігаються за будь-якого порядку. За спробу — чернетки всіх рівнів, яким
 * ще бракує, і одна самоперевірка на всі; повтор бачить відкинуте з причиною.
 */
async function chunkBank(llm: Llm, title: string, chunk: PromptSlide[], need: number[], needWritten: number, accepted: () => void, lang?: LangCheck): Promise<ChunkBank> {
  const out: ChunkBank = { choice: [], written: [], rejected: [] };
  const left = [...need];
  const rejectedHere: Record<Level, { question: string; reason: string }[]> = { 1: [], 2: [], 3: [] };
  const reject = (q: DraftChoice, level: Level, fails: string[]) => {
    out.rejected.push({ kind: "choice", level, draft: q, fails });
    rejectedHere[level].push({ question: q.question, reason: fails[0] });
  };
  for (let attempt = 0; attempt < MAX_TRIES && left.some((n) => n > 0); attempt++) {
    const passed: (DraftChoice & { level: Level })[] = [];
    for (const level of LEVELS) {
      if (left[level - 1] <= 0) continue;
      // З запасом: майже половину чернеток відсіюють перевірки (оцінка 18.10), а повторний запит дорожчий.
      const ask = Math.min(MAX_ASK, overAsk(left[level - 1]));
      const known = [...out.choice, ...passed];
      const r = await llm.chatJson<{ questions: DraftChoice[] }>({
        system: SYSTEM_GENERATE,
        user: choicePrompt(title, chunk, level, ask, known.map((q) => q.question), rejectedHere[level]),
        schema: choiceSchema(ask),
        temperature: 0.3,
        maxTokens: Math.max(2048, DRAFT_TOKENS * ask),
        thinking: "off",
      });
      for (const draft of r.data?.questions ?? []) {
        const check = validateChoice(draft, chunk, [...out.choice, ...passed]);
        if (check.pass) passed.push({ ...draft, slides: check.slides, level });
        else reject(draft, level, check.fails);
      }
    }
    let ready = passed;
    if (lang) {
      const res = await fixLanguage(lang, passed.map((q) => [q.question, q.answer, ...q.distractors]));
      ready = [];
      passed.forEach((q, i) => {
        const r = res[i];
        if ("reason" in r) return reject(q, q.level, [r.reason]);
        const [question, answer, ...distractors] = r.lines;
        const next = { ...q, question, answer, distractors };
        const check = r.changed ? validateChoice(next, chunk, [...out.choice, ...ready]) : null;
        if (check && !check.pass) return reject(q, q.level, check.fails);
        ready.push(next);
      });
    }
    const verdicts = await selfCheck(llm, title, chunk, ready);
    ready.forEach((q, i) => {
      if (verdicts[i]) reject(q, q.level, [verdicts[i]!]);
      else if (left[q.level - 1] > 0) {
        out.choice.push(q);
        left[q.level - 1]--;
        accepted();
      }
    });
  }
  // По WRITTEN_ASK за запит; на нестачу — ті самі MAX_TRIES спроб, що й раніше.
  const writtenTries = MAX_TRIES + Math.ceil(needWritten / WRITTEN_ASK) - 1;
  for (let attempt = 0; attempt < writtenTries && needWritten > 0; attempt++) {
    const ask = Math.min(WRITTEN_ASK, needWritten);
    const r = await llm.chatJson<{ questions: DraftWritten[] }>({ system: SYSTEM_GENERATE, user: writtenPrompt(title, chunk, ask, out.written.map((q) => q.question)), schema: writtenSchema(ask), temperature: 0.3, thinking: "off" });
    const valid: AcceptedWritten[] = [];
    for (const draft of r.data?.questions ?? []) {
      const check = validateWritten(draft, chunk, [...out.written, ...valid]);
      if (check.pass) valid.push({ ...draft, slides: check.slides, level: 2 });
      else out.rejected.push({ kind: "written", level: 2, draft, fails: check.fails });
    }
    let ready = valid;
    if (lang) {
      const res = await fixLanguage(lang, valid.map((q) => [q.question, q.reference_answer, ...q.criteria.map((c) => c.text)]));
      ready = [];
      valid.forEach((q, i) => {
        const r = res[i];
        if ("reason" in r) return void out.rejected.push({ kind: "written", level: 2, draft: q, fails: [r.reason] });
        const [question, reference_answer, ...criteria] = r.lines;
        const next = { ...q, question, reference_answer, criteria: q.criteria.map((c, j) => ({ ...c, text: criteria[j] })) };
        const check = r.changed ? validateWritten(next, chunk, [...out.written, ...ready]) : null;
        if (check && !check.pass) return void out.rejected.push({ kind: "written", level: 2, draft: q, fails: check.fails });
        ready.push(next);
      });
    }
    for (const q of ready) {
      if (needWritten <= 0) break;
      out.written.push(q);
      needWritten--;
      accepted();
    }
  }
  await proofread(llm, title, chunk, out, lang);
  return out;
}

/**
 * Мова офлайн: чернетку, у якій перевірка правопису знайшла слово, якого немає в
 * словнику, відкидаємо — повтор дасть іншу. Виправляємо лише назви й терміни зі слайдів,
 * написані з помилкою («Посполітій» → «Посполитій»): коректор-ШІ з підказкою брав перше
 * слово, яке пропонує словник, навіть безглузде («сахар» → «Савар», проба 20.10).
 */
async function fixLanguage(lang: LangCheck, drafts: string[][]): Promise<({ lines: string[]; changed: boolean } | { reason: string })[]> {
  return Promise.all(
    drafts.map(async (lines) => {
      const next: string[] = [];
      for (const line of lines) {
        const issues = await lang.issues(line);
        const fixed = issues.every((x) => x.fix) ? issues.reduce((l, x) => l.split(x.fragment).join(x.fix), line) : line;
        const left = fixed === line ? issues : await lang.issues(fixed);
        if (left.length) return { reason: `${FAIL.spelling}: «${left[0].fragment}»` };
        next.push(fixed);
      }
      return { lines: next, changed: next.some((l, i) => l !== lines[i]) };
    }),
  );
}

/**
 * Коректор: виправити лише мову в прийнятих питаннях групи (проба 18.10: «мав
 * Берестецька битва», «Її керував» — самоперевірка такого не бачить). Виправлення
 * беремо, лише якщо зміст той самий (keepsMeaning) і питання далі проходить перевірки коду,
 * а з перевіркою мови — ще й якщо коректор не вніс слова, якого немає в словнику.
 */
async function proofread(llm: Llm, title: string, chunk: PromptSlide[], bank: ChunkBank, lang?: LangCheck): Promise<void> {
  const texts = [...bank.choice.flatMap((q) => [q.question, q.answer, ...q.distractors]), ...bank.written.flatMap((q) => [q.question, q.reference_answer, ...q.criteria.map((c) => c.text)])];
  const fixed: string[] = [];
  for (let i = 0; i < texts.length; i += PROOF_BATCH) {
    const part = texts.slice(i, i + PROOF_BATCH);
    const r = await llm.chatJson<{ lines: string[] }>({ system: SYSTEM_PROOFREAD, user: proofreadPrompt(part), schema: proofreadSchema(part.length), temperature: 0, maxTokens: 200 + Math.ceil(part.join(" ").length / 2), thinking: "off" });
    for (const [j, t] of part.entries()) {
      const f = r.data?.lines?.[j]?.trim();
      fixed.push(f && f !== t && keepsMeaning(t, f) && !(lang && (await lang.issues(f)).length) ? f : t);
    }
  }
  let k = 0;
  const original = bank.choice;
  bank.choice = bank.choice.map((q, i, all) => {
    const next = { ...q, question: fixed[k++], answer: fixed[k++], distractors: q.distractors.map(() => fixed[k++]) };
    return validateChoice(next, chunk, all.filter((_, j) => j !== i)).pass ? next : q;
  });
  bank.written = bank.written.map((q, i, all) => {
    const next = { ...q, question: fixed[k++], reference_answer: fixed[k++], criteria: q.criteria.map((c) => ({ ...c, text: fixed[k++] })) };
    return validateWritten(next, chunk, all.filter((_, j) => j !== i)).pass ? next : q;
  });
  // Схожість слів не гарантує, що виправлений варіант усе ще хибний.
  // Розділові знаки не потребують нового запиту; змінені слова — потребують.
  const changed = bank.choice.flatMap((q, i) => [q.answer, ...q.distractors].some((text, j) => normalizeForMatch(text) !== normalizeForMatch([original[i].answer, ...original[i].distractors][j])) ? [{ q, i }] : []);
  const verdicts = await selfCheck(llm, title, chunk, changed.map((x) => x.q));
  changed.forEach(({ i }, j) => { if (verdicts[j]) bank.choice[i] = original[i]; });
}

/** Роздає групи `workers` виконавцям по черзі; результати — в порядку груп, хоч би хто скінчив першим. */
async function pool<T, R>(items: T[], workers: number, run: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(workers, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await run(items[i], i);
      }
    }),
  );
  return out;
}

/**
 * Банк питань з презентації. Слайди ділимо на групи,
 * ціль кожного рівня — між групами за обсягом тексту; групи складаються
 * незалежно, по `workers` одночасно (див. chunkBank). Наприкінці зводимо в
 * порядку груп і відкидаємо повтори між групами. `lang` — перевірка мови офлайн.
 */
export async function generateBank(
  input: { title: string; slides: PromptSlide[]; targets: BankTargets },
  llm: Llm,
  onProgress?: (done: number, total: number) => void,
  workers = WORKERS,
  lang?: LangCheck,
): Promise<BankResult> {
  const chunks = chunkSlides(input.slides);
  const weights = chunks.map((c) => c.reduce((s, x) => s + x.text.length, 0));
  const perLevel = input.targets.choice.map((t) => distribute(t, weights));
  const perWritten = distribute(input.targets.written, weights);
  const total = input.targets.choice.reduce((a, b) => a + b, 0) + input.targets.written;

  let calls = 0, done = 0, failure: unknown;
  // Модель не відповіла в одній групі — решта груп більше її не питає: тест і так позначать «не склався».
  const call: Llm = { chatJson: (req) => (failure ? Promise.reject(failure) : (calls++, llm.chatJson(req))) };
  const banks = await pool(chunks, workers, (chunk, ci) =>
    chunkBank(call, input.title, chunk, perLevel.map((p) => p[ci]), perWritten[ci], () => onProgress?.(++done, total), lang).catch((err: unknown) => {
      failure ??= err;
      throw err;
    }),
  );

  const out: BankResult = { choice: [], written: [], rejected: [], shortfall: 0, calls };
  for (const b of banks) {
    out.rejected.push(...b.rejected);
    for (const q of b.choice) {
      if (duplicateChoice(q, out.choice)) out.rejected.push({ kind: "choice", level: q.level, draft: q, fails: [CROSS_DUPLICATE] });
      else out.choice.push(q);
    }
    for (const q of b.written) {
      if (duplicateWritten(q, out.written)) out.rejected.push({ kind: "written", level: q.level, draft: q, fails: [CROSS_DUPLICATE] });
      else out.written.push(q);
    }
  }
  out.shortfall = total - out.choice.length - out.written.length;
  return out;
}
