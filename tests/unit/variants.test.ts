import fc from "fast-check";
import { describe, expect, test } from "vitest";

import { bankTargets, pupilNeed, type Level } from "@/lib/questions/levels";
import { buildVariant, type BankQ } from "@/lib/variants/build";
import { factKeys, nearDuplicates } from "@/lib/variants/facts";

function makeBank(perLevel: [number, number, number], written = 0): BankQ[] {
  const bank: BankQ[] = [];
  perLevel.forEach((n, i) => {
    for (let k = 0; k < n; k++) bank.push({ id: `c${i + 1}-${k}`, type: "choice", level: (i + 1) as Level });
  });
  for (let k = 0; k < written; k++) bank.push({ id: `w-${k}`, type: "written", level: 2 });
  return bank;
}
const levelOf = (bank: BankQ[], id: string) => bank.find((q) => q.id === id)!.level;

describe("buildVariant", () => {
  const need = pupilNeed(15, 2, "medium");
  const targets = bankTargets(15, 2, "medium");
  const bank = makeBank(targets.choice, targets.written);

  test("exact counts per level and no duplicates", () => {
    const v = buildVariant(bank, need, "s1:p1", new Map());
    const choice = v.filter((i) => i.order);
    expect(choice).toHaveLength(15);
    expect(v.filter((i) => !i.order)).toHaveLength(2);
    for (const level of [1, 2, 3] as Level[]) expect(choice.filter((i) => levelOf(bank, i.questionId) === level)).toHaveLength(need.choice[level - 1]);
    expect(new Set(v.map((i) => i.questionId)).size).toBe(v.length);
  });

  test("same seed same variant", () => {
    expect(buildVariant(bank, need, "s1:p7", new Map())).toEqual(buildVariant(bank, need, "s1:p7", new Map()));
  });

  test("usage stays balanced over 30 pupils and overlap is small", () => {
    const usage = new Map<string, number>();
    const variants = Array.from({ length: 30 }, (_, p) => buildVariant(bank, need, `s1:p${p}`, usage));
    for (const level of [1, 2, 3] as Level[]) {
      const counts = bank.filter((q) => q.type === "choice" && q.level === level).map((q) => usage.get(q.id) ?? 0);
      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    }
    let sum = 0, pairs = 0;
    for (let a = 0; a < variants.length; a++)
      for (let b = a + 1; b < variants.length; b++) {
        const A = new Set(variants[a].filter((i) => i.order).map((i) => i.questionId));
        sum += variants[b].filter((i) => i.order && A.has(i.questionId)).length;
        pairs++;
      }
    const choiceBank = targets.choice.reduce((x, y) => x + y);
    expect(sum / pairs).toBeLessThanOrEqual((15 * 15) / choiceBank + 1);
  });

  test("buildVariant borrows from neighbour level when short", () => {
    const small = makeBank([2, 10, 10]);
    const v = buildVariant(small, { choice: [5, 3, 2], written: 0 }, "x", new Map());
    expect(v).toHaveLength(10);
    expect(new Set(v.map((i) => i.questionId)).size).toBe(10);
    expect(v.filter((i) => levelOf(small, i.questionId) === 1)).toHaveLength(2);
  });

  test("whole bank smaller than need gives what there is", () => {
    const tiny = makeBank([1, 1, 1]);
    expect(buildVariant(tiny, { choice: [5, 5, 5], written: 1 }, "x", new Map())).toHaveLength(3);
  });

  test("order is always a permutation of 0..3", () => {
    fc.assert(
      fc.property(fc.string(), (seed) => {
        for (const item of buildVariant(bank, need, seed, new Map())) {
          if (item.order) expect([...item.order].sort()).toEqual([0, 1, 2, 3]);
        }
      }),
      { numRuns: 200 },
    );
  });

  test("two questions about one fact never meet in a variant while the bank has others", () => {
    // 10 пар «той самий факт» на рівні 2: кожен учень бере 5 питань — усі з різних пар.
    const paired: BankQ[] = Array.from({ length: 20 }, (_, k) => ({ id: `p${k}`, type: "choice", level: 2, fact: `f${k >> 1}` }));
    const usage = new Map<string, number>();
    for (let p = 0; p < 30; p++) {
      const v = buildVariant(paired, { choice: [0, 5, 0], written: 0 }, `s:p${p}`, usage);
      expect(new Set(v.map((i) => paired.find((q) => q.id === i.questionId)!.fact)).size).toBe(5);
    }
  });

  test("written question is picked first and its fact is not asked again with options", () => {
    const small: BankQ[] = [
      { id: "w", type: "written", level: 2, fact: "x" },
      { id: "c-same", type: "choice", level: 2, fact: "x" },
      { id: "c1", type: "choice", level: 2, fact: "y" },
      { id: "c2", type: "choice", level: 2, fact: "z" },
    ];
    for (let p = 0; p < 20; p++) {
      const ids = buildVariant(small, { choice: [0, 2, 0], written: 1 }, `s:${p}`, new Map()).map((i) => i.questionId);
      expect(ids).toContain("w");
      expect(ids).not.toContain("c-same");
    }
  });

  test("a tiny bank gives a shorter test rather than repeating a fact", () => {
    const tiny: BankQ[] = [
      { id: "a", type: "choice", level: 1, fact: "x" },
      { id: "b", type: "choice", level: 1, fact: "x" },
      { id: "c", type: "choice", level: 2, fact: "y" },
    ];
    const usage = new Map<string, number>();
    for (let p = 0; p < 30; p++) {
      const variant = buildVariant(tiny, { choice: [2, 1, 0], written: 0 }, `s:${p}`, usage);
      expect(variant).toHaveLength(2);
      expect(new Set(variant.map((v) => tiny.find((q) => q.id === v.questionId)!.fact)).size).toBe(2);
    }
    expect([...usage.values()].reduce((a, b) => a + b, 0)).toBe(60);
  });

  test.each(["choice", "written"] as const)("a small %s bank never fills a shortage with a near duplicate", (type) => {
    const bank: BankQ[] = [
      { id: "a", type, level: 1, near: ["b"] },
      { id: "b", type, level: 2, near: ["a"] },
      { id: "c", type, level: 3 },
    ];
    for (let p = 0; p < 30; p++) {
      const v = buildVariant(bank, { choice: type === "choice" ? [3, 0, 0] : [0, 0, 0], written: type === "written" ? 3 : 0 }, `s:${p}`, new Map());
      expect(v).toHaveLength(2);
      expect(v.some((q) => q.questionId === "c")).toBe(true);
      expect(v.filter((q) => q.questionId === "a" || q.questionId === "b")).toHaveLength(1);
    }
  });

  test("a choice shortage never repeats a written question's content", () => {
    const bank: BankQ[] = [
      { id: "w", type: "written", level: 2, near: ["c"] },
      { id: "c", type: "choice", level: 1, near: ["w"] },
      { id: "other", type: "choice", level: 3 },
    ];
    expect(buildVariant(bank, { choice: [3, 0, 0], written: 1 }, "short", new Map()).map((q) => q.questionId).sort()).toEqual(["other", "w"]);
  });
});

describe("factKeys", () => {
  const q = (id: string, quote: string, answer = "", type = "choice") => ({ id, type, quote, answer });

  test("same or nested quote and the same right answer are one fact; other questions stay apart", () => {
    const keys = factKeys([
      q("a", "З глюкози утворюється крохмаль — запасна речовина рослин."),
      q("b", "З глюкози утворюється крохмаль — запасна речовина рослин. Крохмаль можна виявити в листку за допомогою йоду."),
      q("c", "Під час битви кримський хан утік з поля бою.", "Козацьке військо зазнало важкої поразки в битві."),
      q("d", "Козацьке військо зазнало важкої поразки.", "Козацьке військо зазнало важкої поразки."),
      q("e", "Без світла фотосинтез не відбувається.", "Лише на світлі"),
      // Коротка відповідь (менше трьох слів) — не ознака того самого факту.
      q("f", "Швидкість фотосинтезу зростає зі збільшенням освітленості.", "Лише на світлі"),
      q("w", "Без світла фотосинтез не відбувається.", "", "written"),
    ]);
    expect(keys.get("a")).toBe(keys.get("b"));
    expect(keys.get("c")).toBe(keys.get("d"));
    expect(keys.get("w")).toBe(keys.get("e"));
    expect(new Set([keys.get("a"), keys.get("c"), keys.get("e"), keys.get("f")]).size).toBe(4);
  });
});

describe("nearDuplicates", () => {
  const ch = (id: string, level: Level, text: string, answer: string) => ({ id, type: "choice", level, text, answer, quote: "" });
  const pairsOf = (near: Map<string, string[]>) => new Set([...near].flatMap(([id, ids]) => ids.filter((x) => id < x).map((x) => `${id}~${x}`)));

  // Питання з банку, який ШІ склав з презентації «Фотосинтез» (21.10).
  const photosynthesis = [
    ch("c0", 1, "Що таке фотосинтез?", "Процес утворення органічних речовин"),
    ch("c1", 1, "Що виділяється під час фотосинтезу?", "Кисень"),
    ch("c4", 2, "Чим рослина отримує вуглекислий газ з навколишнього середовища?", "Через продихи"),
    ch("c5", 2, "На якій частині листка переважно розташовані продихи для газообміну?", "На нижньому боці"),
    ch("c6", 2, "Через які структури рослина транспортує воду від ґрунту до листків?", "Судини стебла"),
    ch("c7", 3, "Яку оптимальну температуру має для більшості рослин помірного клімату фотосинтез?", "20–25 °C"),
    ch("c12", 2, "Що демонструє дослідження з крохмалем?", "Крохмаль утворюється лише на світлі"),
    ch("c15", 2, "Яка речовина утворюється з глюкози для накопичення енергії в рослинах?", "крохмаль"),
    ch("c17", 1, "Що відбувається зі швидкістю фотосинтезу при збільшенні освітленості?", "Зростає до певної межі"),
    ch("c18", 1, "Що відбувається з фотосинтезом при нестачі води?", "Він сповільнюється"),
    ch("c20", 1, "Де відбувається фотосинтез?", "У хлоропластах на світлі"),
    ch("c21", 2, "Яка дія здійснюється в теплицях для покращення результатів вирощування?", "Підвищують концентрацію вуглекислого газу в повітрі."),
    ch("c24", 3, "Який експеримент допоміг з'ясувати, що рослини виділяють кисень?", "Поміщення миші під скляний ковпак з гілочкою м'яти"),
    ch("c25", 2, "Що сталося з мишею, коли під скляний ковпак було додано гілочку м'яти?", "Миша залишилася живою"),
  ];

  test("the same content in other words, or another question's answer in the text, is near; other questions on the topic are not", () => {
    // Крохмаль — відповідь одного й тема другого; дослід з мишею — двічі; «рослини виділяють кисень» підказує «Кисень».
    expect(pairsOf(nearDuplicates(photosynthesis))).toEqual(new Set(["c12~c15", "c24~c25", "c1~c24"]));
  });

  test("the two NDA questions from one test are near: same content, different wording", () => {
    const bank = [
      ch("b0", 2, "Як описується можливість внесення змін до технічного завдання після того, як дизайн вже узгоджено?", "Зміни можливі навіть після погодження дизайну, але потребують повторного схвалення."),
      ch("b1", 2, "Яка головна перевага у робочому процесі Тасколад, згідно з описом?", "Дані передаються послідовно, уникнувши повторного введення."),
      ch("b8", 2, "Як клієнт повинен погоджувати зміни, якщо Технічне Завдання (ТЗ) потрібно оновити після узгодження дизайну?", "Клієнт погоджує лише ті відмінності, які з'явилися у новій версії."),
      ch("b11", 2, "Як організовано процес перевірки роботи, коли розробка ще не завершена?", "Тестувальник та дизайнер починають перевірку одночасно."),
      ch("b14", 2, "Як у Тасколад організовано збирання ідей щодо вдосконалення продукту порівняно з фіксацією помилок?", "Ідеї покращення збираються в тому ж інструменті, але окремо від помилок."),
      ch("b16", 2, "Як відбувається процес обробки нового побажання клієнта, починаючи з етапу розробки?", "Менеджер фіксує побажання з цитатою, а розробник оцінює необхідний час."),
      ch("b20", 2, "Які межі роботи встановлені для розробника у системі Тасколад, щоб він не відволікся на зайве?", "Він працює лише з власними завданнями, не бачачи фінансових даних."),
      ch("b22", 2, "Який механізм захищає матеріали клієнтів, які підписали NDA, від передачі стороннім ШІ-сервісам у Тасколад?", "Є перемикач «без ШІ», який блокує передачу матеріалів."),
      ch("b24", 2, "Що відбувається у системі після того, як вона завершила першу фазу роботи з початковим зверненням клієнта?", "Система автоматично створює Технічне Завдання."),
      ch("b26", 2, "Як система забезпечує захист конфіденційної інформації клієнтів, які підписали угоду про нерозголошення (NDA)?", "Матеріали клієнтів обробляються без залучення будь-яких ШІ-технологій."),
    ];
    expect(pairsOf(nearDuplicates(bank))).toEqual(new Set(["b22~b26", "b0~b8"]));
  });

  test("near questions never meet in a variant", () => {
    const near = nearDuplicates(photosynthesis);
    const bank: BankQ[] = photosynthesis.map((q) => ({ id: q.id, type: "choice", level: q.level, near: near.get(q.id) }));
    const usage = new Map<string, number>();
    for (let p = 0; p < 30; p++) {
      const ids = buildVariant(bank, pupilNeed(6, 0, "medium"), `s:p${p}`, usage).map((i) => i.questionId);
      expect(ids).toHaveLength(6);
      for (const [a, b] of [["c12", "c15"], ["c24", "c25"], ["c1", "c24"]]) expect(ids.includes(a) && ids.includes(b)).toBe(false);
    }
  });

  test("likeness is a pair, not a group: c1 is like c24 and c24 like c25, yet c1 and c25 may share a variant", () => {
    const near = nearDuplicates(photosynthesis);
    expect(near.get("c1")).not.toContain("c25");
    const bank: BankQ[] = photosynthesis.map((q) => ({ id: q.id, type: "choice", level: q.level, near: near.get(q.id) }));
    const usage = new Map<string, number>();
    const variants = Array.from({ length: 30 }, (_, p) => buildVariant(bank, pupilNeed(6, 0, "medium"), `s:p${p}`, usage).map((i) => i.questionId));
    expect(variants.some((ids) => ids.includes("c1") && ids.includes("c25"))).toBe(true);
  });
});
