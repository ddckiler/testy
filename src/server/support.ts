import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { arch, cpus, freemem, platform, release, totalmem } from "node:os";
import { join } from "node:path";

import { strToU8, zipSync } from "fflate";

import pkg from "../../package.json";

import { BRAND } from "@/lib/brand";
import { answerSeconds, approx, bankMinutes } from "@/lib/system/estimate";

import { dataDir } from "./paths";
import { lastSystemCheck } from "./system-check";

export const APP_VERSION: string = pkg.version;

const MB = 2 ** 20;
/** Кінець журналу: найсвіжіше — у кінці, а весь файл може бути завеликим для месенджера. */
const tail = (file: string, bytes = 2 * MB) => {
  const data = readFileSync(file);
  return data.length > bytes ? data.subarray(data.length - bytes) : data;
};

/**
 * Журнали для підтримки одним архівом: учитель надсилає його в месенджері, якщо щось пішло
 * не так. Лише журнали процесів і відомості про комп'ютер — без бази, учнів і PIN-ів.
 */
export function supportBundle(now = new Date()): Uint8Array {
  const dir = dataDir();
  const logs = join(dir, "logs");
  const files: Record<string, Uint8Array> = {};
  if (existsSync(logs)) for (const f of readdirSync(logs)) if (f.endsWith(".log")) files[`logs/${f}`] = tail(join(logs, f));
  const desktop = join(dir, "desktop.json");
  const prefs = existsSync(desktop) ? (JSON.parse(readFileSync(desktop, "utf8")) as { backend?: string }) : {};
  const check = lastSystemCheck();
  const info = [
    `${BRAND} ${APP_VERSION}`,
    `Знято: ${now.toISOString()}`,
    `Система: ${platform()} ${release()} ${arch()}`,
    `Процесор: ${cpus()[0]?.model ?? "?"} × ${cpus().length}`,
    `Пам'ять: ${Math.round(totalmem() / 2 ** 30)} ГБ, вільно ${Math.round(freemem() / 2 ** 30)} ГБ`,
    `ШІ працює на: ${prefs.backend ?? "ще не запускався"}`,
    `Оцінка системи: ${check ? `ШІ ${check.tokensPerSec} токенів/с (${check.backend}, ${check.at.slice(0, 10)}); тест 10 + 1 ${approx(bankMinutes(check, 10, 1))}, письмова відповідь ${approx(answerSeconds(check) / 60)}` : "ще не було"}`,
    `База: ${existsSync(join(dir, "testy.db")) ? `${Math.round(statSync(join(dir, "testy.db")).size / MB)} МБ` : "немає"}`,
  ].join("\n");
  files["info.txt"] = strToU8(info + "\n");
  return zipSync(files);
}
