import { describe, expect, test } from "vitest";

import { bankTargets, pupilNeed, splitByMix } from "@/lib/questions/levels";
import { isCorrect } from "@/lib/scoring/choice";
import { DEFAULT_GRADE_TABLE, isValidGradeTable, toGrade12 } from "@/lib/scoring/grade12";

describe("levels", () => {
  test("splitByMix keeps the total", () => {
    expect(splitByMix(10, [0.6, 0.3, 0.1])).toEqual([6, 3, 1]);
    expect(splitByMix(7, [0.3, 0.5, 0.2]).reduce((a, b) => a + b)).toBe(7);
    expect(splitByMix(1, [0.1, 0.4, 0.5])).toEqual([0, 0, 1]);
  });
  test("bank is 3.3 times the test", () => {
    expect(bankTargets(15, 0, "medium").choice).toEqual([15, 25, 10]);
    expect(bankTargets(10, 0, "easy").choice.reduce((a, b) => a + b)).toBe(33);
    expect(bankTargets(10, 2, "easy").written).toBe(4);
    expect(bankTargets(10, 1, "easy").written).toBe(2);
    expect(bankTargets(10, 0, "easy").written).toBe(0);
  });
  test("pupil need follows the mix", () => {
    expect(pupilNeed(10, 2, "hard")).toEqual({ choice: [1, 4, 5], written: 2 });
  });
});

describe("grade12", () => {
  test("ends and middle", () => {
    expect(toGrade12(0, 10)).toBe(1);
    expect(toGrade12(10, 10)).toBe(12);
    expect(toGrade12(5, 10)).toBe(7);
    expect(toGrade12(0, 0)).toBe(1);
  });
  test("band edges", () => {
    expect(toGrade12(11, 12)).toBe(12);
    expect(toGrade12(10.99, 12)).toBe(11);
    expect(toGrade12(1, 12)).toBe(2);
  });
  test("custom table", () => {
    const strict = [0, 10, 20, 30, 40, 50, 60, 70, 80, 85, 90, 95];
    expect(isValidGradeTable(strict)).toBe(true);
    expect(toGrade12(94, 100, strict)).toBe(11);
    expect(toGrade12(95, 100, strict)).toBe(12);
    expect(isValidGradeTable([0, 5, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])).toBe(false);
    expect(isValidGradeTable(DEFAULT_GRADE_TABLE)).toBe(true);
  });
});

test("isCorrect follows the shuffled order", () => {
  const item = { questionId: "q", order: [2, 0, 3, 1] };
  expect(isCorrect(item, 1)).toBe(true);
  expect(isCorrect(item, 0)).toBe(false);
  expect(isCorrect(item, null)).toBe(false);
});
