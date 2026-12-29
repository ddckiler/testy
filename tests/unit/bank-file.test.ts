import { expect, test } from "vitest";

import { BANK_FORMAT, parseBankFile } from "@/lib/questions/bank-file";

const good = {
  format: BANK_FORMAT,
  version: 1,
  test: { title: "Фотосинтез", difficulty: "medium", choicePerPupil: 10, writtenPerPupil: 1, timeLimitMin: null },
  presentation: { title: "Фотосинтез" },
  questions: [
    { type: "choice", level: 1, text: "Де відбувається фотосинтез?", answer: "У хлоропластах", distractors: ["У коренях", "У ядрі", "У продихах"], explanation: "", slides: [3], quote: "Фотосинтез відбувається в хлоропластах" },
    { type: "written", level: 2, text: "Поясніть значення фотосинтезу.", reference: "Органічні речовини й кисень.", criteria: [{ text: "Органічні речовини", points: 1 }], slides: [12], quote: "x" },
  ],
};

test("bank file round trip and rejects foreign files", () => {
  expect(parseBankFile(JSON.stringify(good))).toMatchObject({ ok: true });
  // Більше п'яти письмових на учня — банк з іншого комп'ютера теж імпортується.
  expect(parseBankFile(JSON.stringify({ ...good, test: { ...good.test, writtenPerPupil: 12 } }))).toMatchObject({ ok: true });
  expect(parseBankFile("не json")).toEqual({ ok: false, error: "Це не файл банку питань (не JSON)." });
  expect(parseBankFile(JSON.stringify({ ...good, format: "інше" }))).toEqual({ ok: false, error: "Файл банку пошкоджений або з іншої програми." });
  expect(parseBankFile(JSON.stringify({ ...good, questions: [{ ...good.questions[0], distractors: ["а", "б"] }] })).ok).toBe(false);
});
