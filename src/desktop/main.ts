/**
 * Оболонка програми (Electron): вікно вчителя, трей і запуск усіх процесів.
 * Сервери йдуть окремим Node (resources/node), а не Node з Electron: так
 * нативний модуль бази той самий, що в розробці й тестах. Electron — лише
 * вікно, запускач і нагляд.
 */
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, powerSaveBlocker, shell, Tray } from "electron";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { pipeline } from "node:stream/promises";

import { BRAND } from "../lib/brand";

const isWin = process.platform === "win32";
// Упаковано: усе в resources/ (teacher, server, pupil-static, node, llama). Розробка: build/res і build/vendor/<os>.
const resRoot = app.isPackaged ? process.resourcesPath : join(__dirname, "..", "..", "res");
const vendor = app.isPackaged ? process.resourcesPath : join(__dirname, "..", "..", "vendor", isWin ? "win" : process.platform === "darwin" ? "mac" : "linux");
const appRoot = resRoot;

function dataDir(): string {
  if (process.env.TESTY_DATA_DIR) return process.env.TESTY_DATA_DIR;
  if (isWin) return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Testy");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Testy");
  return join(homedir(), ".local", "share", "testy");
}
const DATA = dataDir();
const LOGS = join(DATA, "logs");
for (const d of [DATA, LOGS]) mkdirSync(d, { recursive: true });

/**
 * Модель — у теці лише з латиницею (C:\ProgramData\Testy\models): llama-server на Windows
 * може не відкрити шлях з кирилицею, а ім'я користувача буває «Василь». Інсталятор дає
 * всім користувачам право запису; якщо ні — тека користувача, як раніше.
 */
function modelsDir(): string {
  if (isWin) {
    const shared = join(process.env.ProgramData ?? "C:\\ProgramData", "Testy", "models");
    try {
      mkdirSync(shared, { recursive: true });
      // Права на теку Windows перевіряємо записом: accessSync бачить лише атрибут «тільки читання».
      writeFileSync(join(shared, ".probe"), "");
      return shared;
    } catch {
      /* немає прав — нижче тека користувача */
    }
  }
  const own = join(DATA, "models");
  mkdirSync(own, { recursive: true });
  return own;
}
const MODELS = modelsDir();

const TEACHER_PORT = 47800;
const LLM_PORT = 47801;
const nodeBin = existsSync(join(vendor, "node", isWin ? "node.exe" : "bin/node")) ? join(vendor, "node", isWin ? "node.exe" : "bin/node") : "node";

type Prefs = { backend?: string; llmKey?: string };
const prefsFile = join(DATA, "desktop.json");
const prefs: Prefs = existsSync(prefsFile) ? (JSON.parse(readFileSync(prefsFile, "utf8")) as Prefs) : {};
const savePrefs = () => writeFileSync(prefsFile, JSON.stringify(prefs, null, 1));
// Ключ доступу до моделі: її слухаємо лише ми — чужа програма на тому ж порту його не знає.
if (!prefs.llmKey) {
  prefs.llmKey = randomBytes(24).toString("hex");
  savePrefs();
}
const LLM_KEY = prefs.llmKey;

// ---------- процеси ----------
type Proc = { name: string; child?: ChildProcess; restarts: number[]; start: () => ChildProcess };
const procs: Proc[] = [];
let quitting = false;

function log(name: string) {
  const stream = createWriteStream(join(LOGS, `${name}.log`), { flags: "a" });
  stream.write(`\n=== ${new Date().toISOString()} ===\n`);
  return stream;
}

function supervise(name: string, start: () => ChildProcess): Proc {
  const p: Proc = { name, restarts: [], start };
  const run = () => {
    if (quitting || !procs.includes(p)) return;
    const child = start();
    const out = log(name);
    child.stdout?.pipe(out);
    child.stderr?.pipe(out);
    child.on("error", (err) => out.write(`${err.message}\n`));
    child.on("close", (code) => {
      out.end();
      if (quitting || !procs.includes(p)) return;
      const now = Date.now();
      p.restarts = p.restarts.filter((t) => now - t < 60_000);
      p.restarts.push(now);
      if (p.restarts.length > 5) return void dialog.showErrorBox(BRAND, `Процес «${name}» падає раз у раз (код ${code}). Журнал: ${join(LOGS, name + ".log")}`);
      setTimeout(run, 1000 * p.restarts.length);
    });
    p.child = child;
  };
  procs.push(p);
  run();
  return p;
}

function stopAll() {
  quitting = true;
  for (const p of procs) {
    const pid = p.child?.pid;
    if (!pid) continue;
    if (isWin) spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"]);
    else p.child?.kill("SIGTERM");
  }
}

const freePort = (port: number) =>
  new Promise<boolean>((resolve) => {
    const srv = createServer().once("error", () => resolve(false)).once("listening", () => srv.close(() => resolve(true)));
    srv.listen(port, "0.0.0.0");
  });

async function pickPupilPort(): Promise<number> {
  for (const p of [8080, 8081, 8088, 8090, 8888, 3080]) if (await freePort(p)) return p;
  return 8080;
}

async function waitFor(url: string, ms: number, alive: () => boolean = () => true): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end && alive()) {
    try {
      const r = await fetch(url, { redirect: "manual" });
      if (r.status < 500) return true;
    } catch {
      /* ще не піднявся */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// ---------- модель ----------
function findModel(): string | null {
  for (const dir of [MODELS, join(DATA, "models")]) {
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir).filter((f) => f.endsWith(".gguf"));
    if (files.length) return join(dir, files.sort()[0]);
  }
  return null;
}

/** Флешка з комплекту: файл моделі з контрольною сумою поруч — у корені будь-якого диска D:…Z:. */
function modelOnDrives(): string | null {
  if (!isWin) return null;
  for (const letter of "DEFGHIJKLMNOPQRSTUVWXYZ") {
    const root = `${letter}:\\`;
    try {
      const file = readdirSync(root).find((f) => f.endsWith(".gguf") && existsSync(join(root, f + ".sha256")));
      if (file) return join(root, file);
    } catch {
      /* диска немає чи він не готовий */
    }
  }
  return null;
}

async function sha256(file: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(file), hash);
  return hash.digest("hex");
}

/** Копіює модель з флешки в теку даних і звіряє суму з файлом `<модель>.sha256`, якщо він поруч. */
async function importModel(win: BrowserWindow, from: string): Promise<string> {
  const to = join(MODELS, basename(from));
  const total = statSync(from).size;
  const disk = statfsSync(MODELS);
  const free = Number(disk.bavail) * Number(disk.bsize);
  if (free < total + 300 * 2 ** 20) throw new Error(`На диску бракує місця для моделі: звільніть ще ${Math.ceil((total + 300 * 2 ** 20 - free) / 2 ** 30)} ГБ і спробуйте знову.`);
  let done = 0;
  const src = createReadStream(from);
  src.on("data", (chunk) => {
    done += chunk.length;
    win.webContents.send("status", `Копіюю модель: ${Math.round((100 * done) / total)}%`);
  });
  await pipeline(src, createWriteStream(to + ".part"));
  const sumFile = from + ".sha256";
  if (existsSync(sumFile)) {
    win.webContents.send("status", "Перевіряю, що модель скопіювалася без помилок…");
    const expected = readFileSync(sumFile, "utf8").trim().split(/\s+/)[0].toLowerCase();
    if ((await sha256(to + ".part")) !== expected) throw new Error("Модель скопіювалася з помилками. Спробуйте ще раз або іншу флешку.");
  }
  const { renameSync } = await import("node:fs");
  renameSync(to + ".part", to);
  return to;
}

// ---------- ШІ ----------
function llamaCandidates(): { backend: string; bin: string }[] {
  const exe = isWin ? "llama-server.exe" : "llama-server";
  const order = isWin ? ["cuda", "vulkan", "cpu"] : ["metal", "cpu"];
  const found = order.map((b) => ({ backend: b, bin: join(vendor, "llama", b, exe) })).filter((c) => existsSync(c.bin));
  // CPU міг зберегтися після тимчасового збою драйвера. На новому запуску знову пробуємо GPU.
  if (prefs.backend && prefs.backend !== "cpu") found.sort((a, b) => Number(b.backend === prefs.backend) - Number(a.backend === prefs.backend));
  if (!found.length) found.push({ backend: "path", bin: exe });
  return found;
}

/** Пробує CUDA, далі Vulkan, далі процесор: перший, що відповів на /health, і лишається. */
async function startLlm(model: string, onStatus: (s: string) => void): Promise<string | null> {
  // Модель від нашого попереднього запуску ще працює (приймає наш ключ) — беремо її, другу не стартуємо.
  // Будь-що інше на цьому порту не довіряємо: наш сервер не підніметься, і програма скаже про це.
  const ours = await fetch(`http://127.0.0.1:${LLM_PORT}/v1/models`, { headers: { authorization: `Bearer ${LLM_KEY}` } }).then((r) => r.ok).catch(() => false);
  if (ours) return "running";
  for (const { backend, bin } of llamaCandidates()) {
    onStatus(backend === "cuda" ? "Запускаю ШІ на відеокарті…" : backend === "cpu" ? "Запускаю ШІ на процесорі…" : "Запускаю ШІ…");
    let exited = false;
    const args = ["-m", model, "--host", "127.0.0.1", "--port", String(LLM_PORT), "-c", "16384", "-np", "2", "-fa", "auto", "--no-webui", "--reasoning", "off", "-s", "42", "--api-key", LLM_KEY];
    if (backend !== "cpu") args.push("-ngl", "99");
    const proc = supervise("llm", () => {
      const c = spawn(bin, args, { cwd: join(bin, ".."), windowsHide: true });
      c.on("exit", () => (exited = true));
      c.on("error", () => (exited = true));
      return c;
    });
    if (await waitFor(`http://127.0.0.1:${LLM_PORT}/health`, 120_000, () => !exited)) {
      prefs.backend = backend;
      savePrefs();
      return backend;
    }
    procs.splice(procs.indexOf(proc), 1);
    proc.child?.kill();
  }
  return null;
}

// ---------- сервери ----------
function serverEnv(pupilPort: number): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    TESTY_DATA_DIR: DATA,
    TESTY_MIGRATIONS: join(appRoot, "server", "prisma", "migrations"),
    // Словник правопису для складання питань (src/dict).
    TESTY_DICT_DIR: join(appRoot, "server", "dict"),
    TESTY_PUPIL_PORT: String(pupilPort),
    TESTY_PUPIL_STATIC: join(appRoot, "pupil-static"),
    TESTY_LLM: "live",
    TESTY_LLM_URL: `http://127.0.0.1:${LLM_PORT}`,
    TESTY_LLM_KEY: LLM_KEY,
  };
}

/** Спершу вчитель (він застосовує міграції), а коли відповів — учень. */
async function startServers(pupilPort: number): Promise<boolean> {
  const env = serverEnv(pupilPort);
  supervise("teacher", () => spawn(nodeBin, [join(appRoot, "teacher", "server.js")], { cwd: join(appRoot, "teacher"), env: { ...env, PORT: String(TEACHER_PORT), HOSTNAME: "127.0.0.1" }, windowsHide: true }));
  const up = await waitFor(`http://127.0.0.1:${TEACHER_PORT}/login`, 120_000);
  supervise("pupil", () => spawn(nodeBin, [join(appRoot, "server", "pupil.mjs")], { cwd: join(appRoot, "server"), env, windowsHide: true }));
  return up;
}

// ---------- вікно ----------
let win: BrowserWindow | null = null;
let tray: Tray | null = null;

async function boot() {
  // backgroundThrottling: згорнуте вікно не гальмує таймери — інакше про готові питання і учнів на уроці сторінка дізнавалася б раз на хвилину.
  win = new BrowserWindow({ width: 1280, height: 860, title: BRAND, show: true, autoHideMenuBar: true, webPreferences: { preload: join(__dirname, "preload.cjs"), backgroundThrottling: false } });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(`http://127.0.0.1:${TEACHER_PORT}`)) void shell.openExternal(url);
    return { action: "deny" };
  });
  await win.loadFile(join(__dirname, "splash.html"));
  const status = (s: string) => win?.webContents.send("status", s);

  let model = findModel();
  if (!model) {
    // Комплект з флешки: модель знаходимо самі, без вікна вибору файлу.
    const found = modelOnDrives();
    if (found) {
      status(`Знайшов модель ШІ на флешці ${found.slice(0, 2)}. Копіюю…`);
      model = await importModel(win, found).catch((err: unknown) => {
        status(err instanceof Error ? err.message : String(err));
        return null;
      });
    }
  }
  if (!model) {
    status("Потрібен файл моделі ШІ (.gguf) з флешки.");
    // Помилка копіювання (зайнята флешка, бракує місця) — пояснюємо і даємо спробувати знову.
    model = await new Promise<string | null>((resolve) => {
      ipcMain.handle("choose-model", async () => {
        const r = await dialog.showOpenDialog(win!, { title: "Файл моделі ШІ", filters: [{ name: "Модель ШІ", extensions: ["gguf"] }], properties: ["openFile"] });
        if (r.canceled || !r.filePaths[0]) {
          ipcMain.removeHandler("choose-model");
          resolve(null);
          return "skip";
        }
        try {
          const done = await importModel(win!, r.filePaths[0]);
          ipcMain.removeHandler("choose-model");
          resolve(done);
          return "ok";
        } catch (err) {
          status(err instanceof Error ? err.message : String(err));
          win!.webContents.send("need-model");
          return "error";
        }
      });
      win!.webContents.send("need-model");
    });
  }

  const pupilPort = await pickPupilPort();
  status("Запускаю програму…");
  const serversUp = startServers(pupilPort);
  if (model) {
    const backend = await startLlm(model, status);
    if (!backend) dialog.showErrorBox("ШІ", "Не вдалося запустити ШІ. Тести без ШІ (свої питання, банк з файлу) працюватимуть.");
  }
  status("Відкриваю програму…");
  if (!(await serversUp)) {
    dialog.showErrorBox(BRAND, `Програма не запустилася. Журнали: ${LOGS}`);
    return;
  }
  // Worker одразу бере завдання й читає збережений backend, тому запускаємо його після вибору ШІ.
  supervise("worker", () => spawn(nodeBin, [join(appRoot, "server", "worker.mjs")], { cwd: join(appRoot, "server"), env: serverEnv(pupilPort), windowsHide: true }));
  await win.loadURL(`http://127.0.0.1:${TEACHER_PORT}/`);

  // Автоперевірка збірки: TESTY_SMOKE_SHOT=<файл.png> — знімок вікна і вихід.
  if (process.env.TESTY_SMOKE_SHOT) {
    await new Promise((r) => setTimeout(r, 2000));
    writeFileSync(process.env.TESTY_SMOKE_SHOT, (await win.webContents.capturePage()).toPNG());
    app.quit();
    return;
  }

  tray = new Tray(nativeImage.createFromPath(join(__dirname, "tray.png")));
  tray.setToolTip(BRAND);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Відкрити", click: () => (win ? win.show() : void boot()) },
      { label: "Скинути пароль", click: () => void resetPassword() },
      { label: "Журнали", click: () => void shell.openPath(LOGS) },
      { type: "separator" },
      { label: "Вийти", click: () => app.quit() },
    ]),
  );
}

/**
 * Забутий пароль: після підтвердження кладемо в теку даних одноразовий ключ і відкриваємо
 * сторінку входу з ним — там учитель задає новий пароль. Класи, тести й оцінки лишаються.
 */
async function resetPassword() {
  if (!win) return;
  const r = await dialog.showMessageBox(win, { type: "question", title: BRAND, message: "Задати новий пароль учителя?", detail: "Класи, тести й оцінки лишаються. Старий пароль більше не діятиме.", buttons: ["Задати новий пароль", "Скасувати"], defaultId: 0, cancelId: 1 });
  if (r.response !== 0) return;
  const token = randomBytes(24).toString("hex");
  writeFileSync(join(DATA, "password-reset.json"), JSON.stringify({ token, at: Date.now() }));
  win.show();
  win.focus();
  await win.loadURL(`http://127.0.0.1:${TEACHER_PORT}/login?reset=${token}`);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => win?.show());
  // Сповіщення Windows підписані назвою програми — той самий ідентифікатор, що в ярликах інсталятора (appId).
  if (isWin) app.setAppUserModelId("ua.dmytro.testy");
  // Питання складено: блимає значок на панелі завдань і сповіщення — лише коли вікно не перед очима.
  ipcMain.on("signal", (_e, title: unknown, body: unknown) => {
    if (!win || win.isFocused()) return;
    win.flashFrame(true);
    win.once("focus", () => win?.flashFrame(false));
    const n = new Notification({ title: String(title).slice(0, 100), body: String(body).slice(0, 250) });
    n.on("click", () => (win?.show(), win?.focus()));
    n.show();
  });
  app.whenReady().then(() => {
    // Поки програма відкрита, ноутбук не засинає: інакше учні втратять зв'язок посеред тесту.
    powerSaveBlocker.start("prevent-app-suspension");
    void boot();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", stopAll);
}
