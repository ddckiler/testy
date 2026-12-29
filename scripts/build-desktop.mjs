/**
 * Збирає програму:
 *   build/app/            — лише оболонка Electron (desktop/, package.json без залежностей)
 *   build/res/teacher/    — Next.js standalone (вчитель)
 *   build/res/server/     — сервер учня і worker (esbuild) + нативні залежності + міграції
 *   build/res/pupil-static/ — сторінка учня
 * Ресурси й vendor (node, llama) їдуть в інсталятор як є (extraResources):
 * electron-builder не чіпає їхніх node_modules.
 * `node scripts/build-desktop.mjs [--platform win32|darwin]`. Для win32 нативний
 * модуль бази підміняється збіркою під Windows x64 (prebuild-install).
 */
import { build } from "esbuild";
import { execSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const out = join(root, "build", "res");
const shell = join(root, "build", "app");
const platform = process.argv.includes("--platform") ? process.argv[process.argv.indexOf("--platform") + 1] : process.platform;
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
const versionOf = (name) => lock.packages[`node_modules/${name}`].version;
const sh = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: "inherit", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } });

rmSync(out, { recursive: true, force: true });
rmSync(shell, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1. Вчитель: Next standalone + статика (без даних розробки).
sh("npx next build");
// verbatimSymlinks: Next кладе в .next/node_modules відносні посилання на пакети (better-sqlite3-<хеш>);
// без цього cpSync робить їх абсолютними — на теку розробки з Mac-збіркою модуля.
cpSync(join(root, ".next/standalone"), join(out, "teacher"), { recursive: true, verbatimSymlinks: true, filter: (src) => !src.includes("/data/") && !src.endsWith("/data") });
cpSync(join(root, ".next/static"), join(out, "teacher/.next/static"), { recursive: true });
// sharp (оптимізація картинок Next) не потрібен — images.unoptimized; він ще й зібраний лише під цю машину.
for (const dir of ["node_modules/sharp", "node_modules/@img"]) rmSync(join(out, "teacher", dir), { recursive: true, force: true });
// Трасування Next тягне в standalone всю теку проєкту (документи, тести, демо-базу, попередні збірки), і
// outputFileTracingExcludes цього не спиняє. Тому лишаємо тільки те, з чого сервер справді працює.
const TEACHER_KEEP = new Set([".next", "node_modules", "package.json", "server.js"]);
for (const name of readdirSync(join(out, "teacher"))) if (!TEACHER_KEEP.has(name)) rmSync(join(out, "teacher", name), { recursive: true, force: true });

// 2. Сервер учня і worker — по одному файлу, нативне й pdf.js — окремо.
const banner = { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' };
for (const [entry, file] of [["src/pupil/server.ts", "pupil.mjs"], ["src/worker/main.ts", "worker.mjs"]]) {
  await build({ entryPoints: [join(root, entry)], outfile: join(out, "server", file), bundle: true, platform: "node", format: "esm", target: "node22", external: ["better-sqlite3", "pdfjs-dist", "tesseract.js", "@tesseract.js-data/ukr", "@tesseract.js-data/eng", "hunspell-asm"], banner, logLevel: "warning", legalComments: "none" });
}
writeFileSync(join(out, "server/package.json"), JSON.stringify({ name: "testy-server", private: true, type: "module", dependencies: Object.fromEntries(["better-sqlite3", "pdfjs-dist", "tesseract.js", "@tesseract.js-data/ukr", "@tesseract.js-data/eng", "hunspell-asm"].map((n) => [n, versionOf(n)])) }, null, 1));
// Під Windows npm має брати необов'язкові пакети для win32-x64 (напр. @napi-rs/canvas від pdf.js), а не для Мака.
sh(`npm install --omit=dev --no-audit --no-fund${platform === "win32" ? " --os=win32 --cpu=x64" : ""}`, join(out, "server"));
cpSync(join(root, "prisma/migrations"), join(out, "server/prisma/migrations"), { recursive: true });
// Словник правопису (Hunspell uk_UA, MPL 1.1) — worker знаходить його за TESTY_DICT_DIR.
cpSync(join(root, "src/dict"), join(out, "server/dict"), { recursive: true });

// 3. Сторінка учня.
sh("node scripts/build-pupil.mjs");
cpSync(join(root, "dist/pupil"), join(out, "pupil-static"), { recursive: true });

// 4. Оболонка.
await build({ entryPoints: [join(root, "src/desktop/main.ts")], outfile: join(shell, "desktop/main.cjs"), bundle: true, platform: "node", format: "cjs", target: "node22", external: ["electron"], logLevel: "warning" });
await build({ entryPoints: [join(root, "src/desktop/preload.cts")], outfile: join(shell, "desktop/preload.cjs"), bundle: true, platform: "node", format: "cjs", target: "node22", external: ["electron"], logLevel: "warning" });
cpSync(join(root, "src/desktop/splash.html"), join(shell, "desktop/splash.html"));
// Шрифти стилю А для екрана запуску — поруч із ним, без інтернету.
for (const f of ["rubik-dirt.woff2", "plex-sans-400.woff2", "plex-sans-600.woff2", "plex-mono-600.woff2"]) cpSync(join(root, "src/fonts", f), join(shell, "desktop/fonts", f));
// Значок біля годинника (меню «Відкрити / Журнали / Вийти»); значки — scripts/make-icons.mjs.
cpSync(join(root, "src/desktop/tray.png"), join(shell, "desktop/tray.png"));
writeFileSync(join(shell, "package.json"), JSON.stringify({ name: "testy", productName: "Ухилес27", version: pkg.version, description: "Тести для класу з власної презентації, без інтернету", author: "Dmytro", main: "desktop/main.cjs", private: true, dependencies: {} }, null, 1));

// 4б. Налаштування electron-builder з явними шляхами під цільову платформу.
const os = platform === "win32" ? "win" : platform === "darwin" ? "mac" : "linux";
const res = (p) => join(root, "build", p);
const config = {
  appId: "ua.dmytro.testy",
  productName: "Ухилес27",
  executableName: "Testy",
  electronVersion: lock.packages["node_modules/electron"].version,
  directories: { app: shell, output: res("dist") },
  asar: true,
  npmRebuild: false,
  nodeGypRebuild: false,
  buildDependenciesFromSource: false,
  files: ["**/*"],
  extraResources: [
    // node_modules electron-builder у ресурсах без явного фільтра пропускає.
    { from: res("res/teacher"), to: "teacher", filter: ["**/*", "**/node_modules/**/*", "**/.next/**/*"] },
    { from: res("res/server"), to: "server", filter: ["**/*", "**/node_modules/**/*"] },
    { from: res("res/pupil-static"), to: "pupil-static", filter: ["**/*"] },
    { from: res(`vendor/${os}/node`), to: "node", filter: ["**/*"] },
    { from: res(`vendor/${os}/llama`), to: "llama", filter: ["**/*"] },
    // Значок для ярликів: електронний .exe ми не переписуємо (signAndEditExecutable: false).
    { from: join(root, "build-res/testy.ico"), to: "testy.ico" },
  ],
  win: { target: [{ target: "nsis", arch: ["x64"] }], signAndEditExecutable: false, icon: join(root, "build-res/icon.png") },
  nsis: { oneClick: false, perMachine: true, allowToChangeInstallationDirectory: true, createDesktopShortcut: "always", shortcutName: "Ухилес27", include: join(root, "build-res/installer.nsh"), artifactName: "Testy-Setup-${version}.exe" },
  mac: { target: [{ target: "dir" }], identity: null },
};
writeFileSync(join(root, "build/electron-builder.json"), JSON.stringify(config, null, 1));

// 5. Під Windows — нативний модуль бази для Windows x64 і Node 22 (той, що їде в resources/node).
if (platform === "win32") {
  const nodeVersion = process.env.TESTY_WIN_NODE ?? "22.22.2";
  for (const dir of [join(out, "server/node_modules/better-sqlite3"), join(out, "teacher/node_modules/better-sqlite3")]) {
    if (!existsSync(dir)) continue;
    rmSync(join(dir, "build"), { recursive: true, force: true });
    sh(`npx --yes prebuild-install@7.1.3 --platform win32 --arch x64 --runtime node --target ${nodeVersion} --verbose`, dir);
  }
}
// 6. Посилання з .next/node_modules замінюємо справжніми копіями (уже з потрібною збіркою модуля):
//    інсталятори й копіювання на флешку посилань не переносять.
const nextModules = join(out, "teacher/.next/node_modules");
const materialize = (dir) => {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = lstatSync(p);
    if (st.isSymbolicLink()) {
      const real = realpathSync(p);
      rmSync(p);
      cpSync(real, p, { recursive: true });
    } else if (st.isDirectory() && name.startsWith("@")) materialize(p);
  }
};
materialize(nextModules);
console.log(`build/app і build/res готово (${platform}); далі: npx electron-builder --projectDir build/app --config ../electron-builder.json --${os === "win" ? "win --x64" : "mac --dir"}`);
