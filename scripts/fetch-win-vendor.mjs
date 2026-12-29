/**
 * Завантажує для інсталятора Windows: Node 22 (node.exe) і llama-server
 * (Vulkan і процесор; з `--cuda` — ще CUDA 12.4) з офіційних релізів, звіряє
 * SHA-256 і кладе лише потрібне в build/vendor/win. Кеш — build/vendor-cache.
 *
 * CUDA за замовчуванням не беремо: її бібліотеки — ~1 ГБ, і інсталятор упирається
 * в межу NSIS (2 ГБ). Vulkan на RTX 4060 теж рахує на відеокарті.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, createReadStream, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";

const root = join(import.meta.dirname, "..");
const cache = join(root, "build/vendor-cache");
const out = join(root, "build/vendor/win");
const LLAMA = "b11719";
const NODE = "22.23.3";
const gh = (f) => `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA}/${f}`;
const FILES = [
  { url: `https://nodejs.org/dist/v${NODE}/node-v${NODE}-win-x64.zip`, sha: "2b0ff57b049cda1bbcea2240eec20467018713c1efe1f7360c2681859b90ed71", to: "node", pick: (n) => n.endsWith("/node.exe") },
  { url: gh(`llama-${LLAMA}-bin-win-cpu-x64.zip`), sha: "1b1234d208a8b851cc27cd3d96b850d1547a4e5cfc5cd75f0a9fdd1d4c5bea20", to: "llama/cpu" },
  { url: gh(`llama-${LLAMA}-bin-win-vulkan-x64.zip`), sha: "08dde7f4133443ac629431c35f0435e267ca73251fc002cb95e10625424e2963", to: "llama/vulkan" },
  { url: gh(`llama-${LLAMA}-bin-win-cuda-12.4-x64.zip`), sha: "3a7c399487a315cad888cd5394f1e144993ec25676148930cf2069a6c2fd6360", to: "llama/cuda" },
  { url: gh("cudart-llama-bin-win-cuda-12.4-x64.zip"), sha: "8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6", to: "llama/cuda" },
];
// З llama — лише сервер і бібліотеки; решта утиліт інсталятору не потрібна.
const llamaPick = (n) => /(^|\/)llama-server\.exe$/i.test(n) || /\.dll$/i.test(n);

async function sha256(file) {
  const h = createHash("sha256");
  await pipeline(createReadStream(file), h);
  return h.digest("hex");
}

mkdirSync(cache, { recursive: true });
rmSync(out, { recursive: true, force: true });
const withCuda = process.argv.includes("--cuda");
for (const f of FILES.filter((x) => withCuda || !x.to.endsWith("cuda"))) {
  const zip = join(cache, f.url.split("/").pop());
  if (!existsSync(zip) || (await sha256(zip)) !== f.sha) {
    console.log("завантажую", f.url);
    const res = await fetch(f.url);
    if (!res.ok) throw new Error(`${res.status} ${f.url}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(zip));
  }
  const got = await sha256(zip);
  if (got !== f.sha) throw new Error(`Контрольна сума не збіглася: ${zip}\n${got}\n${f.sha}`);
  const tmp = join(cache, "x-" + Date.now());
  execFileSync("unzip", ["-q", "-o", zip, "-d", tmp]);
  const pick = f.pick ?? llamaPick;
  const walk = (d, rel = "") => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name), `${rel}${e.name}/`) : [`${rel}${e.name}`]));
  const dest = join(out, f.to);
  mkdirSync(dest, { recursive: true });
  for (const rel of walk(tmp).filter((n) => pick("/" + n))) cpSync(join(tmp, rel), join(dest, rel.split("/").pop()));
  rmSync(tmp, { recursive: true, force: true });
  console.log("✓", f.to, readdirSync(dest).length, "файлів");
}
