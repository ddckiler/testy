/**
 * Комплект на флешку: учитель ставить програму сам.
 *
 *   node scripts/usb-kit.mjs         → build/usb: інсталятор, модель ШІ з .sha256, інструкція PDF, відео-інструкція, «Спробувати»;
 *                                       build/usb.sha256 — суми всіх файлів, щоб звірити копію на флешці
 *   node scripts/usb-kit.mjs --pdf   → лише build/Інструкція.pdf, щоб переглянути (інсталятор не потрібен)
 *   node scripts/usb-kit.mjs --check /Volumes/FLESHKA → звіряє флешку з build/usb.sha256
 *
 * Флешка — exFAT або NTFS: модель більша за 4 ГБ (межа FAT32). Модель лежить у корені флешки
 * разом з .sha256 — програма знаходить і копіює її сама.
 */
import { chromium } from "@playwright/test";
import { createHash } from "node:crypto";
import { copyFileSync, createReadStream, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { pipeline } from "node:stream/promises";

const root = join(import.meta.dirname, "..");
const out = join(root, "build/usb");
const sums = join(root, "build/usb.sha256");
const modelName = "gemma-4-E4B_q4_0-it.gguf";
const model = join(homedir(), ".cache/testy/models", modelName);
const PDF_NAME = "Інструкція — почніть тут.pdf";
/** Відео-інструкція — node scripts/video/record.mjs. */
const video = join(root, "build/video/Ухилес27 — відео-інструкція.mp4");
const VIDEO_NAME = "Відео-інструкція.mp4";
const args = process.argv.slice(2);

async function sha256(file) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

// ---------- звірка флешки ----------
if (args[0] === "--check") {
  const drive = args[1];
  if (!drive || !existsSync(drive)) throw new Error("Вкажіть флешку: node scripts/usb-kit.mjs --check /Volumes/НАЗВА");
  const want = readFileSync(sums, "utf8").trim().split("\n").map((l) => l.match(/^([0-9a-f]{64})  (.+)$/)).filter(Boolean);
  let bad = 0;
  for (const [, sum, rel] of want) {
    const f = join(drive, rel);
    const ok = existsSync(f) && (await sha256(f)) === sum;
    if (!ok) bad++;
    console.log(`${ok ? "✓" : "✕"} ${rel}`);
  }
  console.log(bad ? `✕ на флешці ${bad} файл(ів) відсутні чи пошкоджені` : `✓ флешка збігається з комплектом (${want.length} файлів)`);
  process.exit(bad ? 1 : 0);
}

// ---------- інструкція: markdown → HTML у стилі А з картинками → PDF ----------
async function instructionPdf(target, installerName) {
  let md = readFileSync(join(root, "docs/instrukciya-vchytelia.md"), "utf8");
  if (installerName) md = md.replace(/Testy-Setup-[\d.]+\.exe/g, installerName);
  const fileUrl = (p) => "file://" + p.split("/").map(encodeURIComponent).join("/").replace(/^file:\/\/%2F/, "file:///");
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`(.+?)`/g, "<code>$1</code>");
  let html = "";
  let list = null;
  for (const line of md.split("\n")) {
    const h = line.match(/^(#{1,3}) (.*)/), ol = line.match(/^\d+\. (.*)/), ul = line.match(/^- (.*)/), img = line.match(/^!\[(.*?)\]\((.*?)\)\s*$/);
    if ((ol || ul) && list !== (ol ? "ol" : "ul")) {
      if (list) html += `</${list}>`;
      list = ol ? "ol" : "ul";
      const start = ol ? Number(line.match(/^(\d+)\./)[1]) : 1;
      html += ol && start > 1 ? `<ol start="${start}">` : `<${list}>`;
    }
    if (!ol && !ul && list && line.trim()) {
      html += `</${list}>`;
      list = null;
    }
    if (h) html += `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`;
    else if (img) {
      const phone = /uchen|pered|zheton|moi-vidpovidi/.test(img[2]);
      html += `<figure class="${phone ? "phone" : "wide"}"><img src="${fileUrl(join(root, "docs", img[2]))}" alt="${esc(img[1])}"><figcaption>${esc(img[1])}</figcaption></figure>`;
    } else if (ol || ul) html += `<li>${inline((ol ?? ul)[1])}</li>`;
    else if (line.trim()) html += `<p>${inline(line)}</p>`;
  }
  if (list) html += `</${list}>`;
  const font = (f) => fileUrl(join(root, "src/fonts", f));
  const page = `<!doctype html><html lang="uk"><head><meta charset="utf-8"><style>
@font-face{font-family:"Rubik Dirt";src:url(${font("rubik-dirt.woff2")})}
@font-face{font-family:"Plex";src:url(${font("plex-sans-400.woff2")});font-weight:400}
@font-face{font-family:"Plex";src:url(${font("plex-sans-600.woff2")});font-weight:600}
@font-face{font-family:"Plex";src:url(${font("plex-sans-700.woff2")});font-weight:700}
@font-face{font-family:"Mono";src:url(${font("plex-mono-600.woff2")});font-weight:600}
body{margin:0;font:12.5px/1.5 Plex,Arial,sans-serif;color:#22261B}
h1{font:400 30px/1.05 "Rubik Dirt",sans-serif;color:#2F3820;text-transform:uppercase;margin:0 0 10px}
h2{font:400 19px/1.1 "Rubik Dirt",sans-serif;color:#2F3820;text-transform:uppercase;margin:18px 0 6px;padding-top:8px;border-top:2px dashed #B9AA82;break-after:avoid}
p,li{margin:3px 0}
ol,ul{padding-left:20px;margin:4px 0}
b{font-weight:700}
code{font:600 11px Mono,monospace;background:#F6E4B4;padding:0 4px;border-radius:3px}
figure{margin:8px 0 12px;break-inside:avoid;text-align:center}
figure img{border:1.5px solid #B9AA82;border-radius:8px}
figure.wide img{width:100%;max-height:105mm;object-fit:contain}
figure.phone img{max-height:100mm}
figcaption{font:600 10px Mono,monospace;letter-spacing:.12em;text-transform:uppercase;color:#5E604F;margin-top:3px}
</style></head><body>${html}</body></html>`;
  const tmp = join(root, "build/instrukciya-pdf");
  mkdirSync(tmp, { recursive: true });
  writeFileSync(join(tmp, "index.html"), page);
  const browser = await chromium.launch();
  const p = await browser.newPage();
  await p.goto(fileUrl(join(tmp, "index.html")));
  await p.evaluate(() => document.fonts.ready);
  await p.pdf({ path: target, format: "A4", printBackground: true, margin: { top: "14mm", bottom: "14mm", left: "15mm", right: "15mm" } });
  await browser.close();
}

if (args[0] === "--pdf") {
  await instructionPdf(join(root, "build/Інструкція.pdf"));
  console.log("build/Інструкція.pdf");
  process.exit(0);
}

// ---------- повний комплект ----------
const installer = existsSync(join(root, "build/dist")) ? readdirSync(join(root, "build/dist")).find((f) => /^Testy-Setup-.*\.exe$/.test(f)) : null;
if (!installer) throw new Error("Спершу зберіть інсталятор (scripts/package-win.mjs)");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
if (installer !== `Testy-Setup-${pkg.version}.exe`) throw new Error(`Інсталятор ${installer} не тієї версії: у package.json ${pkg.version}. Зберіть заново.`);
if (!existsSync(model)) throw new Error(`Немає моделі ${model}`);
if (!existsSync(video)) throw new Error("Спершу запишіть відео-інструкцію: node scripts/video/record.mjs");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
copyFileSync(join(root, "build/dist", installer), join(out, installer));
// Модель — жорстким посиланням (той самий диск), щоб не дублювати 5 ГБ; на флешку копіюється як звичайний файл.
try {
  linkSync(model, join(out, modelName));
} catch {
  copyFileSync(model, join(out, modelName));
}
const sum = readFileSync(join(homedir(), ".cache/testy/models/SHA256SUMS"), "utf8").split("\n").find((l) => l.endsWith(modelName));
if (!sum) throw new Error("Немає контрольної суми моделі");
writeFileSync(join(out, `${modelName}.sha256`), sum + "\n");

// «Спробувати»: презентація, PDF і готові банки — тест без очікування на ШІ.
const tryDir = join(out, "Спробувати");
mkdirSync(tryDir);
copyFileSync(join(root, "tests/fixtures/decks/fotosyntez.pptx"), join(tryDir, "Фотосинтез.pptx"));
copyFileSync(join(root, "tests/fixtures/decks/khmelnychchyna.pdf"), join(tryDir, "Хмельниччина.pdf"));
for (const f of readdirSync(join(root, "kit/sprobuvaty"))) copyFileSync(join(root, "kit/sprobuvaty", f), join(tryDir, f));

await instructionPdf(join(out, PDF_NAME), installer);
copyFileSync(video, join(out, VIDEO_NAME));

// Суми всіх файлів комплекту — звірити копію на флешці перед відправкою (--check).
const lines = [];
for (const f of walk(out).sort()) lines.push(`${await sha256(f)}  ${relative(out, f)}`);
writeFileSync(sums, lines.join("\n") + "\n");
const size = walk(out).reduce((n, f) => n + statSync(f).size, 0);
console.log(`build/usb (${(size / 2 ** 30).toFixed(2)} ГБ): ${readdirSync(out).join(", ")}`);
console.log("суми: build/usb.sha256; звірити флешку: node scripts/usb-kit.mjs --check /Volumes/НАЗВА");
