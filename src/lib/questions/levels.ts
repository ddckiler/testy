/** Рівні питань і складність тесту. */
export type Level = 1 | 2 | 3;
export type Difficulty = "easy" | "medium" | "hard";

export const LEVELS: readonly Level[] = [1, 2, 3];
export const LEVEL_LABEL: Record<Level, string> = { 1: "Згадати", 2: "Зрозуміти", 3: "Застосувати" };
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { easy: "Легкий", medium: "Середній", hard: "Складний" };

/** Частки рівнів 1/2/3 у тесті кожної складності. */
export const DIFFICULTY_MIX: Record<Difficulty, readonly [number, number, number]> = {
  easy: [0.6, 0.3, 0.1],
  medium: [0.3, 0.5, 0.2],
  hard: [0.1, 0.4, 0.5],
};

/** Банк більший за тест у 3,3 раза: тоді у двох учнів збігається не більше третини питань. */
export const BANK_FACTOR = 3.3;

/** Ділить `total` за частками методом найбільших остач; сума завжди дорівнює `total`. */
export function splitByMix(total: number, mix: readonly number[]): number[] {
  const raw = mix.map((m) => m * total);
  const out = raw.map(Math.floor);
  let rest = total - out.reduce((a, b) => a + b, 0);
  const byFraction = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (const { i } of byFraction) {
    if (rest <= 0) break;
    out[i]++;
    rest--;
  }
  return out;
}

export type BankTargets = { choice: [number, number, number]; written: number };

/** Скільки питань скласти в банк: з варіантами — ⌈3,3 × N⌉ за сумішшю рівнів, письмових — ⌈2 × W⌉, не менше 2. */
export function bankTargets(choicePerPupil: number, writtenPerPupil: number, difficulty: Difficulty): BankTargets {
  const choiceTotal = Math.ceil(BANK_FACTOR * choicePerPupil - 1e-9);
  const [a, b, c] = splitByMix(choiceTotal, DIFFICULTY_MIX[difficulty]);
  return { choice: [a, b, c], written: writtenPerPupil > 0 ? Math.max(2, Math.ceil(2 * writtenPerPupil)) : 0 };
}

/** Скільки питань кожного рівня отримує один учень. */
export function pupilNeed(choicePerPupil: number, writtenPerPupil: number, difficulty: Difficulty): BankTargets {
  const [a, b, c] = splitByMix(choicePerPupil, DIFFICULTY_MIX[difficulty]);
  return { choice: [a, b, c], written: writtenPerPupil };
}
