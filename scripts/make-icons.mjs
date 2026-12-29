/**
 * Значки програми зі стилю А (компас з екрана запуску): build-res/icon.png — ярлик і
 * інсталятор Windows (electron-builder сам робить .ico), src/desktop/tray.png — біля годинника.
 * `node scripts/make-icons.mjs`
 */
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const svg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 256 256">
  <rect x="8" y="8" width="240" height="240" rx="56" fill="#2F3820"/>
  <circle cx="128" cy="128" r="92" fill="#EDE6D3" stroke="#E3B23C" stroke-width="10"/>
  <path d="M128 44l22 84h-44z" fill="#A6261C"/>
  <path d="M128 212l-22-84h44z" fill="#2F3820"/>
  <circle cx="128" cy="128" r="16" fill="#E3B23C" stroke="#2F3820" stroke-width="6"/>
</svg>`;

const browser = await chromium.launch();
for (const [size, out] of [
  [256, "build-res/icon.png"],
  [48, "build/icon-48.png"],
  [32, "src/desktop/tray.png"],
]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg(size)}</body></html>`);
  await page.screenshot({ path: join(root, out), omitBackground: true });
  await page.close();
}
await browser.close();

// testy.ico для ярликів Windows: PNG усередині ICO (Windows Vista+), 256, 48 і 32 пікселі.
const pngs = ["build-res/icon.png", "build/icon-48.png", "src/desktop/tray.png"].map((f) => readFileSync(join(root, f)));
const sizes = [256, 48, 32];
const head = Buffer.alloc(6 + 16 * pngs.length);
head.writeUInt16LE(0, 0);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(pngs.length, 4);
let offset = head.length;
pngs.forEach((png, i) => {
  const e = 6 + 16 * i;
  head.writeUInt8(sizes[i] === 256 ? 0 : sizes[i], e);
  head.writeUInt8(sizes[i] === 256 ? 0 : sizes[i], e + 1);
  head.writeUInt16LE(1, e + 4);
  head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(png.length, e + 8);
  head.writeUInt32LE(offset, e + 12);
  offset += png.length;
});
writeFileSync(join(root, "build-res/testy.ico"), Buffer.concat([head, ...pngs]));
console.log("значки: build-res/icon.png, build-res/testy.ico, src/desktop/tray.png");
