/**
 * Текстовий файл: який він за кодуванням і чи це взагалі текст.
 * Блокнот Windows зберігає в UTF-8, у старому кодуванні для кирилиці (1251) чи в UTF-16.
 */

const SAMPLE = 4096;

/** Керівні знаки, яких у тексті не буває (табуляція, розриви рядка й сторінки, кінець файлу DOS — бувають). */
const JUNK = /[\u0000-\u0008\u000e-\u0019\u001b-\u001f\u007f\ufffd]/g;

/**
 * UTF-16 — за позначкою на початку (BOM), а без неї — за нулями: у 8-бітному тексті їх немає,
 * а в UTF-16 кожен другий байт української літери чи пробілу — 0x04 або 0x00.
 */
function utf16Order(data: Uint8Array): "utf-16le" | "utf-16be" | null {
  if (data[0] === 0xff && data[1] === 0xfe) return "utf-16le";
  if (data[0] === 0xfe && data[1] === 0xff) return "utf-16be";
  const sample = data.subarray(0, SAMPLE);
  const pairs = sample.length >> 1;
  if (!pairs || !sample.includes(0)) return null;
  const high = [0, 0];
  for (let i = 0; i < pairs * 2; i++) if (sample[i] === 0x00 || sample[i] === 0x04) high[i & 1]++;
  if (high[1] > pairs * 0.7 && high[0] < pairs * 0.1) return "utf-16le";
  if (high[0] > pairs * 0.7 && high[1] < pairs * 0.1) return "utf-16be";
  return null;
}

/**
 * Текст файлу: UTF-16, UTF-8, інакше — старе кодування Windows для кирилиці (1251).
 * `strict` — для перевірки початку файлу: зіпсований UTF-16 — помилка, а не знаки-заглушки.
 */
function decodeText(data: Uint8Array, strict = false): string {
  const order = utf16Order(data);
  // Зайвий байт у кінці UTF-16 (обірваний файл) — не причина не читати решту.
  if (order) return new TextDecoder(order, { fatal: strict }).decode(data.length % 2 ? data.subarray(0, data.length - 1) : data, { stream: strict });
  const body = data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf ? data.subarray(3) : data;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    return new TextDecoder("windows-1251").decode(body);
  }
}

/** Рядки тексту: розрив рядка Windows, Unix і старого Мака, а ще вертикальна табуляція (текст з PowerPoint) і розрив сторінки. */
export function textLines(data: Uint8Array): string[] {
  return decodeText(data).replace(JUNK, "").replace(/\u001a/g, "").split(/\r\n|[\n\r\v\f\u2028\u2029]/);
}

/**
 * Схоже на текст: є хоч одна літера і майже немає керівних знаків (у двійковому файлі їх
 * кожен десятий байт). Довжини й частки літер не вимагаємо: файл з одним словом чи з самими
 * датами — теж текст, який учитель має право завантажити.
 */
export function looksLikeText(data: Uint8Array): boolean {
  let text: string;
  try {
    text = decodeText(data.subarray(0, SAMPLE), true);
  } catch {
    return false;
  }
  return /\p{L}/u.test(text) && (text.match(JUNK)?.length ?? 0) <= text.length * 0.03;
}
