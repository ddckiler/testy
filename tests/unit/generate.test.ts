import { beforeEach, describe, expect, test } from "vitest";

import { fixtureKey, type Llm, type LlmRequest } from "@/lib/llm/client";
import { chunkSlides, distribute } from "@/lib/questions/chunks";
import { generateBank, MAX_ASK, MAX_TRIES, overAsk, VERIFY_BATCH } from "@/lib/questions/generate";
import { keepsMeaning } from "@/lib/questions/validate";
import type { LangCheck } from "@/lib/text/spell";

import { answerTexts, countOf, fakeLlm, goodChoice, proofreadLines, sentencesOf, token, verifyAllGood } from "../helpers/fake-llm";

const text = (n: number) => `Слайд номер ${n}. Перше речення цього слайда про явище ${n} довге. Друге речення слайда ${n} теж досить довге. Третє речення про подію ${n} у природі.`;
const slides = Array.from({ length: 12 }, (_, i) => ({ n: i + 2, text: text(i + 2), notes: "" }));
const targets = { choice: [5, 8, 3] as [number, number, number], written: 2 };

// Фальшивий генератор записує правильні відповіді, щоб фальшива самоперевірка їх упізнала.
function remember<T extends { questions: { answer?: string }[] }>(data: T): T {
  for (const q of data.questions) if (q.answer) answerTexts.add(q.answer);
  return data;
}

beforeEach(() => answerTexts.clear());

describe("chunks", () => {
  test("chunkSlides keeps under 1800 chars and 5 slides", () => {
    const chunks = chunkSlides(slides);
    expect(chunks.every((c) => c.length <= 5 && c.reduce((s, x) => s + x.text.length, 0) <= 1800)).toBe(true);
    expect(chunks.flat()).toHaveLength(12);
  });
  test("distribute sums to target", () => {
    expect(distribute(8, [100, 100, 50])).toEqual([3, 3, 2]);
    expect(distribute(5, [0, 0])).toEqual([3, 2]);
  });
});

describe("generateBank", () => {
  test("generateBank asks exact count per chunk and level and fills the bank", async () => {
    const { llm, calls } = fakeLlm({ choice: (req) => remember({ questions: Array.from({ length: (req.schema as never as { properties: { questions: { minItems: number } } }).properties.questions.minItems }, () => goodChoice(req)) }) });
    const progress: number[] = [];
    const r = await generateBank({ title: "Т", slides, targets }, llm, (done) => progress.push(done));
    expect(r.choice).toHaveLength(16);
    expect(r.written).toHaveLength(2);
    expect(r.shortfall).toBe(0);
    for (const level of [1, 2, 3] as const) expect(r.choice.filter((q) => q.level === level)).toHaveLength(targets.choice[level - 1]);
    // Перший запит кожної групи й рівня просить overAsk від частки цієї групи (повтори цитат можуть дати ще спробу).
    const weights = chunkSlides(slides).map((c) => c.reduce((s, x) => s + x.text.length, 0));
    const firstAsks = new Map<string, number>();
    for (const c of calls.filter((x) => x.kind === "choice")) {
      const key = `${c.req.user.match(/\[Слайд (\d+)\]/)![1]} ${c.req.user.match(/Рівень (\d)/)![1]}`;
      if (!firstAsks.has(key)) firstAsks.set(key, countOf(c.req));
    }
    const expected = new Map<string, number>();
    chunkSlides(slides).forEach((chunk, ci) => targets.choice.forEach((t, li) => { const need = distribute(t, weights)[ci]; if (need > 0) expected.set(`${chunk[0].n} ${li + 1}`, overAsk(need)); }));
    expect(firstAsks).toEqual(expected);
    expect(progress.at(-1)).toBe(18);
  });

  test("generateBank retries twice then reports shortfall", async () => {
    const { llm, calls } = fakeLlm({
      choice: (req) => remember({ questions: Array.from({ length: (req.schema as never as { properties: { questions: { minItems: number } } }).properties.questions.minItems }, () => ({ ...goodChoice(req), ...(req.user.includes("Рівень 3") ? { quote: "Цитати з такими словами на слайдах немає зовсім" } : {}) })) }),
    });
    const r = await generateBank({ title: "Т", slides, targets }, llm);
    expect(r.choice.filter((q) => q.level === 3)).toHaveLength(0);
    expect(r.shortfall).toBe(3);
    const level3Calls = calls.filter((c) => c.kind === "choice" && c.req.user.includes("Рівень 3"));
    const level3Chunks = distribute(3, chunkSlides(slides).map((c) => c.reduce((s, x) => s + x.text.length, 0))).filter((x) => x > 0).length;
    expect(level3Calls).toHaveLength(level3Chunks * MAX_TRIES);
    expect(r.rejected.filter((x) => x.level === 3).every((x) => x.fails.includes("цитати немає на слайдах"))).toBe(true);
  });

  test("self-check rejects a question with two correct options", async () => {
    const { llm } = fakeLlm({
      choice: (req) => remember({ questions: Array.from({ length: (req.schema as never as { properties: { questions: { minItems: number } } }).properties.questions.minItems }, () => goodChoice(req)) }),
      verify: (req, n) => (n === 1 ? verifyAllGood(req, (opts) => opts.map((_, j) => j < 2)) : undefined),
    });
    const r = await generateBank({ title: "Т", slides, targets: { choice: [3, 0, 0], written: 0 } }, llm);
    expect(r.rejected.some((x) => x.fails[0] === "самоперевірка: правильних варіантів 2")).toBe(true);
    expect(r.choice).toHaveLength(3);
  });

  test("rejected drafts never reach accepted and duplicates are rejected", async () => {
    // Те саме питання (з цитатою своєї групи) першим у кожній відповіді й ще раз третім: повтор і в групі, і між групами.
    const same = "Яке те саме питання ставлять у кожній групі слайдів?";
    const { llm } = fakeLlm({
      choice: (req) => {
        const k = (req.schema as never as { properties: { questions: { minItems: number } } }).properties.questions.minItems;
        const qs = Array.from({ length: k }, () => goodChoice(req));
        const first = { ...qs[0], question: same };
        return remember({ questions: qs.map((q, i) => (i === 0 || i === 2 ? first : i === 1 ? { ...q, distractors: ["Ёлка зелена", q.distractors[1], q.distractors[2]] } : q)) });
      },
    });
    expect(chunkSlides(slides).length).toBeGreaterThan(1);
    const r = await generateBank({ title: "Т", slides, targets: { choice: [9, 0, 0], written: 0 } }, llm);
    const accepted = new Set(r.choice.map((q) => q.question));
    expect(r.choice.filter((q) => q.question === same)).toHaveLength(1);
    expect(r.rejected.some((x) => x.fails.includes("російські літери"))).toBe(true);
    expect(r.rejected.some((x) => x.fails.includes("повтор питання"))).toBe(true);
    expect(r.rejected.some((x) => x.fails.includes("повтор питання з іншої групи слайдів"))).toBe(true);
    for (const x of r.rejected) expect(accepted.has((x.draft as { question: string }).question) && x.fails.includes("російські літери")).toBe(false);
  });
});

describe("retries learn from rejections", () => {
  test("overAsk asks for a margin of drafts", () => {
    expect([1, 2, 3, 6, 10].map(overAsk)).toEqual([3, 5, 7, 8, 8]);
  });

  test("retry prompt lists rejected drafts with the reason", async () => {
    const { llm, calls } = fakeLlm({
      choice: (req) => remember({ questions: Array.from({ length: (req.schema as never as { properties: { questions: { minItems: number } } }).properties.questions.minItems }, () => ({ ...goodChoice(req), quote: "Цитати з такими словами на слайдах немає зовсім" })) }),
    });
    await generateBank({ title: "Т", slides: slides.slice(0, 3), targets: { choice: [2, 0, 0], written: 0 } }, llm);
    const prompts = calls.filter((c) => c.kind === "choice").map((c) => c.req.user);
    expect(prompts[0]).not.toContain("Ці питання відкинуто");
    expect(prompts[1]).toContain("Ці питання відкинуто");
    expect(prompts[1]).toContain("(цитати немає на слайдах)");
  });
});

describe("strict self-check", () => {
  const one = { title: "Т", slides: slides.slice(0, 3), targets: { choice: [1, 0, 0] as [number, number, number], written: 0 } };
  test("a distractor that is true by the slides rejects the question", async () => {
    const { llm } = fakeLlm({
      choice: (req) => remember({ questions: Array.from({ length: (req.schema as never as { properties: { questions: { minItems: number } } }).properties.questions.minItems }, () => goodChoice(req)) }),
      verify: (req, n) => {
        const v = verifyAllGood(req);
        if (n === 1) v.questions.forEach((q) => q.options.forEach((o) => (o.true_by_slides = true)));
        return v;
      },
    });
    const r = await generateBank(one, llm);
    expect(r.rejected.some((x) => x.fails[0] === "самоперевірка: неправильний варіант правдивий за слайдами")).toBe(true);
    expect(r.choice).toHaveLength(1);
  });
  test("bad language rejects the question", async () => {
    const { llm } = fakeLlm({
      choice: (req) => remember({ questions: Array.from({ length: (req.schema as never as { properties: { questions: { minItems: number } } }).properties.questions.minItems }, () => goodChoice(req)) }),
      verify: (req, n) => ({ ...verifyAllGood(req), questions: verifyAllGood(req).questions.map((q) => ({ ...q, language_ok: n > 1 })) }),
    });
    const r = await generateBank(one, llm);
    expect(r.rejected.some((x) => x.fails[0] === "самоперевірка: помилки в мові")).toBe(true);
  });
});

describe("many written questions", () => {
  test("a dozen written questions on one group of slides are asked three at a time and all reach the bank", async () => {
    const { llm, calls } = fakeLlm();
    const r = await generateBank({ title: "Т", slides: slides.slice(0, 3), targets: { choice: [0, 0, 0], written: 12 } }, llm);
    const asks = calls.filter((c) => c.kind === "written").map((c) => countOf(c.req));
    // Одне письмове — 320–370 токенів (записи); 12 одним запитом не вмістились би в 2048 і обірвались би.
    expect(Math.max(...asks)).toBeLessThanOrEqual(3);
    expect(r.written).toHaveLength(12);
    expect(r.shortfall).toBe(0);
  });
});

describe("groups in parallel", () => {
  // Відповідь — лише від запиту (як записаний зразок), а не від порядку викликів.
  const pure = (delays: boolean) => {
    const h = (req: LlmRequest) => parseInt(fixtureKey(req).slice(0, 7), 16);
    const sentences = (req: LlmRequest) => sentencesOf(req);
    const { llm, calls } = fakeLlm({
      choice: (req) =>
        remember({
          questions: Array.from({ length: countOf(req) }, (_, i) => {
            const n = (h(req) + i * 7919) % 9000;
            return { slides: [Number(req.user.match(/\[Слайд (\d+)\]/)?.[1] ?? 1)], quote: sentences(req)[n % sentences(req).length], question: `${token(n)} ${token(n + 1000)} ${token(n + 2000)}?`, answer: `${token(n + 3000)} ${token(n + 4000)}`, distractors: [`${token(n + 5000)} ${token(n + 6000)}`, `${token(n + 7000)} ${token(n + 8000)}`, `${token(n + 9000)} ${token(n + 9500)}`], explanation: "Пояснення." };
          }),
        }),
      written: (req) => ({ questions: Array.from({ length: countOf(req) }, (_, i) => ({ slides: [1], quote: sentences(req)[i % sentences(req).length], question: `${token(h(req) % 9000 + i)} ${token(1500 + i)} ${token(2500 + i)}?`, reference_answer: "Зразок.", criteria: [{ text: "Перший факт", points: 1 }, { text: "Другий факт", points: 1 }] })) }),
    });
    const slow: Llm = { chatJson: async (req) => (delays && (await new Promise((r) => setTimeout(r, Math.random() * 5))), llm.chatJson(req)) };
    return { llm: slow, keys: () => calls.map((c) => fixtureKey(c.req)).sort() };
  };

  test("the bank and the requests do not depend on which group finishes first", async () => {
    const one = pure(false), two = pure(true), three = pure(true);
    const a = await generateBank({ title: "Т", slides, targets }, one.llm, undefined, 1);
    const b = await generateBank({ title: "Т", slides, targets }, two.llm, undefined, 2);
    const c = await generateBank({ title: "Т", slides, targets }, three.llm, undefined, 3);
    expect(chunkSlides(slides).length).toBeGreaterThan(1);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    expect(two.keys()).toEqual(one.keys());
    expect(three.keys()).toEqual(one.keys());
  });

  test("one self-check per group and attempt covers all levels", async () => {
    const { llm, calls } = fakeLlm({ choice: (req) => remember({ questions: Array.from({ length: countOf(req) }, () => goodChoice(req)) }) });
    await generateBank({ title: "Т", slides: slides.slice(0, 3), targets: { choice: [1, 1, 0], written: 0 } }, llm);
    // Одна група, усі чернетки проходять з першої спроби: два запити складання (по рівню), одна самоперевірка на всі шість чернеток і коректор для двох прийнятих.
    expect(calls.map((c) => `${c.kind} ${countOf(c.req)}`)).toEqual(["choice 3", "choice 3", "verify 6", "proofread 10"]);
  });

  test("after the model fails in one group, the other group stops asking it", async () => {
    let n = 0;
    const llm: Llm = {
      chatJson: async () => {
        const call = ++n;
        await new Promise((r) => setTimeout(r, call === 2 ? 5 : 20));
        if (call === 2) throw new Error("ШІ не відповідає");
        return { data: null, raw: "", ms: 1, outTokens: 1 };
      },
    };
    expect(chunkSlides(slides).length).toBeGreaterThan(1);
    await expect(generateBank({ title: "Т", slides, targets }, llm, undefined, 2)).rejects.toThrow("ШІ не відповідає");
    await new Promise((r) => setTimeout(r, 50));
    expect(n).toBe(2);
  });

  test("drafts and proofreading go without thinking, self-check with it; asks and self-checks stay small", async () => {
    const { llm, calls } = fakeLlm({ choice: (req) => remember({ questions: Array.from({ length: countOf(req) }, () => goodChoice(req)) }) });
    const r = await generateBank({ title: "Т", slides: slides.slice(0, 3), targets: { choice: [20, 20, 0], written: 1 } }, llm);
    expect(new Set(calls.map((c) => `${c.kind} ${c.req.thinking}`))).toEqual(new Set(["choice off", "written off", "verify on", "proofread off"]));
    expect(Math.max(...calls.filter((c) => c.kind === "choice").map((c) => countOf(c.req)))).toBe(MAX_ASK);
    expect(Math.max(...calls.filter((c) => c.kind === "verify").map((c) => countOf(c.req)))).toBeLessThanOrEqual(VERIFY_BATCH);
    expect(r.choice.length).toBeGreaterThan(MAX_ASK);
  });
});

describe("proofreading", () => {
  test("only fixes that keep the meaning are taken", async () => {
    const three = slides.slice(0, 3);
    const quotes = three.map((x) => x.text.split(/(?<=\.)\s+/)[1]);
    const drafts = [
      { question: "Як називають перехід води у твердий стан взимку?", answer: "Явище природи взимку" },
      { question: "Яка подія відбувається у природі восени щороку?", answer: "Подія в лісі вранці" },
      { question: "Що саме вивчають учні на цьому занятті?", answer: "Світло і воду разом" },
    ].map((d, i) => ({ slides: [three[i].n], quote: quotes[i], ...d, distractors: [0, 30, 60].map((o) => `${token(o + i)} ${token(o + i + 10)} ${token(o + i + 20)}`), explanation: "Пояснення." }));
    // Закінчення виправлено — беремо; «не» додано чи відповідь підмінено — лишаємо як було.
    const fixes: Record<string, string> = {
      [drafts[0].question]: "Як називають перехід води у твердий стан узимку?",
      [drafts[1].question]: "Яка подія не відбувається у природі восени щороку?",
      [drafts[2].answer]: "Зовсім інша відповідь тут",
    };
    const { llm } = fakeLlm({ choice: () => remember({ questions: drafts }), proofread: (req) => ({ lines: proofreadLines(req).map((l) => fixes[l] ?? l) }) });
    const r = await generateBank({ title: "Т", slides: three, targets: { choice: [3, 0, 0], written: 0 } }, llm);
    expect(r.choice.map((q) => q.question)).toEqual(["Як називають перехід води у твердий стан узимку?", drafts[1].question, drafts[2].question]);
    expect(r.choice[2].answer).toBe(drafts[2].answer);
  });

  test("keepsMeaning: endings may change, meaning may not", () => {
    expect(keepsMeaning("У кожному пункту є цитата клієнта.", "У кожному пункті є цитата клієнта.")).toBe(true);
    expect(keepsMeaning("Водяний пар", "Водяна пара")).toBe(true);
    expect(keepsMeaning("Без світла фотосинтез не відбувається.", "Без світла фотосинтез відбувається.")).toBe(false);
    expect(keepsMeaning("Шість молекул кисню", "Сім молекул кисню")).toBe(false);
    expect(keepsMeaning("Шість молекул кисню", "Дванадцять молекул кисню")).toBe(false);
    expect(keepsMeaning("20–25 °C", "20–30 °C")).toBe(false);
    expect(keepsMeaning("Лише вдень", "Вдень")).toBe(false);
    // Перевірка 20.10: «козацке» — виправлення беремо; «Берестецька» → «Берестейська» — інша назва, не беремо.
    expect(keepsMeaning("Він захопив козацке військо", "Він захопив козацьке військо")).toBe(true);
    expect(keepsMeaning("Король Яну Казимир уклав мир з гетьманом.", "Король Ян Казимир уклав мир з гетьманом.")).toBe(true);
    expect(keepsMeaning("Який наслідок мав Берестецька битва?", "Який наслідок мала Берестейська битва?")).toBe(false);
    expect(keepsMeaning("Що виділяється під час фотосинтезу? Кисень", "Що виділяється під час фотосинтезу? Вуглекислий газ")).toBe(false);
  });
});

describe("offline language check", () => {
  const three = slides.slice(0, 3);
  const one = { title: "Т", slides: three, targets: { choice: [3, 0, 0] as [number, number, number], written: 0 } };
  /** Фальшива перевірка мови: «Посполітій» — назва зі слайдів з помилкою (є виправлення), «сахар» — просто помилка. */
  const check: LangCheck = { issues: async (t) => [...(t.includes("Посполітій") ? [{ fragment: "Посполітій", fix: "Посполитій" }] : []), ...(t.includes("сахар") ? [{ fragment: "сахар" }] : [])] };
  // Перша чернетка кожної відповіді — з помилкою в неправильному варіанті.
  const withTypo = (word: string) => (req: LlmRequest) => remember({ questions: Array.from({ length: countOf(req) }, () => goodChoice(req)).map((q, i) => (i === 0 ? { ...q, distractors: [`${q.distractors[0]} ${word}`, q.distractors[1], q.distractors[2]] } : q)) });

  test("a slide name written with a mistake is fixed as on the slides, without asking the model", async () => {
    const { llm, calls } = fakeLlm({ choice: withTypo("у Речі Посполітій") });
    const r = await generateBank(one, llm, undefined, 2, check);
    // Жодного запиту до ШІ заради виправлення: складання, самоперевірка, а коректор — лише наприкінці.
    expect(calls.map((c) => c.kind)).toEqual(["choice", ...calls.slice(1, -1).map(() => "verify"), "proofread"]);
    expect(calls[1].req.user).toContain("у Речі Посполитій");
    expect(r.choice).toHaveLength(3);
    expect(r.choice.some((q) => q.distractors.some((d) => d.endsWith("у Речі Посполитій")))).toBe(true);
    expect(JSON.stringify(r.choice)).not.toContain("Посполітій");
  });

  test("a draft with any other misspelled word is rejected, and the retry sees the word", async () => {
    // Перша відповідь — уся з помилкою, друга — чиста.
    const allTypos = (req: LlmRequest) => remember({ questions: Array.from({ length: countOf(req) }, () => goodChoice(req)).map((q) => ({ ...q, distractors: [q.distractors[0], `${q.distractors[1]} сахар`, q.distractors[2]] })) });
    const { llm, calls } = fakeLlm({ choice: (req, n) => (n === 1 ? allTypos(req) : remember({ questions: Array.from({ length: countOf(req) }, () => goodChoice(req)) })) });
    const r = await generateBank(one, llm, undefined, 2, check);
    const asks = calls.filter((c) => c.kind === "choice");
    expect(r.rejected.filter((x) => x.fails[0] === "слово з помилкою: «сахар»")).toHaveLength(countOf(asks[0].req));
    expect(asks[1].req.user).toContain("(слово з помилкою: «сахар»)");
    expect(r.choice).toHaveLength(3);
    expect(JSON.stringify(r.choice)).not.toContain("сахар");
  });

  test("the proofreader may not bring in a misspelled word", async () => {
    const { llm } = fakeLlm({ choice: (req) => remember({ questions: Array.from({ length: countOf(req) }, () => goodChoice(req)) }), proofread: (req) => ({ lines: proofreadLines(req).map((l, i) => (i === 1 ? `${l.split(" ")[0]} сахар` : l)) }) });
    const r = await generateBank(one, llm, undefined, 2, check);
    expect(JSON.stringify(r.choice)).not.toContain("сахар");
  });
});
