import { createHash } from "node:crypto";

/**
 * Короткий код телефона, що проситься під зайняте ім'я: той самий на телефоні учня й в учителя.
 * Учитель звіряє його й дозволяє саме цей телефон, а не той, що встиг попроситися останнім.
 */
export function deviceCode(attemptId: string, deviceId: string): string {
  const n = createHash("sha256").update(`${attemptId}\0${deviceId}`).digest().readUInt32BE(0);
  return String(n % 10_000).padStart(4, "0");
}
