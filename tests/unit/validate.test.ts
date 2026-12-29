import { describe, expect, test } from "vitest";

import type { DraftChoice, DraftWritten } from "@/lib/questions/types";
import { FAIL, validateChoice, validateWritten } from "@/lib/questions/validate";
import { stemSimilarity } from "@/lib/text/normalize";

const slides = [
  { n: 2, text: "Причини війни\nПосилення кріпосного гноблення селян польськими магнатами і шляхтою.\nОбмеження прав реєстрового козацтва після «Ординації» 1638 року.\nРелігійні утиски православних після Берестейської унії 1596 року." },
  { n: 3, text: "Початок повстання\nКозаки обрали його гетьманом.\nВін уклав союз із кримським ханом Іслам-Гіреєм III, щоб мати кінноту." },
];
const good: DraftChoice = {
  slides: [3],
  quote: "Він уклав союз із кримським ханом Іслам-Гіреєм III",
  question: "З ким Богдан Хмельницький уклав союз на початку повстання?",
  answer: "З кримським ханом",
  distractors: ["З польським королем", "З турецьким султаном", "З литовським князем"],
  explanation: "Союз дав кінноту.",
};

describe("validateChoice", () => {
  test("good question passes", () => {
    expect(validateChoice(good, slides, [])).toEqual({ pass: true, fails: [], slides: [3] });
  });
  test("slide number is fixed by the quote", () => {
    expect(validateChoice({ ...good, slides: [2] }, slides, []).slides).toEqual([3]);
  });
  test("fake quote", () => {
    expect(validateChoice({ ...good, quote: "Він уклав союз із турецьким султаном" }, slides, []).fails).toContain(FAIL.quote);
  });
  test("repeated options, also in another order", () => {
    expect(validateChoice({ ...good, distractors: ["З кримським ханом", "З турецьким султаном", "З литовським князем"] }, slides, []).fails).toContain(FAIL.repeat);
    const lists = { ...good, answer: "Київське, Брацлавське й Чернігівське", distractors: ["Чернігівське, Брацлавське та Київське", "Львівське і Волинське", "Подільське і Руське"] };
    expect(validateChoice(lists, slides, []).fails).toContain(FAIL.repeat);
  });
  test("all/none option", () => {
    expect(validateChoice({ ...good, distractors: ["Усі відповіді правильні", "З турецьким султаном", "З литовським князем"] }, slides, []).fails).toContain(FAIL.allNone);
  });
  test("russian letters", () => {
    expect(validateChoice({ ...good, distractors: ["С крымским ханом", "З турецьким султаном", "З литовським князем"] }, slides, []).fails).toContain(FAIL.russian);
  });
  test("answer much longer than the rest", () => {
    expect(validateChoice({ ...good, answer: "З кримським ханом Іслам-Гіреєм III, щоб мати кінноту і захистити тил" }, slides, []).fails).toContain(FAIL.longest);
  });
  test("distractor that is a true fact from the slide", () => {
    const q = {
      ...good,
      slides: [2],
      quote: "Релігійні утиски православних після Берестейської унії 1596 року",
      question: "Що стало причиною війни?",
      answer: "Релігійні утиски православних",
      distractors: ["Обмеження прав козацтва після «Ординації» 1638 року", "Зниження податків для селян", "Союз із Литвою"],
    };
    expect(validateChoice(q, slides, []).fails).toContain(FAIL.trueDistractor);
  });
  test("a distractor that is almost a whole slide sentence is a truth, unless it negates it", () => {
    const plants = [{ n: 12, text: "Рослини поглинають вуглекислий газ і зменшують парниковий ефект.\nДослід Прістлі показав, що рослини виділяють кисень." }];
    const q = (distractor: string): DraftChoice => ({ slides: [12], quote: "Дослід Прістлі показав, що рослини виділяють кисень", question: "Що з'ясував дослід Прістлі?", answer: "Рослини виділяють кисень", distractors: [distractor, "Рослини поглинають азот", "Рослини виділяють воду"], explanation: "Так на слайді." });
    expect(validateChoice(q("Рослини поглинають вуглекислий газ"), plants, []).fails).toContain(FAIL.trueDistractor);
    expect(validateChoice(q("Рослини не поглинають вуглекислий газ"), plants, []).fails).not.toContain(FAIL.trueDistractor);
  });
  test("duplicate by wording or by the same fact", () => {
    expect(validateChoice(good, slides, [good]).fails).toContain(FAIL.duplicate);
    const sameFact = { question: "Хто став союзником козаків у 1648 році?", quote: "уклав союз із кримським ханом Іслам-Гіреєм III, щоб мати кінноту", answer: "Кримський хан" };
    expect(validateChoice(good, slides, [sameFact]).fails).toContain(FAIL.duplicate);
    // Та сама цитата — той самий факт, хоч питання й відповідь звучать інакше (оцінка 20.10).
    const sameQuote = { question: "Навіщо гетьманові була потрібна кіннота кримського хана?", quote: "Він уклав союз із кримським ханом Іслам-Гіреєм III", answer: "Щоб мати сильне військо" };
    expect(validateChoice(good, slides, [sameQuote]).fails).toContain(FAIL.duplicate);
    const otherQuote = { question: "Кого козаки обрали гетьманом?", quote: "Козаки обрали його гетьманом.", answer: "Хмельницького" };
    expect(validateChoice(good, slides, [otherQuote]).fails).not.toContain(FAIL.duplicate);
  });
});

describe("validateWritten", () => {
  const w: DraftWritten = {
    slides: [2],
    quote: "Посилення кріпосного гноблення селян польськими магнатами і шляхтою",
    question: "Назвіть причини війни.",
    reference_answer: "Кріпосне гноблення, обмеження прав козацтва, релігійні утиски.",
    criteria: [{ text: "Кріпосне гноблення", points: 1 }, { text: "Обмеження прав козацтва", points: 1 }],
  };
  test("good written passes", () => {
    expect(validateWritten(w, slides, []).pass).toBe(true);
  });
  test("bad criteria and missing reference", () => {
    const r = validateWritten({ ...w, reference_answer: " ", criteria: [{ text: "Усе", points: 5 }] }, slides, []);
    expect(r.fails).toEqual(expect.arrayContaining([FAIL.noReference, FAIL.criteria]));
  });
  test("LaTeX in the reference answer is caught", () => {
    // Запис 18.10: «вода ($\text{H}_2\text{O}$)» у JSON моделі — табуляція й «ext{H}_2».
    expect(validateWritten({ ...w, reference_answer: "Вода ($\\text{H}_2\\text{O}$) і світло." }, slides, []).fails).toContain(FAIL.markup);
    expect(validateWritten({ ...w, reference_answer: "Вода ($\text{H}_2\text{O}$) і світло." }, slides, []).fails).toContain(FAIL.markup);
  });
});

test("stemSimilarity sees inflected forms", () => {
  expect(stemSimilarity("реєстрові козаки перейшли", "реєстрових козаків")).toBeGreaterThan(0.6);
});

test("typo with a tripled letter is caught", () => {
  expect(validateChoice({ ...good, question: "Чому Хмельницький вирушив на Запорожжжя?" }, slides, []).fails).toContain(FAIL.typo);
  expect(validateChoice({ ...good, answer: "З ханом Іслам-Гіреєм III" }, slides, []).fails).not.toContain(FAIL.typo);
});

test("LaTeX, markdown and control characters are caught; plain formulas and prices are fine", () => {
  for (const bad of ["Вуглекислий газ ($\\text{CO}_2$)", "Вуглекислий газ ($\text{CO}_2$)", "Глюкоза $C_6H_{12}O_6$", "**Кисень**"])
    expect(validateChoice({ ...good, answer: bad }, slides, []).fails, bad).toContain(FAIL.markup);
  for (const fine of ["Вуглекислий газ (CO₂)", "6CO₂ + 6H₂O → C₆H₁₂O₆ + 6O₂", "Від $100 до $200"])
    expect(validateChoice({ ...good, answer: fine }, slides, []).fails, fine).not.toContain(FAIL.markup);
});

test("a slide number in the question is caught — the pupil does not see the slides", () => {
  // Банк з PDF 18.10: «згідно зі слайдом 13» у письмових питаннях.
  for (const bad of ["Згідно зі слайдом 13, з ким уклали союз?", "Що сказано на слайді № 3?", "Що спільного на слайдах 2–3?", "Що показано на 3-му слайді?"])
    expect(validateChoice({ ...good, question: bad }, slides, []).fails, bad).toContain(FAIL.slideRef);
  expect(validateChoice({ ...good, distractors: ["Як на слайді 2", "З турецьким султаном", "З литовським князем"] }, slides, []).fails).toContain(FAIL.slideRef);
  expect(validateChoice({ ...good, explanation: "Див. слайд 3." }, slides, []).fails).not.toContain(FAIL.slideRef);
  expect(validateChoice({ ...good, question: "Скільки тексту варто класти на один слайд?" }, slides, []).fails).not.toContain(FAIL.slideRef);
  const w: DraftWritten = {
    slides: [2],
    quote: "Посилення кріпосного гноблення селян польськими магнатами і шляхтою",
    question: "Назвіть причини війни згідно зі слайдом 2.",
    reference_answer: "Кріпосне гноблення, обмеження прав козацтва, релігійні утиски.",
    criteria: [{ text: "Кріпосне гноблення", points: 1 }, { text: "Обмеження прав козацтва", points: 1 }],
  };
  expect(validateWritten(w, slides, []).fails).toContain(FAIL.slideRef);
  expect(validateWritten({ ...w, question: "Назвіть причини війни.", criteria: [{ text: "Причина зі слайда 2", points: 1 }, ...w.criteria] }, slides, []).fails).toContain(FAIL.slideRef);
});
