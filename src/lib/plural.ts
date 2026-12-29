// Українські множини: 1 відгук · 2–4 відгуки · 5+ відгуків.
// Вибір за останньою цифрою; 11–14 завжди беруть форму 5+.

export function plural(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n) % 100;
  if (abs >= 11 && abs <= 14) return many;
  const last = abs % 10;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

export const questions = (n: number) => plural(n, "питання", "питання", "питань");
export const pupils = (n: number) => plural(n, "учень", "учні", "учнів");
export const slides = (n: number) => plural(n, "слайд", "слайди", "слайдів");
export const minutes = (n: number) => plural(n, "хвилина", "хвилини", "хвилин");
export const points = (n: number) => plural(n, "бал", "бали", "балів");
export const lessons = (n: number) => plural(n, "урок", "уроки", "уроків");
export const parts = (n: number) => plural(n, "частина", "частини", "частин");
