import { createHmac } from "node:crypto";

/**
 * Повний відбиток телефона, що проситься під зайняте ім'я: за ним учитель дозволяє саме цей телефон.
 * Рахується з ключем сервера, тож телефон не може наперед підібрати собі чужий код.
 */
export function deviceTag(key: Uint8Array, attemptId: string, deviceId: string): string {
  return createHmac("sha256", key).update(`device\0${attemptId}\0${deviceId}`).digest("hex");
}

/** Короткий код із відбитка — лише для очей: той самий на телефоні учня й в учителя. Перевіряється повний відбиток. */
export function deviceCode(tag: string): string {
  return String(parseInt(tag.slice(0, 8), 16) % 10_000).padStart(4, "0");
}
