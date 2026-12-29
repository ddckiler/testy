"use server";

import { revalidatePath } from "next/cache";

import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { HOTSPOT_PASSWORD, HOTSPOT_SSID, hotspotSupported, newHotspotConfig, startHotspot, stopHotspot, type HotspotConfig } from "@/server/hotspot";

/** Назва й пароль Wi-Fi ноутбука — одні й ті самі щоуроку, щоб телефони підключалися самі. */
export async function hotspotConfig(): Promise<HotspotConfig> {
  const db = await getDb();
  const saved = await db.setting.findUnique({ where: { key: "hotspot" } });
  if (saved) {
    const c = JSON.parse(saved.value) as HotspotConfig;
    if (HOTSPOT_SSID.test(c.ssid) && HOTSPOT_PASSWORD.test(c.password)) return c;
  }
  const fresh = newHotspotConfig();
  await db.setting.upsert({ where: { key: "hotspot" }, create: { key: "hotspot", value: JSON.stringify(fresh) }, update: { value: JSON.stringify(fresh) } });
  return fresh;
}

/** Кнопка «Роздати Wi-Fi з ноутбука»: вмикає чи вимикає точку доступу. */
export async function toggleHotspot(form: FormData): Promise<void> {
  await requireTeacher();
  if (!hotspotSupported()) return;
  if (form.get("on") === "1") startHotspot(await hotspotConfig());
  else stopHotspot();
  revalidatePath(String(form.get("back") || "/"));
}
