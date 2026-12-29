/**
 * Знімки екрана запуску для інструкції: копіювання ШІ з флешки і «Готово до роботи».
 * Справжній splash.html зі шрифтами, а місток Electron підмінено статусами по черзі.
 * `node scripts/shots-splash.mjs` → docs/instrukciya/00-model.jpg, 00-zapusk.jpg
 */
import { chromium } from "@playwright/test";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const tmp = join(root, "build/splash-shots");
rmSync(tmp, { recursive: true, force: true });
mkdirSync(join(tmp, "fonts"), { recursive: true });
for (const f of ["rubik-dirt.woff2", "plex-sans-400.woff2", "plex-sans-600.woff2", "plex-mono-600.woff2"]) cpSync(join(root, "src/fonts", f), join(tmp, "fonts", f));
const bridge = (statuses) => `<script>window.testy={onStatus(cb){const s=${JSON.stringify(statuses)};s.forEach((x,i)=>setTimeout(()=>cb(x),50*i))},onNeedModel(){},chooseModel:async()=>"ok"};</script>`;
const html = readFileSync(join(root, "src/desktop/splash.html"), "utf8");
const shots = [
  ["00-model", ["Знайшов модель ШІ на флешці E:. Копіюю…", "Копіюю модель: 60%"]],
  ["00-zapusk", ["Копіюю модель: 100%", "Перевіряю, що модель скопіювалася без помилок…", "Запускаю ШІ на відеокарті…", "Запускаю програму…", "Відкриваю програму…"]],
];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
for (const [name, statuses] of shots) {
  writeFileSync(join(tmp, "index.html"), html.replace("<script>", bridge(statuses) + "<script>"));
  await page.goto(`file://${join(tmp, "index.html")}`);
  await page.waitForTimeout(1600);
  await page.screenshot({ path: join(root, "docs/instrukciya", `${name}.jpg`), type: "jpeg", quality: 82 });
}
await browser.close();
console.log("docs/instrukciya/00-model.jpg, 00-zapusk.jpg");
