import { describe, expect, test } from "vitest";

import { editDistance, findQuote, hasRussianLetters, normalizeForMatch, similarity, stemCoverage } from "@/lib/text/normalize";

describe("normalizeForMatch", () => {
  test("apostrophes are the same", () => {
    expect(normalizeForMatch("м’яти")).toBe(normalizeForMatch("м'яти"));
    expect(normalizeForMatch("мʼяти")).toBe(normalizeForMatch("м'яти"));
  });
  test("quotes and punctuation are ignored, dashes unified", () => {
    expect(normalizeForMatch("«Ординації» 1638 року.")).toBe("ординації 1638 року");
    expect(normalizeForMatch("20–25 °C")).toBe(normalizeForMatch("20-25 °c"));
  });
  test("subscripts become digits, ґ folds to г", () => {
    expect(normalizeForMatch("6CO₂ + 6H₂O")).toBe("6co2 + 6h2o");
    expect(normalizeForMatch("ґрунту")).toBe(normalizeForMatch("грунту"));
  });
});

describe("findQuote", () => {
  const slides = [
    { n: 4, text: "Для фотосинтезу потрібні світло, вода, вуглекислий газ і хлорофіл. Без світла фотосинтез не відбувається." },
    { n: 5, text: "Вуглекислий газ потрапляє в листок з повітря через продихи." },
  ];
  test("exact quote is found on its slide", () => {
    expect(findQuote("потрібні світло, вода, вуглекислий газ і хлорофіл", slides)).toEqual([4]);
  });
  test("quote with an ellipsis in the middle is found", () => {
    expect(findQuote("Для фотосинтезу потрібні світло… Без світла фотосинтез не відбувається", slides)).toEqual([4]);
  });
  test("quote with a foreign word is not found", () => {
    expect(findQuote("потрібні світло, вода, кисень і хлорофіл", slides)).toEqual([]);
  });
  test("too short quote is rejected", () => {
    expect(findQuote("вода", slides)).toEqual([]);
  });
});

test("hasRussianLetters", () => {
  expect(hasRussianLetters("углекислый газ")).toBe(true);
  expect(hasRussianLetters("вуглекислий газ")).toBe(false);
  expect(hasRussianLetters("Её")).toBe(true);
});

test("similarity", () => {
  expect(similarity("Де відбувається фотосинтез?", "Де відбувається фотосинтез?")).toBe(1);
  expect(similarity("Де відбувається фотосинтез?", "Хто очолив повстання 1648 року?")).toBe(0);
});

describe("stemUk and foreign words", () => {
  test("inflected forms share a stem", async () => {
    const { stemUk } = await import("@/lib/text/normalize");
    expect(stemUk("йоду")).toBe(stemUk("йод"));
    expect(stemUk("реєстрові")).toBe(stemUk("реєстрових"));
    expect(stemUk("козаків")).toBe(stemUk("козаки"));
  });
  test("latin words not from the slides are foreign", async () => {
    const { foreignWords } = await import("@/lib/text/normalize");
    expect(foreignWords("Яке важливе військове wydarzenie сталося?", "Битва під Жовтими Водами")).toEqual(["wydarzenie"]);
    expect(foreignWords("Що утворює CO2 і H2O?", "6CO₂ + 6H₂O")).toEqual([]);
    expect(foreignWords("Що таке photosynthesis?", "Photosynthesis — це процес")).toEqual([]);
  });
});

describe("edit distance and stem coverage", () => {
  test("editDistance counts changed letters", () => {
    expect(editDistance("козацке", "козацьке")).toBe(1);
    expect(editDistance("Водяний пар", "Водяна пара")).toBe(3);
    expect(editDistance("", "abc")).toBe(3);
  });
  test("stemCoverage: how much of a phrase is inside a sentence", () => {
    expect(stemCoverage("Рослини поглинають вуглекислий газ", "Рослини поглинають вуглекислий газ і зменшують парниковий ефект.")).toBe(1);
    expect(stemCoverage("Створює озоновий шар", "З кисню утворюється озоновий шар.")).toBeLessThan(0.8);
  });
});
