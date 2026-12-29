import { beforeEach, expect, test } from "vitest";

import { generateBank } from "@/lib/questions/generate";
import { answerTexts, countOf, fakeLlm, goodChoice, proofreadLines, verifyAllGood } from "../helpers/fake-llm";

const input = { title: "Перевірка", slides: [{ n: 1, text: "Перше речення містить достатньо тексту для цитування. Друге речення описує інший факт про довкілля.", notes: "" }], targets: { choice: [1, 0, 0] as [number, number, number], written: 0 } };
const drafts = (req: Parameters<typeof goodChoice>[0]) => {
  const questions = Array.from({ length: countOf(req) }, () => goodChoice(req));
  for (const q of questions) answerTexts.add(q.answer);
  return { questions };
};
beforeEach(() => answerTexts.clear());

test("verifier labels, not the returned row order, identify the correct answer", async () => {
  const { llm, calls } = fakeLlm({ choice: drafts, verify: (req) => ({ questions: verifyAllGood(req).questions.map((q) => ({ ...q, options: [...q.options].reverse() })) }) });
  const r = await generateBank(input, llm);
  expect(r.choice).toHaveLength(1);
  expect(calls.filter((x) => x.kind === "choice")).toHaveLength(1);
});

test("a repeated label cannot hide an unchecked option", async () => {
  const { llm } = fakeLlm({ choice: drafts, verify: (req) => ({ questions: verifyAllGood(req).questions.map((q) => ({ ...q, options: q.options.map((o) => ({ ...o, label: "А" })) })) }) });
  const r = await generateBank(input, llm);
  expect(r.choice).toHaveLength(0);
  expect(r.shortfall).toBe(1);
  expect(r.rejected.some((x) => /неповна/.test(x.fails[0]))).toBe(true);
});

test("an option changed by proofreading is checked again and reverted if it becomes ambiguous", async () => {
  let original = "", changed = "";
  const { llm, calls } = fakeLlm({
    choice: drafts,
    proofread: (req) => {
      const lines = proofreadLines(req);
      original = lines[2]; changed = original + "у";
      return { lines: lines.map((line, i) => i === 2 ? changed : line) };
    },
    verify: (req, n) => n === 1 ? verifyAllGood(req) : { questions: verifyAllGood(req).questions.map((q) => ({ ...q, ambiguous: true })) },
  });
  const r = await generateBank(input, llm);
  expect(calls.filter((x) => x.kind === "verify")).toHaveLength(2);
  expect(r.choice[0].distractors).toContain(original);
  expect(r.choice[0].distractors).not.toContain(changed);
});

test("a verified wording correction is kept", async () => {
  let changed = "";
  const { llm, calls } = fakeLlm({
    choice: drafts,
    proofread: (req) => {
      const lines = proofreadLines(req); changed = lines[2] + "у";
      return { lines: lines.map((line, i) => i === 2 ? changed : line) };
    },
  });
  const r = await generateBank(input, llm);
  expect(calls.filter((x) => x.kind === "verify")).toHaveLength(2);
  expect(r.choice[0].distractors).toContain(changed);
});
