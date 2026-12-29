import { bankTargets } from "@/lib/questions/levels";

/**
 * Оцінка системи: скільки приблизно триває кожна дія на цьому комп'ютері.
 *
 * Основа — заміри на Mac M4 16 ГБ (20.10.2026):
 * банк для тесту 10 + 1 (33 питання з варіантами і 2 письмові) складається ~19 хв, одна письмова
 * відповідь перевіряється ~9 с. Там само один запит без сусіда пише ~30 токенів/с (журнали
 * llama-server 18–20.10: найшвидші запити 29–31, у два потоки — 22–24): це REFERENCE.tokensPerSec.
 * На іншому комп'ютері час росте чи падає пропорційно до виміряної швидкості ШІ.
 */
export type SystemCheck = {
  at: string;
  /** Скільки токенів за секунду ШІ пише в одному потоці. */
  tokensPerSec: number;
  /** Скільки токенів за секунду ШІ читає (слайди, питання). */
  promptPerSec: number;
  cpu: string;
  cores: number;
  ramGb: number;
  /** На чому працює ШІ: vulkan, cuda, cpu, metal. */
  backend: string;
};

export const REFERENCE = { tokensPerSec: 30, minutesPerBankQuestion: 19 / 35, secondsPerAnswer: 9 };

/** У скільки разів цей комп'ютер повільніший за Мак, на якому міряли (менше 1 — швидший). */
export const slowdown = (check: Pick<SystemCheck, "tokensPerSec">) => REFERENCE.tokensPerSec / Math.max(0.5, check.tokensPerSec);

/** Хвилин на банк питань для тесту: N питань з варіантами й W письмових на учня. */
export function bankMinutes(check: Pick<SystemCheck, "tokensPerSec">, choicePerPupil: number, writtenPerPupil: number): number {
  const t = bankTargets(choicePerPupil, writtenPerPupil, "medium");
  const size = t.choice[0] + t.choice[1] + t.choice[2] + t.written;
  return size * REFERENCE.minutesPerBankQuestion * slowdown(check);
}

/** Секунд на одну письмову відповідь. */
export const answerSeconds = (check: Pick<SystemCheck, "tokensPerSec">) => REFERENCE.secondsPerAnswer * slowdown(check);

/** Хвилин на письмові відповіді всього класу. */
export const classMinutes = (check: Pick<SystemCheck, "tokensPerSec">, pupils: number, writtenPerPupil: number) => (pupils * writtenPerPupil * answerSeconds(check)) / 60;

/** «≈ 40 с», «≈ 7 хв», «≈ 1 год 10 хв». */
export function approx(minutes: number): string {
  if (minutes < 1) return `≈ ${Math.max(5, Math.round((minutes * 60) / 5) * 5)} с`;
  const m = Math.round(minutes);
  return m < 60 ? `≈ ${m} хв` : `≈ ${Math.floor(m / 60)} год${m % 60 ? ` ${m % 60} хв` : ""}`;
}
