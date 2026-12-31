/**
 * Інсталятор Windows. electron-builder викидає node_modules з extraResources
 * (і фільтри цього не змінюють), тож: 1) розпакована програма (--dir),
 * 2) node_modules вчителя й серверів докладаємо самі, 3) NSIS з готової теки
 * (--prepackaged). Перед цим: fetch-win-vendor.mjs і build-desktop.mjs --platform win32.
 */
import { execSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const dist = join(root, "build/dist");
const unpacked = join(dist, "win-unpacked");
const builder = "npx electron-builder --projectDir build/app --config ../electron-builder.json --win --x64";
const sh = (cmd) => execSync(cmd, { cwd: root, stdio: "inherit" });

rmSync(dist, { recursive: true, force: true });
sh(`${builder} --dir`);
for (const part of ["teacher", "server"]) {
  const from = join(root, "build/res", part, "node_modules");
  const to = join(unpacked, "resources", part, "node_modules");
  if (!existsSync(from)) throw new Error(`немає ${from}`);
  cpSync(from, to, { recursive: true, filter: (src) => !src.includes(`${"/"}.bin`) });
}
for (const f of ["resources/server/node_modules/better-sqlite3/build/Release/better_sqlite3.node", "resources/teacher/node_modules/better-sqlite3/build/Release/better_sqlite3.node", "resources/node/node.exe", "resources/llama/vulkan/llama-server.exe", "resources/llama/cpu/llama-server.exe", "resources/teacher/server.js", "resources/server/pupil.mjs", "resources/server/worker.mjs", "resources/server/node_modules/pravopys/dict/uk_UA.dic.gz", "resources/server/node_modules/hunspell-wasm/wasm/hunspell.wasm"])
  if (!existsSync(join(unpacked, f))) throw new Error(`в інсталяторі бракує ${f}`);
// Нічого зайвого поруч із сервером учителя: внутрішні документи й бази розробки не мають поїхати до людей.
const extra = readdirSync(join(unpacked, "resources/teacher")).filter((n) => ![".next", "node_modules", "package.json", "server.js"].includes(n));
if (extra.length) throw new Error(`зайве в інсталяторі: ${extra.join(", ")}`);
// Кожен нативний модуль в інсталяторі — Windows x64 DLL (з Mac сюди потрапити не має нічого).
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".node") ? [join(d, e.name)] : []));
for (const f of walk(join(unpacked, "resources"))) {
  const head = readFileSync(f).subarray(0, 2).toString("latin1");
  if (head !== "MZ") throw new Error(`не Windows-модуль в інсталяторі: ${f}`);
}
sh(`${builder} --prepackaged "${unpacked}"`);
console.log("готово:", join(dist, "Testy-Setup-*.exe"));
