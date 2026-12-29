/**
 * Ефекти з 21st.dev: текст, що розшифровується, і лічильники.
 * Чисті функції — спільні для програми вчителя (React) і сторінки учня (Preact, ES2017).
 */

/** Шифр: великі українські літери й цифри — вони є в усіх шрифтах програми. */
export const CIPHER = "АБВГДЕЄЖЗИІЇЙКЛМНОПРСТУФХЦЧШЩЬЮЯ0123456789";

const LETTER = /[0-9A-Za-zА-Яа-яЄІЇҐєіїґ]/;

/** Скільки триває розшифрування рядка, мс. */
export const decryptMs = (text: string) => Math.min(1400, 500 + Array.from(text).length * 30);

/**
 * Кадр розшифрування: зліва направо проступають справжні літери, решта — шифр.
 * Пробіли й розділові знаки лишаються на місці, тож видно форму слів. `progress` — від 0 до 1.
 */
export function decryptFrame(text: string, progress: number, rnd: () => number): string {
  const chars = Array.from(text);
  const open = Math.floor(Math.max(0, Math.min(1, progress)) * chars.length);
  return chars.map((ch, i) => (i < open || !LETTER.test(ch) ? ch : CIPHER[Math.floor(rnd() * CIPHER.length)])).join("");
}

/** Повторюваний «випадковий» ряд (mulberry32): перший кадр шифру однаковий на сервері й у браузері. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Число з рядка (FNV-1a) — зерно для `seeded`. */
export function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Перший кадр: увесь текст ще в шифрі. */
export const cipherOf = (text: string) => decryptFrame(text, 0, seeded(hashOf(text)));

/** Плавне сповільнення в кінці. */
export const easeOut = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

/** Скільки лічильник їде від `from` до `to`, мс: мала зміна — швидко, велика — до 0,9 с. */
export const countMs = (from: number, to: number) => Math.min(900, 250 + Math.abs(to - from) * 40);

/** Значення лічильника в момент `t` (від 0 до 1), цілими — як на табло. */
export const countAt = (from: number, to: number, t: number) => Math.round(from + (to - from) * easeOut(t));

/**
 * Чи можна рухати: ні — коли людина просить менше руху, і в автоматичних прогонах
 * (знімки для інструкції, e2e), щоб на знімках і в перевірках були остаточні числа й слова.
 */
export function motionAllowed(): boolean {
  try {
    if (navigator.webdriver) return false;
    return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}
