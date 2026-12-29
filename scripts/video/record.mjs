/**
 * Відео-інструкція: програма сама проходить шлях учителя й учня, а скрипт знімає
 * екран — вікно програми, поруч телефон учня, субтитри, курсор. Голос (macOS «Леся») задає
 * темп субтитрів, а у відео — лише з `--voice`.
 *
 *   node scripts/video/record.mjs            — запис і складання відео
 *   node scripts/video/record.mjs --compose  — лише скласти відео з останнього запису
 *   … --voice                                — з голосом
 *
 * Потрібні: зібраний учитель (`npm run build` → .next/standalone), ffmpeg, голос Lesya.
 * ШІ — записані зразки e2e (tests/fixtures/llm) з назвою «Фотосинтез», тож модель не потрібна.
 * Результат — build/video/Ухилес27 — відео-інструкція.mp4.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { chromium, request } from "@playwright/test";

const ROOT = process.env.TESTY_ROOT ?? join(import.meta.dirname, "../..");
const OUT = process.env.VIDEO_OUT ?? join(ROOT, "build/video");
const HERE = import.meta.dirname;
const FINAL = join(OUT, "Ухилес27 — відео-інструкція.mp4");

const TEACHER = "http://127.0.0.1:47910";
const PUPIL = "http://127.0.0.1:8080";
const STAGE = "http://127.0.0.1:47912/";
const VOICE = "Lesya";
const RATE = 172;
const GAP = 350;
const WITH_VOICE = process.argv.includes("--voice");

const DATA = join(OUT, "data");
const FRAMES = join(OUT, "frames");
const TTS = join(OUT, "tts");
const LLM = join(OUT, "llm");
const APP = join(OUT, "app");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ─── Голос ───────────────────────────────────────────────────────────────────

/** Тривалість WAV (PCM) і його семпли — з чанка data, бо ffmpeg пише ще й LIST. */
function readWav(file) {
  const b = readFileSync(file);
  let at = 12;
  let rate = 48000;
  while (at < b.length) {
    const id = b.toString("ascii", at, at + 4);
    const size = b.readUInt32LE(at + 4);
    if (id === "fmt ") rate = b.readUInt32LE(at + 12);
    if (id === "data") return { rate, pcm: b.subarray(at + 8, at + 8 + size) };
    at += 8 + size + (size % 2);
  }
  throw new Error(`немає звуку у ${file}`);
}

function tts(text) {
  const key = createHash("sha1").update(`${VOICE}|${RATE}|${text}`).digest("hex").slice(0, 16);
  const wav = join(TTS, `${key}.wav`);
  if (!existsSync(wav)) {
    const aiff = join(TTS, `${key}.aiff`);
    execFileSync("say", ["-v", VOICE, "-r", String(RATE), "-o", aiff, text]);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-i", aiff, "-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le", wav]);
    rmSync(aiff);
  }
  const { rate, pcm } = readWav(wav);
  return { wav, ms: Math.round((pcm.length / 2 / rate) * 1000) };
}

// ─── Сценарій ────────────────────────────────────────────────────────────────
// Кожен рядок: субтитр (sub), як його вимовити (say, коли пишеться інакше) і що робити,
// поки звучить (do). Рядок закінчується, коли скінчилися і голос, і дія.

const PUPIL_NAME = "Марія Петренко";
/** Учні-боти: заходять через API, щоб радар і оцінки були як у класі. written: ref — зразкова відповідь, dunno — «Не знаю.» (є записи перевірки), empty — без відповіді. */
const BOTS = [
  { name: "Олег Іваненко", right: 3, written: "dunno" },
  { name: "Софія Шевчук", right: 5, written: "ref" },
  { name: "Андрій Коваль", right: 4, written: "ref" },
  { name: "Анна Ткаченко", right: 5, written: "ref" },
  { name: "Максим Бондаренко", right: 2, written: "empty" },
  { name: "Юлія Мельник", right: 4, written: "ref" },
  { name: "Дмитро Кравченко", right: 5, written: "ref" },
];

function scenes(v) {
  const { T, P, click, type, point, reveal, S, layout, bots, pupilAnswers, scrollBy } = v;
  return [
    { card: ["", "Як провести тест з презентації", "УХИЛЕС27 · ВІДЕО-ІНСТРУКЦІЯ ДЛЯ ВЧИТЕЛЯ"] },
    { sub: "Ухилес27 складає тест з вашої презентації.", say: "Ухилес двадцять сім складає тест з вашої презентації." },
    { sub: "Учні проходять його з телефонів, а оцінки ставляться самі." },
    { sub: "Інтернет не потрібен: усе працює на одному ноутбуці." },

    { chapter: ["1", "Перший запуск"], do: () => S("shot", v.shots.model) },
    {
      sub: "Установку з флешки описано в інструкції. Перший запуск сам копіює ШІ з флешки — 5–15 хвилин.",
      say: "Установку з флешки описано в інструкції. Перший запуск сам копіює штучний інтелект з флешки: від п'яти до п'ятнадцяти хвилин.",
    },
    { sub: "Коли всі рядки зелені й стоїть печатка «Готово до роботи», флешку можна вийняти.", do: () => S("shot", v.shots.ready) },
    {
      sub: "Далі — знайомство: як до вас звертатися і пароль.",
      do: async () => {
        await S("shot", null);
        await sleep(400);
        await type(T.getByLabel("Як до вас звертатися"), "Василь Петрович");
      },
    },
    {
      sub: "Пароль запишіть: без нього в програму не зайти.",
      do: async () => {
        await type(T.getByLabel("Пароль", { exact: true }), "пароль123", 90);
        await type(T.getByLabel("Пароль ще раз"), "пароль123", 90);
        await click(T.getByRole("button", { name: "Готово" }));
      },
    },
    {
      sub: "Програма сама покаже, що де.",
      do: async () => {
        await T.getByRole("dialog").waitFor();
        await sleep(600);
        await click(T.getByRole("button", { name: "ДАЛІ ▸" }));
        await sleep(900);
        await click(T.getByRole("button", { name: "ДАЛІ ▸" }));
      },
    },
    {
      sub: "Цей тур можна пройти знову: кнопка «Брифінг» унизу ліворуч.",
      do: async () => {
        await click(T.getByRole("button", { name: "Пропустити" }));
        await point(T.locator('[data-tour="briefing"]'));
      },
    },
    { sub: "На головній — маршрут новачка: що робити по черзі.", do: () => point(T.getByRole("heading", { name: "Маршрут новачка" })) },

    { chapter: ["2", "Презентація і тест"] },
    {
      sub: "Відкрийте «Презентації» і завантажте файл: PowerPoint, PDF чи ODP.",
      say: "Відкрийте «Презентації» і завантажте файл: павер-пойнт, пе-де-еф чи о-де-пе.",
      do: async () => {
        await click(T.locator('[data-tour="/presentations"]'));
        const file = T.locator('input[type="file"]');
        await point(file);
        await file.setInputFiles({ name: "Фотосинтез.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", buffer: readFileSync(join(ROOT, "tests/fixtures/decks/fotosyntez.pptx")) });
        await sleep(500);
        await click(T.getByRole("button", { name: "Завантажити" }));
      },
    },
    {
      sub: "Програма сама прочитає кожен слайд. Перевірте, що вона побачила.",
      do: async () => {
        await T.getByRole("heading", { name: "Умови фотосинтезу" }).waitFor({ timeout: 60_000 });
        await sleep(700);
        await point(T.getByRole("heading", { name: "Умови фотосинтезу" }));
        await scrollBy(T, 320);
      },
    },
    {
      sub: "Слайд, з якого питання не потрібні, вимкніть галочкою «У тесті».",
      do: async () => {
        const card = T.locator("div.animate-rise").filter({ has: T.getByRole("heading", { name: /^Звідки рослина бере/ }) });
        await click(card.getByRole("button"));
        await card.getByRole("button", { pressed: false }).waitFor();
        await sleep(1200);
        await click(card.getByRole("button"));
        await card.getByRole("button", { pressed: true }).waitFor();
        await scrollBy(T, -320);
      },
    },
    {
      sub: "Праворуч — «Скласти тест». Спершу складність.",
      do: async () => {
        await click(T.getByText("Легкий", { exact: true }));
        await sleep(500);
        await click(T.getByText("Складний", { exact: true }));
      },
    },
    {
      sub: "У легкому більше питань «згадати факт», у складному — «застосувати».",
      do: async () => {
        await sleep(1500);
        await click(T.getByText("Середній", { exact: true }));
      },
    },
    {
      sub: "Далі — скільки питань отримає кожен учень: з варіантами й письмових.",
      do: async () => {
        await type(T.getByLabel("Питань з варіантами"), "5", 120, { clear: true });
        await type(T.getByLabel("Письмових питань"), "1", 120, { clear: true });
        if ((await T.getByLabel("Питань з варіантами").inputValue()) !== "5" || (await T.getByLabel("Письмових питань").inputValue()) !== "1") throw new Error("кількість питань не та, що в записах ШІ");
      },
    },
    { sub: "Програма одразу каже, скільки займе складання на цьому ноутбуці.", do: () => point(T.getByTestId("bank-estimate")) },
    { sub: "Натисніть «Скласти питання».", do: () => click(T.getByRole("button", { name: "Скласти питання" })) },
    {
      sub: "Поки ШІ складає, на екрані — маршрут по слайдах. На ноутбуці це кілька хвилин.",
      say: "Поки штучний інтелект складає, на екрані — маршрут по слайдах. На ноутбуці це кілька хвилин.",
      do: () => T.getByRole("heading", { name: "Банк питань" }).waitFor({ timeout: 90_000 }),
    },

    { chapter: ["3", "Банк питань"] },
    { sub: "Ось банк питань. Біля кожного — слайд, з якого воно взяте.", do: () => point(T.locator("article p").filter({ hasText: /^Слайд/ }).first()) },
    { sub: "Правильна відповідь позначена галочкою.", do: () => point(T.locator("article li").filter({ has: T.getByRole("img", { name: "правильна" }) }).first()) },
    { sub: "ШІ поки помиляється часто, тож перегляньте питання перед уроком.", say: "Ше-і поки помиляється часто, тож перегляньте питання перед уроком.", do: () => scrollBy(T, 520) },
    {
      sub: "Невдале питання виправте або приберіть одним кліком — програма візьме інше.",
      do: async () => {
        const art = T.locator("article").filter({ has: T.getByText("✎ Виправити") }).nth(2);
        await point(art.getByText("✎ Виправити"));
        await sleep(400);
        await click(art.getByRole("button", { name: "✕ Прибрати" }));
      },
    },
    {
      sub: "Кожен учень отримає з банку свій набір питань, у своєму порядку.",
      do: async () => {
        await scrollBy(T, -2000);
        await point(T.getByRole("heading", { name: "Урок", exact: true }));
      },
    },

    { chapter: ["4", "Урок: учні заходять"] },
    {
      sub: "На уроці впишіть назву класу, наприклад «7-Б». Список учнів не потрібен.",
      say: "На уроці впишіть назву класу, наприклад «сьомий бе». Список учнів не потрібен.",
      do: () => type(T.getByPlaceholder("Наприклад, 7-Б"), "7-Б", 140),
    },
    { sub: "Вхід — «за іменем»: учні не вводять жодних кодів.", do: () => point(T.locator("label").filter({ has: T.locator('input[name="joinMode"][value="list"]') })) },
    {
      sub: "Правильні відповіді учень побачить одразу, разом з оцінкою. Для контрольної виберіть «коли я завершу тест».",
      do: () => point(T.getByText("коли я завершу тест").first()),
    },
    { sub: "Натисніть «Почати збір».", do: () => click(T.getByRole("button", { name: "Почати збір" })) },
    {
      sub: "На екрані — QR-код і посилання для учнів. Його можна вивести на проєктор.",
      say: "На екрані — кю-ар код і посилання для учнів. Його можна вивести на проєктор.",
      do: async () => {
        await T.getByRole("heading", { name: "Заходьте на тест" }).waitFor();
        await sleep(600);
        await point(T.getByTestId("pupil-url"));
      },
    },
    { sub: "«Копіювати посилання» — щоб надіслати його в чат класу.", do: () => click(T.getByRole("button", { name: /Копіювати посилання/i })) },
    {
      sub: "Учень під’єднується до Wi-Fi класу і наводить камеру на QR-код.",
      say: "Учень під'єднується до вай-фаю класу і наводить камеру на кю-ар код.",
      do: async () => {
        await S("who", "ТЕЛЕФОН УЧНЯ");
        await layout("both");
        await P.goto(`${PUPIL}/`);
        await P.getByRole("heading", { name: "Хто ти?" }).waitFor();
      },
    },
    {
      sub: "Вписує ім’я та прізвище й тисне «Увійти».",
      do: async () => {
        await type(P.getByLabel("Впиши ім’я та прізвище"), PUPIL_NAME, 75);
        await click(P.getByRole("button", { name: "Увійти" }));
      },
    },
    { sub: "Готово: учень на радарі, а на телефоні — «Чекаємо на старт».", do: () => P.getByRole("heading", { name: "Чекаємо на старт" }).waitFor() },
    { sub: "Так само заходить увесь клас.", do: () => bots.join(900) },
    {
      sub: "Праворуч видно, хто на зв’язку. Хто зайшов під чужим іменем — хрестик, і він повернеться до входу.",
      say: "Праворуч видно, хто на зв'язку. Хто зайшов під чужим іменем — хрестик, і він повернеться до входу.",
      do: () => point(T.getByText("Олег Іваненко", { exact: true })),
    },

    { chapter: ["5", "Тест"] },
    {
      sub: "Коли всі на радарі — «Почати тест для всіх».",
      do: async () => {
        await click(T.getByRole("button", { name: /Почати тест для всіх/i }));
        bots.answer();
      },
    },
    { sub: "На проєкторі й на кожному телефоні — однаковий відлік, і всі починають разом.", do: () => P.getByText(/Питання 1 з/).waitFor({ timeout: 20_000 }) },
    {
      sub: "Учень бачить своє питання і тисне відповідь. Кожна відповідь одразу зберігається.",
      do: async () => {
        const hint = P.getByRole("button", { name: "Зрозуміло" });
        if (await hint.isVisible()) await click(hint);
        await pupilAnswers.choice(0);
        await pupilAnswers.choice(1);
      },
    },
    {
      sub: "Сів телефон чи зник Wi-Fi — учень продовжить з того самого місця.",
      say: "Сів телефон чи зник вай-фай — учень продовжить з того самого місця.",
      do: async () => {
        await pupilAnswers.choice(2);
        await pupilAnswers.choice(3);
        await pupilAnswers.choice(4);
      },
    },
    { sub: "Письмове питання — відповідь своїми словами.", do: () => pupilAnswers.written() },
    { sub: "А на вашому екрані радар показує, хто пише, а хто вже здав.", do: () => point(T.getByText("Тест іде").first()) },
    { sub: "Перед здачею учень бачить, на що ще не відповів.", do: () => pupilAnswers.toSubmit() },
    {
      sub: "«Так, здати». Письмові відповіді перевіряє ШІ, і учень бачить, як іде перевірка.",
      say: "«Так, здати». Письмові відповіді перевіряє штучний інтелект, і учень бачить, як іде перевірка.",
      do: () => click(P.getByRole("button", { name: "Так, здати" })),
    },
    {
      sub: "І ось оцінка — за 12-бальною шкалою.",
      say: "І ось оцінка — за дванадцятибальною шкалою.",
      do: async () => {
        await P.getByTestId("grade").waitFor({ timeout: 60_000 });
        await sleep(1200);
      },
    },
    {
      sub: "У «Моїх відповідях» — де правильно, де ні, і яка відповідь правильна.",
      do: async () => {
        await click(P.getByRole("button", { name: "Мої відповіді" }));
        await P.getByRole("heading", { name: "Мої відповіді" }).waitFor();
        await sleep(800);
        await scrollBy(P, 380);
      },
    },

    { chapter: ["6", "Оцінки"], do: () => bots.done() },
    {
      sub: "Коли всі здали — «Завершити тест». Якщо задали час, тест закриється сам.",
      do: async () => {
        await layout("teacher");
        await sleep(1000);
        v.page.once("dialog", (d) => void d.accept());
        await click(T.getByRole("button", { name: "Завершити тест" }));
        await T.getByRole("heading", { name: /Результати/ }).waitFor();
      },
    },
    {
      sub: "Оцінки вже стоять: середня, розподіл і кожен учень.",
      do: async () => {
        await point(T.getByText(/середня оцінка/i).first());
        await sleep(900);
        await point(T.getByRole("link", { name: "Софія Шевчук" }));
      },
    },
    { sub: "Щоб перевірити письмову відповідь, натисніть на учня.", do: () => click(T.getByRole("link", { name: "Олег Іваненко" })) },
    {
      sub: "Біля кожного пункту зразка ШІ пише, чи він є у відповіді. Погодьтеся або змініть бали.",
      say: "Біля кожного пункту зразка штучний інтелект пише, чи він є у відповіді. Погодьтеся або змініть бали.",
      do: async () => {
        await T.locator("blockquote").waitFor();
        await point(T.getByText("ні", { exact: true }).first());
        await click(T.getByRole("button", { name: "Більше" }));
      },
    },
    {
      sub: "«Підтвердити» — і ваше рішення стане прикладом для ШІ.",
      say: "«Підтвердити» — і ваше рішення стане прикладом для штучного інтелекту.",
      do: async () => {
        await click(T.getByRole("button", { name: "Підтвердити" }));
        await T.getByText("оцінено вчителем").waitFor();
      },
    },
    {
      sub: "Для журналу — «Вивантажити в Excel», для паперу — «Друкувати відомість».",
      say: "Для журналу — «Вивантажити в ексель», для паперу — «Друкувати відомість».",
      do: async () => {
        await click(T.getByRole("link", { name: /ФОТОСИНТЕЗ|Фотосинтез/ }).first());
        await T.getByRole("heading", { name: /Результати/ }).waitFor();
        await point(T.getByText("Вивантажити в Excel"));
        await sleep(600);
        await point(T.getByText("Друкувати відомість"));
      },
    },

    { chapter: ["7", "Що ще є"] },
    {
      sub: "У «Класах» — учні, які вписали себе самі. Для контрольних є вхід з PIN і картки для друку.",
      say: "У «Класах» — учні, які вписали себе самі. Для контрольних є вхід з пін-кодом і картки для друку.",
      do: async () => {
        await click(T.locator('[data-tour="/classes"]'));
        await click(T.getByRole("link", { name: /7-Б/ }).first());
        await sleep(800);
        await point(T.getByText(/друкувати картки/i).first());
      },
    },
    {
      sub: "Зайву презентацію перенесіть в архів або видаліть.",
      do: async () => {
        await click(T.locator('[data-tour="/presentations"]'));
        await click(T.getByRole("link", { name: /Фотосинтез/ }).first());
        await point(T.getByRole("button", { name: "В АРХІВ" }));
      },
    },
    {
      sub: "У «Налаштуваннях» — Wi-Fi класу, швидкість ноутбука й копія даних на флешку.",
      say: "У «Налаштуваннях» — вай-фай класу, швидкість ноутбука й копія даних на флешку.",
      do: async () => {
        await click(T.locator('[data-tour="/settings"]'));
        await sleep(600);
        await point(T.getByRole("heading", { name: "Wi-Fi класу · роутер" }));
        await reveal(T.getByRole("heading", { name: "Оцінка системи" }));
        await point(T.getByRole("heading", { name: "Оцінка системи" }));
        await reveal(T.getByRole("heading", { name: "Копія даних" }));
        await point(T.getByText("ЗРОБИТИ КОПІЮ"));
      },
    },
    {
      sub: "Забули, як щось робиться? Кнопка «Брифінг» — унизу ліворуч.",
      do: async () => {
        await click(T.locator('[data-tour="briefing"]'));
        await sleep(2200);
      },
    },
    { card: ["", "Вдалих уроків!", "ІНСТРУКЦІЯ З КАРТИНКАМИ — НА ФЛЕШЦІ, У PDF"], sub: "Докладна інструкція з картинками — на флешці, у файлі PDF. Вдалих уроків!", say: "Докладна інструкція з картинками — на флешці, у файлі пе-де-еф. Вдалих уроків!" },
  ];
}

// ─── Запис ───────────────────────────────────────────────────────────────────

function prepare() {
  for (const d of [DATA, FRAMES, LLM, APP]) rmSync(d, { recursive: true, force: true });
  for (const d of [DATA, FRAMES, TTS, LLM]) mkdirSync(d, { recursive: true });
  // Учитель — копія зібраного сервера: новий `next build` у репозиторії не зламає запис.
  cpSync(join(ROOT, ".next/standalone"), APP, { recursive: true });
  rmSync(join(APP, ".next/static"), { recursive: true, force: true });
  cpSync(join(ROOT, ".next/static"), join(APP, ".next/static"), { recursive: true });
  // Програма забороняє показ у рамці (захист від підміни сторінки) — у копії для запису знімаємо заборону.
  const routes = join(APP, ".next/routes-manifest.json");
  const manifest = JSON.parse(readFileSync(routes, "utf8"));
  for (const rule of manifest.headers ?? [])
    rule.headers = rule.headers.filter((h) => h.key !== "X-Frame-Options").map((h) => (h.key === "Content-Security-Policy" ? { ...h, value: h.value.replace(/frame-ancestors[^;]*;?\s*/, "") } : h));
  writeFileSync(routes, JSON.stringify(manifest));
  // Зразки ШІ з e2e, але для презентації «Фотосинтез» (а не fotosyntez): ключ — хеш запиту.
  const src = join(ROOT, "tests/fixtures/llm");
  for (const f of readdirSync(src)) {
    const rec = JSON.parse(readFileSync(join(src, f), "utf8"));
    const req = JSON.parse(JSON.stringify(rec.request).replaceAll("fotosyntez", "Фотосинтез"));
    const key = createHash("sha256").update(JSON.stringify(req)).digest("hex").slice(0, 24);
    writeFileSync(join(LLM, `${key}.json`), JSON.stringify({ ...rec, request: req }));
  }
  // Оцінка системи — як у e2e: тест покаже, скільки складатиметься банк.
  writeFileSync(join(DATA, "system-check.json"), JSON.stringify({ at: new Date().toISOString(), tokensPerSec: 30, promptPerSec: 420, cpu: "Apple M4", cores: 10, ramGb: 16, backend: "metal" }));
}

const procs = [];
function start(name, args, cwd, env) {
  const p = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const out = join(OUT, `${name}.log`);
  writeFileSync(out, "");
  p.stdout.on("data", (d) => writeFileSync(out, d, { flag: "a" }));
  p.stderr.on("data", (d) => writeFileSync(out, d, { flag: "a" }));
  procs.push(p);
  return p;
}

async function waitUp(url, ms = 60_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await fetch(url).then((r) => r.status < 500, () => false)) return;
    await sleep(300);
  }
  throw new Error(`не піднявся ${url}`);
}

async function record() {
  prepare();
  const common = { TESTY_DATA_DIR: DATA, TESTY_MIGRATIONS: join(ROOT, "prisma/migrations"), TESTY_PUPIL_PORT: "8080", TESTY_LLM: "replay", TESTY_LLM_FIXTURES: LLM, NEXT_TELEMETRY_DISABLED: "1", npm_config_update_notifier: "false" };
  start("teacher", ["server.js"], APP, { ...common, PORT: "47910", HOSTNAME: "127.0.0.1" });
  execFileSync(process.execPath, ["scripts/build-pupil.mjs"], { cwd: ROOT, stdio: "ignore" });
  start("pupil", ["node_modules/tsx/dist/cli.mjs", "src/pupil/server.ts"], ROOT, common);
  start("worker", ["node_modules/tsx/dist/cli.mjs", "src/worker/main.ts"], ROOT, common);
  await waitUp(`${TEACHER}/login`);
  await waitUp(`${PUPIL}/api/sessions`);
  log("сервери готові");

  const fonts = (f) => readFileSync(join(ROOT, "src/fonts", f)).toString("base64");
  const stageHtml = readFileSync(join(HERE, "stage.html"), "utf8")
    .replace("__DIRT__", fonts("rubik-dirt.woff2"))
    .replace("__PLEX400__", fonts("plex-sans-400.woff2"))
    .replace("__PLEX600__", fonts("plex-sans-600.woff2"))
    .replace("__MONO600__", fonts("plex-mono-600.woff2"));
  const img = (f) => `data:image/jpeg;base64,${readFileSync(join(ROOT, "docs/instrukciya", f)).toString("base64")}`;

  // Ефекти програми вимикаються під керуванням браузера (navigator.webdriver) — для відео вмикаємо.
  // Сцену віддає перехоплення, а не сервер, тож Chrome вважає її «зовнішньою» й не пускає до 127.0.0.1 — перевірку локальної мережі вимикаємо.
  const browser = await chromium.launch({ args: ["--disable-blink-features=AutomationControlled", "--force-color-profile=srgb", "--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults"] });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: "uk-UA", timezoneId: "Europe/Kyiv", acceptDownloads: true });
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: TEACHER });
  await ctx.route(STAGE + "**", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: stageHtml }));
  // Сторінка учня теж забороняє рамку — її документ віддаємо без цієї заборони.
  await ctx.route(/^http:\/\/127\.0\.0\.1:8080\//, async (route) => {
    if (route.request().resourceType() !== "document") return route.continue();
    const res = await route.fetch({ maxRedirects: 0 });
    // Переадресацію хай браузер пройде сам: наступну сторінку перехопимо знову.
    if (res.status() >= 300 && res.status() < 400) return route.continue();
    // Тіло вже розпаковане — заголовки стиснення й довжини не передаємо.
    const headers = Object.fromEntries(Object.entries(res.headers()).filter(([k]) => !["x-frame-options", "content-encoding", "content-length", "transfer-encoding", "connection", "keep-alive"].includes(k)));
    if (headers["content-security-policy"]) headers["content-security-policy"] = headers["content-security-policy"].replace(/frame-ancestors[^;]*;?\s*/, "");
    return route.fulfill({ status: res.status(), headers, body: await res.body() });
  });

  const page = await ctx.newPage();
  await page.goto(STAGE);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(([t]) => {
    const tf = document.getElementById("teacher");
    tf.setAttribute("allow", "clipboard-read; clipboard-write");
    tf.src = t;
  }, [`${TEACHER}/`]);
  const T = page.frame({ name: "teacher" });
  const P = page.frame({ name: "pupil" });
  await T.getByLabel("Як до вас звертатися").waitFor({ timeout: 30_000 });

  const S = (fn, ...args) => page.evaluate(([f, a]) => window.stage[f](...a), [fn, args]);
  const layout = async (name) => {
    await S("layout", name);
    await sleep(1000);
  };
  let cur = { x: 1700, y: 700 };
  const reveal = async (loc) => {
    const moved = await loc.evaluate((el) => {
      const r = el.getBoundingClientRect();
      if (r.top >= 80 && r.bottom <= innerHeight - 40) return false;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      return true;
    });
    if (moved) await sleep(950);
  };
  const point = async (loc, settle = 200, center = false) => {
    await loc.waitFor();
    await reveal(loc);
    const b = await loc.boundingBox();
    const x = b.x + (center ? b.width / 2 : Math.min(b.width / 2, 120));
    const y = b.y + b.height / 2;
    const ms = Math.round(Math.min(950, Math.max(380, Math.hypot(x - cur.x, y - cur.y) * 0.75)));
    await S("cursor", x, y, ms);
    await page.mouse.move(x, y, { steps: 6 });
    await sleep(ms + settle);
    cur = { x, y };
    return { x, y };
  };
  const click = async (loc) => {
    const { x, y } = await point(loc, 120, true);
    await S("ripple", x, y);
    await loc.click();
    await sleep(350);
  };
  const type = async (loc, text, delay = 70, { clear = false } = {}) => {
    await click(loc);
    if (clear) await loc.press("ControlOrMeta+a");
    await loc.pressSequentially(text, { delay });
    await sleep(250);
  };
  const scrollBy = async (frame, dy) => {
    await frame.evaluate((d) => window.scrollBy({ top: d, behavior: "smooth" }), dy);
    await sleep(900);
  };

  // Учні: варіант кожного (правильні позиції й письмове) — просто з бази, як у e2e.
  const db = new DatabaseSync(join(DATA, "testy.db"), { readOnly: true });
  const variantOf = (name) => {
    const words = name.toLowerCase().split(" ").sort().join(" ");
    const row = db
      .prepare("SELECT a.variant AS variant, p.fullName AS fullName FROM Attempt a JOIN Pupil p ON p.id = a.pupilId JOIN Session s ON s.id = a.sessionId WHERE s.status = 'open'")
      .all()
      .find((r) => r.fullName.toLowerCase().split(" ").sort().join(" ") === words);
    const items = JSON.parse(row.variant);
    const q = db.prepare("SELECT type, reference FROM Question WHERE id = ?");
    return new Map(items.map((it) => [it.questionId, { correct: it.order ? it.order.indexOf(0) : null, n: it.order?.length ?? 0, ...q.get(it.questionId) }]));
  };

  // Боти — через API сторінки учня, кожен зі своїм «телефоном» (cookie).
  const botCtx = [];
  let botWork = Promise.resolve();
  const bots = {
    async join(gap) {
      const sessionId = (await (await fetch(`${PUPIL}/api/sessions`)).json())[0].id;
      for (const b of BOTS) {
        const c = await request.newContext({ baseURL: PUPIL });
        const r = await c.post("/api/register", { data: { sessionId, name: b.name, deviceId: `bot-${randomUUID()}` } });
        if (!r.ok()) throw new Error(`бот ${b.name}: ${r.status()} ${await r.text()}`);
        botCtx.push([b, c]);
        await sleep(gap);
      }
    },
    answer() {
      botWork = Promise.all(
        botCtx.map(async ([b, c], i) => {
          await sleep(3500 + i * 1200);
          // Питання сервер віддає лише після відліку — чекаємо, поки з'являться.
          let me = { questions: [] };
          for (let t = 0; t < 60 && !me.questions?.length; t++) {
            me = await (await c.get("/api/me")).json();
            if (!me.questions?.length) await sleep(500);
          }
          const v = variantOf(b.name);
          let k = 0;
          for (const q of me.questions) {
            const x = v.get(q.id);
            await sleep(2500 + Math.random() * 3500);
            if (x.type === "written") {
              if (b.written === "empty") continue;
              await c.put("/api/answer", { data: { questionId: q.id, text: b.written === "ref" ? x.reference : "Не знаю.", changedAt: new Date().toISOString() } });
            } else {
              const pos = k++ < b.right ? x.correct : (x.correct + 1) % x.n;
              await c.put("/api/answer", { data: { questionId: q.id, position: pos, changedAt: new Date().toISOString() } });
            }
          }
          await sleep(4000 + i * 2500);
          await c.post("/api/submit");
        }),
      ).catch((e) => log("бот:", e.message));
    },
    done: () => botWork,
  };

  // Марія на видимому телефоні: одна помилка (друге питання), письмове — зразкова відповідь.
  let mine = null;
  const meOnPhone = async () => {
    if (!mine) {
      const me = await P.evaluate(() => fetch("/api/me").then((r) => r.json()));
      const v = variantOf(PUPIL_NAME);
      mine = me.questions.map((q) => ({ id: q.id, ...v.get(q.id) }));
    }
    return mine;
  };
  const at = async () => Number(/(\d+) з/.exec((await P.locator(".qhead b").textContent()) ?? "")[1]) - 1;
  const goTo = async (i) => {
    for (let g = 0; g < 20; g++) {
      const now = await at();
      if (now === i) return;
      await click(P.locator(now < i ? ".qnav .next" : ".qnav .back"));
      await sleep(300);
    }
  };
  const pupilAnswers = {
    async choice(k) {
      const qs = (await meOnPhone()).map((q, i) => ({ ...q, i })).filter((q) => q.type !== "written");
      const q = qs[k];
      await goTo(q.i);
      const pos = k === 1 ? (q.correct + 1) % q.n : q.correct;
      await sleep(500);
      await click(P.locator(".option").nth(pos));
      await sleep(400);
    },
    async written() {
      const qs = (await meOnPhone()).map((q, i) => ({ ...q, i }));
      const w = qs.find((q) => q.type === "written");
      await goTo(w.i);
      await type(P.locator("textarea.answer"), w.reference, 22);
    },
    async toSubmit() {
      for (let g = 0; g < 20 && !(await P.getByRole("heading", { name: "Перед здачею" }).isVisible()); g++) {
        await click(P.locator(".qnav .next"));
        await sleep(250);
      }
    },
  };

  const v = { page, T, P, S, click, type, point, reveal, layout, bots, pupilAnswers, scrollBy, shots: { model: img("00-model.jpg"), ready: img("00-zapusk.jpg") } };
  const plan = scenes(v);
  for (const s of plan) for (const t of [s.say ?? s.sub].filter(Boolean)) tts(t);
  log(`голос готовий: ${plan.filter((s) => s.sub).length} речень`);

  // Знімаємо екран: кадри зі сцени з часом показу (лише коли щось змінилося).
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const f = join(FRAMES, `${String(frames.length + 1).padStart(6, "0")}.jpg`);
    writeFileSync(f, Buffer.from(data, "base64"));
    frames.push([f, metadata.timestamp * 1000]);
    void cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
  });
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  await sleep(500);

  const voice = [];
  const chapters = [];
  let n = 0;
  for (const s of plan) {
    n++;
    if (s.card) {
      await S("sub", "");
      await S("cursorOff");
      await S("card", ...s.card);
      await sleep(900);
    }
    if (s.chapter) {
      await S("sub", "");
      await S("cursorOff");
      await S("card", s.chapter[0], s.chapter[1]);
      await S("tag", `<b>${s.chapter[0]}</b> / 7 · ${s.chapter[1].toUpperCase()}`);
      chapters.push({ title: `${s.chapter[0]}. ${s.chapter[1]}`, at: Date.now() });
      const work = s.do ? s.do() : null;
      await sleep(2300);
      await S("cardOff");
      await sleep(600);
      await work;
      continue;
    }
    const text = s.say ?? s.sub;
    const clip = text ? tts(text) : null;
    if (s.sub) await S("sub", s.sub);
    if (clip) voice.push({ wav: clip.wav, at: Date.now() });
    const t0 = Date.now();
    try {
      if (s.do && !s.card) await s.do();
    } catch (e) {
      log(`сцена ${n} «${s.sub}»: ${e.message.split("\n")[0]}`);
      await page.screenshot({ path: join(OUT, `fail-${n}.png`) });
      throw e;
    }
    const left = (clip?.ms ?? 0) - (Date.now() - t0);
    if (left > 0) await sleep(left);
    await sleep(GAP);
  }
  await sleep(1500);
  await cdp.send("Page.stopScreencast");
  const end = Date.now();
  writeFileSync(join(OUT, "timeline.json"), JSON.stringify({ frames, voice, chapters, end }, null, 1));
  log(`кадрів: ${frames.length}, речень: ${voice.length}`);
  await browser.close();
  db.close();
}

// ─── Складання ───────────────────────────────────────────────────────────────

function compose() {
  const { frames, voice, chapters, end } = JSON.parse(readFileSync(join(OUT, "timeline.json"), "utf8"));
  const t0 = frames[0][1];
  const total = end - t0;
  // Кадри: кожен триває до наступного (екран без змін кадрів не дає).
  const lines = ["ffconcat version 1.0"];
  frames.forEach(([f, at], i) => {
    const next = i + 1 < frames.length ? frames[i + 1][1] : end;
    lines.push(`file '${f}'`, `duration ${Math.max(0.001, (next - at) / 1000).toFixed(4)}`);
  });
  lines.push(`file '${frames.at(-1)[0]}'`);
  writeFileSync(join(OUT, "frames.ffconcat"), lines.join("\n"));

  // Голос: кожне речення — на своє місце, решта — тиша.
  const RATE_HZ = 48000;
  const track = new Int16Array(Math.ceil((total / 1000) * RATE_HZ));
  for (const { wav, at } of voice) {
    const { pcm } = readWav(wav);
    const s = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
    const from = Math.round(((at - t0) / 1000) * RATE_HZ);
    for (let i = 0; i < s.length && from + i < track.length; i++) track[from + i] = Math.max(-32768, Math.min(32767, track[from + i] + s[i]));
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + track.byteLength, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE_HZ, 24);
  header.writeUInt32LE(RATE_HZ * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(track.byteLength, 40);
  writeFileSync(join(OUT, "voice.wav"), Buffer.concat([header, Buffer.from(track.buffer)]));

  // Розділи — щоб програвач показав їх на шкалі.
  const meta = [";FFMETADATA1", "title=Ухилес27 — відео-інструкція", "artist=Ухилес27"];
  const marks = [{ title: "Вступ", at: t0 }, ...chapters];
  marks.forEach((c, i) => {
    const s = Math.max(0, c.at - t0);
    const e = i + 1 < marks.length ? marks[i + 1].at - t0 : total;
    meta.push("[CHAPTER]", "TIMEBASE=1/1000", `START=${s}`, `END=${e}`, `title=${c.title}`);
  });
  writeFileSync(join(OUT, "chapters.txt"), meta.join("\n"));

  execFileSync(
    "ffmpeg",
    [
      ...["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", join(OUT, "frames.ffconcat"), "-i", join(OUT, "chapters.txt"), ...(WITH_VOICE ? ["-i", join(OUT, "voice.wav")] : [])],
      ...["-map", "0:v", "-map_metadata", "1", "-map_chapters", "1", "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "20"],
      ...(WITH_VOICE ? ["-map", "2:a", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-c:a", "aac", "-b:a", "160k"] : []),
      ...["-movflags", "+faststart", FINAL],
    ],
    { stdio: "inherit" },
  );
  log(`готово: ${FINAL} (${(total / 60000).toFixed(1)} хв)`);
}

/** `--tts` — лише наговорити всі речення (кеш у build/video/tts) і сказати, скільки триває голос. */
function ttsOnly() {
  mkdirSync(TTS, { recursive: true });
  const stub = new Proxy({}, { get: (_, k) => (k === "shots" ? {} : () => undefined) });
  const lines = scenes(stub).flatMap((s) => [s.say ?? s.sub].filter(Boolean));
  const ms = lines.reduce((sum, t) => sum + tts(t).ms + GAP, 0);
  log(`${lines.length} речень, голосу ${(ms / 60000).toFixed(1)} хв`);
}

try {
  if (process.argv.includes("--tts")) ttsOnly();
  else {
    if (!process.argv.includes("--compose")) await record();
    compose();
  }
} finally {
  for (const p of procs) p.kill("SIGTERM");
}
