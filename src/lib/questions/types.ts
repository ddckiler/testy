import type { Level } from "./levels";

/** Питання з варіантами від ШІ, до перевірок. Варіанти розставляє код, а не ШІ. */
export type DraftChoice = {
  slides: number[];
  quote: string;
  question: string;
  answer: string;
  distractors: string[];
  explanation: string;
};

/** Письмове питання від ШІ: зразок і критерії з балами. */
export type DraftWritten = {
  slides: number[];
  quote: string;
  question: string;
  reference_answer: string;
  criteria: { text: string; points: number }[];
};

export type SlideText = { n: number; text: string };

/** Результат перевірок. `slides` — номери слайдів, виправлені за цитатою. */
export type Check = { pass: boolean; fails: string[]; slides: number[] };

export type AcceptedChoice = DraftChoice & { level: Level };
export type AcceptedWritten = DraftWritten & { level: Level };
