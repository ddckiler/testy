import { randomBytes } from "node:crypto";

import type { Db } from "./db";

/**
 * Ключ підпису кук (вчителя й учнів): 32 випадкові байти в `Setting`,
 * створюються під час першого запуску. Учительський сервер і сервер учня
 * стартують одночасно — хто перший створив, того ключ і беремо.
 */
export async function getSigningKey(db: Db): Promise<Uint8Array> {
  const existing = await db.setting.findUnique({ where: { key: "signing_key" } });
  if (existing) return new Uint8Array(Buffer.from(existing.value, "base64"));
  try {
    await db.setting.create({ data: { key: "signing_key", value: randomBytes(32).toString("base64") } });
  } catch {
    /* інший процес встиг першим */
  }
  const row = await db.setting.findUniqueOrThrow({ where: { key: "signing_key" } });
  return new Uint8Array(Buffer.from(row.value, "base64"));
}
