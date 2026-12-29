import { createHash } from "node:crypto";

/** Повний відбиток телефона, що проситься під зайняте ім'я: за ним учитель дозволяє саме цей телефон. */
export function deviceTag(attemptId: string, deviceId: string): string {
  return createHash("sha256").update(`${attemptId}\0${deviceId}`).digest("hex");
}

/**
 * Короткий код із відбитка — лише для очей: той самий на телефоні учня й в учителя. Дозвіл перевіряє
 * повний відбиток, а підбирати телефон із таким самим кодом не дає ліміт DEVICE.
 */
export function deviceCode(tag: string): string {
  return String(parseInt(tag.slice(0, 8), 16) % 10_000).padStart(4, "0");
}
