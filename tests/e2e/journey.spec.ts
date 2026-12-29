import { chromium, devices, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { join } from "node:path";

import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { toGrade12 } from "@/lib/scoring/grade12";
import type { VariantItem } from "@/lib/variants/build";
import { openDb, type Db } from "@/server/db";

const PUPIL = "http://127.0.0.1:47901";
const DECK = join(import.meta.dirname, "../fixtures/decks/fotosyntez.pptx");
/** На учня 5 питань з варіантами й 1 письмове; перевірку його відповідей записано в scripts/record-llm.ts. */
const PER_PUPIL = 6;
const WRONG_ANSWER = "Не знаю.";
type Me = { questions: { id: string; text: string; options?: string[] }[] };

/** Знімки для інструкції: `TESTY_SHOTS_DIR=docs/instrukciya npm run e2e`. Без змінної — нічого. */
const SHOTS = process.env.TESTY_SHOTS_DIR;
async function shot(page: Page, name: string) {
  // Анімації появи — одразу в кінцевий стан, щоб на знімку не було напівпрозорих рядків.
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.jpg`), type: "jpeg", quality: 82, animations: "disabled" });
}

/** Будь-який запит сторінки не на цей комп'ютер — провал. */
function guard(ctx: BrowserContext, outside: string[]) {
  return ctx.route("**/*", (route) => {
    const host = new URL(route.request().url()).hostname;
    if (host === "127.0.0.1" || host === "localhost") return route.continue();
    outside.push(route.request().url());
    return route.abort();
  });
}

async function mobile(browser: Browser, device: "Pixel 7" | "iPhone 12", outside: string[]) {
  // Профіль телефона (екран, user agent, дотик), але рушій — Chromium: WebKit на цьому Маку не встановлено.
  const d = { ...devices[device] } as Partial<(typeof devices)[string]>;
  delete d.defaultBrowserType;
  const ctx = await browser.newContext({ ...d, baseURL: PUPIL });
  await guard(ctx, outside);
  return ctx;
}

/** Варіант учня: правильна позиція кожного питання з варіантами і його письмове питання. */
async function variantOf(db: Db, pupilName: string, nth = 0) {
  const pupil = (await db.pupil.findMany({ where: { fullName: pupilName }, orderBy: { position: "asc" } }))[nth];
  const attempt = await db.attempt.findFirstOrThrow({ where: { pupilId: pupil.id }, orderBy: { id: "desc" } });
  const variant = JSON.parse(attempt.variant) as VariantItem[];
  const correct = new Map(variant.flatMap((v) => (v.order ? [[v.questionId, v.order.indexOf(0)] as const] : [])));
  const written = await db.question.findFirstOrThrow({ where: { id: { in: variant.map((v) => v.questionId) }, type: "written" } });
  return { correct, written };
}

/** Учень заходить з телефона за іменем, без жодного коду, і чекає на старт. */
async function pupilJoin(page: Page, label: string, shotName?: string) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Хто ти?" })).toBeVisible();
  await page.getByRole("button", { name: label, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Це ти?" })).toBeVisible();
  if (shotName) await shot(page, shotName);
  await page.getByRole("button", { name: "Так, це я" }).click();
  await expect(page.getByRole("heading", { name: "Чекаємо на старт" })).toBeVisible();
}

/** Учень сам вписує ім'я й прізвище: є в класі — заходить ним, без жодного коду. */
async function pupilRegister(page: Page, typed: string, shotName?: string) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Хто ти?" })).toBeVisible();
  await page.getByLabel("Впиши ім’я та прізвище").fill(typed);
  if (shotName) await shot(page, shotName);
  await page.getByRole("button", { name: "Увійти" }).click();
  await expect(page.getByRole("heading", { name: "Чекаємо на старт" })).toBeVisible();
}

/** Номер питання на екрані (з 0): «Питання 3 з 6» чи «3 з 6 · ✎ письмове». */
async function at(page: Page): Promise<number> {
  const head = (await page.locator(".qhead b").textContent()) ?? "";
  return Number(/(\d+) з/.exec(head)![1]) - 1;
}

async function toQuestion(page: Page, i: number) {
  for (let guard = 0; guard < 20; guard++) {
    const now = await at(page);
    if (now === i) return;
    await page.locator(now < i ? ".qnav .next" : ".qnav .back").click();
    await expect(page.locator(".qhead b")).toContainText(`${(now < i ? now + 1 : now - 1) + 1} з`);
  }
  throw new Error(`не дійшов до питання ${i + 1}`);
}

/** До екрана «Перед здачею» і «Так, здати». */
async function submit(page: Page, shotName?: string) {
  for (let guard = 0; guard < 20 && !(await page.getByRole("heading", { name: "Перед здачею" }).isVisible()); guard++) await page.locator(".qnav .next").click();
  if (shotName) await shot(page, shotName);
  await page.getByRole("button", { name: "Так, здати" }).click();
}

/**
 * Відповідає на всі питання: з варіантами — правильно, якщо pick, інакше завжди не той варіант;
 * письмове — текстом write(зразкова відповідь). Повертає кількість правильних.
 */
async function answerAll(page: Page, db: Db, name: string, nth: number, pick: (i: number) => boolean, write: (reference: string) => string) {
  const { correct, written } = await variantOf(db, name, nth);
  const me = (await (await page.request.get("/api/me")).json()) as Me;
  // Підказка новачку на першому питанні закриває частину варіантів — спершу «Зрозуміло».
  const hint = page.getByRole("button", { name: "Зрозуміло" });
  if (await hint.isVisible()) await hint.click();
  let right = 0;
  for (const [i, q] of me.questions.entries()) {
    await toQuestion(page, i);
    if (!q.options) {
      await page.locator("textarea.answer").fill(write(written.reference));
      continue;
    }
    const pos = correct.get(q.id)!;
    const choose = pick(i) ? pos : (pos + 1) % 4;
    if (choose === pos) right++;
    await page.locator(".option").nth(choose).click();
  }
  await expect(page.getByText("Збережено ✓")).toBeVisible();
  return right;
}

test("teacher prepares, three pupils take the test from phones, grades appear, teacher reviews a written answer", async ({ page, context }) => {
  const outside: string[] = [];
  await guard(context, outside);
  const db = await openDb(join(process.env.TESTY_E2E_DATA!, "testy.db"));

  // Перший запуск
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup$/);
  await page.getByLabel("Як до вас звертатися").fill("Василь Петрович");
  await page.getByLabel("Пароль", { exact: true }).fill("пароль123");
  await page.getByLabel("Пароль ще раз").fill("пароль123");
  await shot(page, "01-znaiomstvo");
  await page.getByRole("button", { name: "Готово" }).click();
  await expect(page.getByRole("heading", { name: "Добрий день, Василь Петрович" })).toBeVisible();
  // Туторіал у програмі: тур «Брифінг» сам відкривається першого разу.
  await expect(page.getByRole("dialog", { name: "Класи" })).toBeVisible();
  await shot(page, "02-tur");
  await page.getByRole("button", { name: "Пропустити" }).click();

  // Клас з трьох учнів, двоє — з однаковим ім'ям
  await page.goto("/classes");
  await page.getByPlaceholder("Наприклад, 7-Б").fill("7-Б");
  await page.getByRole("button", { name: "Створити" }).click();
  await page.getByRole("textbox", { name: "Додати учнів" }).fill("Іваненко Олег\nПетренко Марія\nІваненко Олег");
  await page.getByRole("button", { name: "Додати" }).click();
  await expect(page.getByTestId("pin")).toHaveCount(3);
  const pins = await page.getByTestId("pin").allTextContents();
  expect(pins).toHaveLength(3);
  // PIN-и видно й потім, не лише відразу після додавання
  await page.reload();
  await expect(page.getByTestId("pin")).toHaveText(pins);
  await shot(page, "03-klas");

  // Оцінка системи: з заміром (тут — як на Маку розробника) форма тесту каже, скільки складатиметься банк.
  writeFileSync(join(process.env.TESTY_E2E_DATA!, "system-check.json"), JSON.stringify({ at: "2026-10-24T17:00:00.000Z", tokensPerSec: 30, promptPerSec: 420, cpu: "Apple M4", cores: 10, ramGb: 16, backend: "metal" }));

  // Презентація: прихований слайд не в тесті
  await page.goto("/presentations");
  await page.locator('input[type="file"][accept*=".pptx"]').setInputFiles(DECK);
  await page.getByRole("button", { name: "Завантажити" }).click();
  await expect(page.getByRole("heading", { name: "Умови фотосинтезу" })).toBeVisible();
  await expect(page.getByText("Питання будуть лише з позначених слайдів: 16 з 17.")).toBeVisible();
  await shot(page, "04-prezentatsiia");

  // Тест середньої складності: 5 питань з варіантами й 1 письмове на учня
  await page.getByLabel("Питань з варіантами").fill("5");
  // Письмових можна більше п'яти: поле приймає 12.
  await page.getByLabel("Письмових питань").fill("12");
  expect(await page.getByLabel("Письмових питань").evaluate((el: HTMLInputElement) => el.checkValidity())).toBe(true);
  await page.getByLabel("Письмових питань").fill("1");
  await expect(page.getByTestId("bank-estimate")).toHaveText("≈ 10 хв");
  // Сигнал Windows, коли питання складено: у браузері оболонки немає — підміняємо її місток.
  await page.evaluate(() => {
    const signals: string[] = [];
    Object.assign(window, { signals, testy: { signal: (title: string, body: string) => signals.push(`${title} | ${body}`) } });
  });
  await page.getByRole("button", { name: "Скласти питання" }).click();
  await expect(page.getByRole("heading", { name: "Банк питань" })).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => (window as unknown as { signals: string[] }).signals)).toEqual([expect.stringMatching(/^Питання складено \| «.+»: можна переглянути банк/)]);
  await shot(page, "05-bank");
  const bank = await db.question.count({ where: { status: "active" } });
  expect(bank).toBeGreaterThanOrEqual(10); // 5 на учня; банк може бути меншим за ціль (нестача)
  expect(await db.question.count({ where: { status: "active", type: "written" } })).toBeGreaterThanOrEqual(1);

  // Урок: спершу збір, PIN-и класу видно в «Класах» завжди.
  // Правильні відповіді учень бачить разом з оцінкою; «лише в журналі» — тоді й їх не видно.
  await expect(page.getByText("Правильні відповіді учень бачить")).toBeVisible();
  await page.getByLabel("лише в журналі, після мого перегляду").check();
  await expect(page.getByText("Правильні відповіді учень бачить")).toBeHidden();
  await page.getByLabel("одразу після перевірки").check();
  await expect(page.getByLabel("одразу, разом з оцінкою")).toBeChecked();
  await page.getByRole("button", { name: "Почати збір" }).click();
  await expect(page.getByRole("heading", { name: "Заходьте на тест" })).toBeVisible();
  const lessonUrl = page.url();

  const browser = await chromium.launch();
  try {
    const [a, b, c] = await Promise.all([mobile(browser, "Pixel 7", outside), mobile(browser, "iPhone 12", outside), mobile(browser, "Pixel 7", outside)]);
    const [pa, pb, pc] = await Promise.all([a.newPage(), b.newPage(), c.newPage()]);

    await pupilJoin(pa, "Іваненко Олег");
    await pupilRegister(pb, "марія петренко", "07-uchen-imia");
    await pupilJoin(pc, "Іваненко Олег (2)");

    // Чуже ім'я з іншого телефона не забрати: чекає на вчителя, а він бачить «Дозволити»
    const d = await mobile(browser, "Pixel 7", outside);
    const pd = await d.newPage();
    await pd.goto("/");
    await pd.getByRole("button", { name: /Петренко Марія/ }).click();
    await expect(pd.getByRole("heading", { name: "Це ім’я вже на зв’язку" })).toBeVisible();
    await pd.getByRole("button", { name: "Це я — попросити вчителя" }).click();
    await expect(pd.getByRole("heading", { name: "Це ім’я вже зайняте" })).toBeVisible();
    await expect(page.getByRole("button", { name: "ДОЗВОЛИТИ" })).toBeVisible();
    await d.close();
    // Поки вчитель не запустив тест, питань не видно навіть у відповіді сервера
    expect(((await (await pa.request.get("/api/me")).json()) as Me).questions).toEqual([]);
    await expect(page.getByTestId("joined-count")).toHaveText("3");
    await shot(page, "06-zbir");
    await shot(pa, "08-uchen-chekaie");

    // Учитель запускає тест для всіх: однаковий відлік, і всі починають одночасно
    await page.getByRole("button", { name: "Почати тест для всіх" }).click();
    for (const p of [pa, pb, pc]) await expect(p.getByText(`Питання 1 з ${PER_PUPIL}`)).toBeVisible({ timeout: 15_000 });
    await expect(pa.getByRole("dialog", { name: "Підказка" })).toBeVisible();
    await shot(pa, "09-uchen-pytannia");
    await expect(page.getByText("Тест іде")).toBeVisible();

    // Свій тест кожному: у двох Олегів різні набори
    const qa = ((await (await pa.request.get("/api/me")).json()) as Me).questions.map((q) => q.text);
    const qc = ((await (await pc.request.get("/api/me")).json()) as Me).questions.map((q) => q.text);
    expect(qa).not.toEqual(qc);

    // Письмове питання — поле для тексту
    expect(((await (await pa.request.get("/api/me")).json()) as Me).questions.filter((q) => !q.options)).toHaveLength(1);
    await answerAll(pa, db, "Іваненко Олег", 0, () => true, (reference) => reference);
    await answerAll(pb, db, "Петренко Марія", 0, () => false, () => WRONG_ANSWER);

    // Третій відповідає на два питання, губить мережу, відповідає далі, мережа повертається; письмове лишає порожнім
    const { correct: correctC, written: writtenC } = await variantOf(db, "Іваненко Олег", 1);
    const meC = (await (await pc.request.get("/api/me")).json()) as Me;
    const choiceC = meC.questions.flatMap((q, i) => (q.options ? [{ i, pos: correctC.get(q.id)! }] : []));
    const hintC = pc.getByRole("button", { name: "Зрозуміло" });
    if (await hintC.isVisible()) await hintC.click();
    const answerC = async (k: number) => {
      await toQuestion(pc, choiceC[k].i);
      await pc.locator(".option").nth(choiceC[k].pos).click();
    };
    await answerC(0);
    await answerC(1);
    await expect(pc.getByText("Збережено ✓")).toBeVisible();
    await c.setOffline(true);
    await answerC(2);
    await expect(pc.getByText(/Немає зв.язку/).first()).toBeVisible();
    await pc.reload().catch(() => undefined);
    await c.setOffline(false);
    await pc.reload();
    await expect(pc.getByText("Збережено ✓")).toBeVisible();
    // Після оновлення — те саме питання і та сама відповідь
    expect(await at(pc)).toBe(choiceC[2].i);
    await expect(pc.locator(".option").nth(choiceC[2].pos)).toHaveClass(/chosen/);

    await shot(page, "10-urok");
    await submit(pa, "11-pered-zdacheiu");
    for (const p of [pb, pc]) await submit(p);
    // Письмові перевіряє ШІ, сторінка сама переходить до жетона:
    // зразкова відповідь — повний бал, «Не знаю.» — нуль, порожня — нуль без ШІ
    await expect(pa.getByTestId("grade")).toHaveText("12", { timeout: 30_000 });
    await expect(pb.getByTestId("grade")).toHaveText("1", { timeout: 30_000 });
    const gradeC = String(toGrade12(3, 5 + writtenC.maxPoints)); // 3 з 5 з варіантами, письмове порожнє
    await expect(pc.getByTestId("grade")).toHaveText(gradeC, { timeout: 30_000 });
    await expect(pa.getByRole("heading", { name: "Тест здано" })).toBeVisible();
    if (SHOTS) await pa.waitForTimeout(1500);
    await shot(pa, "12-zheton");

    // Мої відповіді: ✓/✕ і під кожною помилкою — правильна відповідь, у письмовому — зразок
    await pb.getByRole("button", { name: "Мої відповіді" }).click();
    await expect(pb.getByRole("heading", { name: "Мої відповіді" })).toBeVisible();
    await expect(pb.getByRole("img", { name: "помилка" }).first()).toBeVisible();
    await expect(pb.getByText(/^Правильна:/)).toHaveCount(PER_PUPIL - 1);
    await expect(pb.getByText(/^Зразок:/)).toHaveCount(1);
    await shot(pb, "13-moi-vidpovidi");

    // Вчитель бачить оцінки
    await page.reload();
    await expect(page.getByTestId("grade")).toHaveText(["12", "1", gradeC]);

    // …і письмову відповідь з висновком ШІ за кожним критерієм; дає Марії бал — оцінку перераховано,
    // а відповідь стала прикладом для ШІ
    const { written: writtenB } = await variantOf(db, "Петренко Марія");
    await page.getByRole("link", { name: "Петренко Марія" }).click();
    await expect(page.locator("blockquote")).toHaveText(WRONG_ANSWER);
    await shot(page, "15-pysmova");
    await expect(page.getByText("ні", { exact: true }).first()).toBeVisible();
    await page.getByLabel("Бали").fill("1");
    await page.getByRole("button", { name: "Підтвердити" }).click();
    await expect(page.getByText("оцінено вчителем")).toBeVisible();
    await expect(page.getByTestId("grade")).toHaveText(String(toGrade12(1, 5 + writtenB.maxPoints)));
    expect(await db.gradeExample.count({ where: { questionId: writtenB.id } })).toBe(1);

    // Учитель завершує тест — учень бачить це й у «Моїх відповідях», а вчитель — результати
    await page.goto(lessonUrl);
    page.once("dialog", (d) => void d.accept());
    await page.getByRole("button", { name: "Завершити тест" }).click();
    await expect(page.getByRole("heading", { name: /Результати/ })).toBeVisible();
    if (SHOTS) await page.waitForTimeout(1000);
    await shot(page, "14-rezultaty");
    await expect(pb.getByText("Учитель завершив тест. Під кожною помилкою — правильна відповідь.")).toBeVisible({ timeout: 15_000 });

    // Журнал класу: оцінка кожного учня за урок, клік — його робота.
    const done = await db.session.findFirstOrThrow({ orderBy: { openedAt: "desc" }, include: { attempts: { where: { grade12: { not: null } } } } });
    await page.goto(`/classes/${done.classId}`);
    await expect(page.getByRole("heading", { name: /^Журнал/ })).toBeVisible();
    expect(done.attempts.length).toBeGreaterThan(0);
    for (const a of done.attempts) await expect(page.locator(`a[href="/sessions/${done.id}/attempts/${a.id}"]`)).toHaveText(String(a.grade12));
    if (SHOTS) await page.waitForTimeout(1500);
    await page.locator("#journal").evaluate((el) => el.scrollIntoView({ block: "start" }));
    await shot(page, "16-zhurnal");
    await page.goto(lessonUrl);

    // Прибрати все, що додав учитель і склав ШІ: урок з оцінками, тест, клас, презентацію —
    // кожне з підтвердженням, що саме зникне.
    const lesson = await db.session.findFirstOrThrow({ orderBy: { openedAt: "desc" }, include: { test: true } });
    const confirmations: string[] = [];
    page.on("dialog", (d) => (confirmations.push(d.message()), void d.accept()));
    await page.getByRole("button", { name: "ВИДАЛИТИ УРОК" }).click();
    await expect(page.getByRole("heading", { name: "Банк питань" })).toBeVisible();
    expect(await db.session.count({ where: { id: lesson.id } })).toBe(0);
    await page.getByRole("button", { name: "ВИДАЛИТИ", exact: true }).click();
    await expect(page).toHaveURL(/\/tests$/);
    expect(await db.test.count({ where: { id: lesson.testId } })).toBe(0);
    await page.goto(`/classes/${lesson.classId}`);
    await page.getByRole("button", { name: "ВИДАЛИТИ КЛАС" }).click();
    await expect(page).toHaveURL(/\/classes$/);
    expect(await db.pupil.count({ where: { classId: lesson.classId } })).toBe(0);
    await page.goto(`/presentations/${lesson.test.presentationId}`);
    await page.getByRole("button", { name: "ВИДАЛИТИ", exact: true }).click();
    await expect(page).toHaveURL(/\/presentations$/);
    expect(await db.presentation.count({ where: { id: lesson.test.presentationId } })).toBe(0);
    expect(confirmations).toEqual([
      expect.stringMatching(/^Видалити урок .* з роботами й оцінками всіх учнів \(3\)/),
      expect.stringMatching(/^Видалити тест «fotosyntez» з усіма питаннями/),
      expect.stringMatching(/^Видалити клас «7-Б» з усіма учнями \(3\)/),
      expect.stringMatching(/^Видалити «fotosyntez»\? Це не можна скасувати\.$/),
    ]);

    // Власні питання та перенесення матеріалів: новий готовий банк,
    // без повторного складання ШІ; далі — справжні форми, завантаження й імпорт файлів.
    await page.locator('input[type="file"][accept*=".pptx"]').setInputFiles(DECK);
    await page.getByRole("button", { name: "Завантажити", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Умови фотосинтезу" })).toBeVisible();
    const presentationId = page.url().split("/").at(-1)!;
    const ownTest = await db.test.create({ data: { teacherId: lesson.test.teacherId, presentationId, title: "Власні питання", difficulty: "medium", choicePerPupil: 3, status: "ready" } });
    await page.goto(`/tests/${ownTest.id}`);
    await page.getByText("Додати своє питання", { exact: true }).click();
    const choiceForm = page.locator("details").filter({ has: page.getByText("Додати своє питання", { exact: true }) });
    await choiceForm.getByPlaceholder("Питання", { exact: true }).fill("Який колір має сигнальний прапор?");
    await choiceForm.getByPlaceholder("Правильна відповідь", { exact: true }).fill("Зелений");
    for (const [i, answer] of ["Червоний", "Синій", "Жовтий"].entries()) await choiceForm.getByPlaceholder(`Неправильна відповідь ${i + 1}`).fill(answer);
    await choiceForm.getByRole("button", { name: "Додати", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Який колір має сигнальний прапор?", exact: true })).toBeVisible();
    await page.locator("summary").filter({ hasText: /^Додати письмове питання$/ }).click();
    await page.getByLabel("Текст письмового питання").fill("Поясніть порядок евакуації.");
    await page.getByLabel("Зразкова відповідь", { exact: true }).fill("Спочатку перевіряють безпеку маршруту.");
    await page.getByLabel("Критерій 1", { exact: true }).fill("Перевірка безпеки маршруту");
    await page.getByRole("button", { name: "Додати письмове питання", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Поясніть порядок евакуації.", exact: true })).toBeVisible();

    const bankDownload = page.waitForEvent("download");
    await page.getByRole("link", { name: "Банк у файл" }).click();
    const bankFile = await (await bankDownload).path();
    const exported = JSON.parse(readFileSync(bankFile!, "utf8"));
    expect(exported.questions.map((q: { source: string }) => q.source)).toEqual(["teacher", "teacher"]);
    await page.goto("/tests");
    await page.locator('input[type="file"]').setInputFiles(bankFile!);
    await page.getByRole("button", { name: "Переглянути перед імпортом" }).click();
    await expect(page.getByRole("region", { name: "Перегляд імпорту" })).toContainText("Додасться питань: 2");
    await page.getByRole("button", { name: "Завантажити банк" }).click();
    await expect(page.getByRole("heading", { name: "Поясніть порядок евакуації.", exact: true })).toBeVisible();
    expect(page.url()).not.toContain(ownTest.id);

    await page.goto(`/presentations/${presentationId}`);
    const materialsDownload = page.waitForEvent("download");
    await page.getByRole("link", { name: "Експортувати презентацію з питаннями" }).click();
    const materialsFile = await (await materialsDownload).path();
    // На «Презентаціях» — лише один «Вибрати файл»; комплект з іншого комп’ютера — у «Налаштуваннях».
    await page.goto("/presentations");
    await expect(page.locator('input[type="file"]')).toHaveCount(1);
    await page.goto("/settings");
    await page.locator('input[accept=".testy"]').setInputFiles(materialsFile!);
    await page.getByRole("button", { name: "Переглянути перед імпортом" }).click();
    await expect(page.getByRole("region", { name: "Перегляд імпорту" })).toContainText("Слайдів: 17");
    await page.getByRole("button", { name: "Імпортувати комплект" }).click();
    await expect(page.getByRole("heading", { name: "Умови фотосинтезу" })).toBeVisible();
    const importedId = page.url().split("/").at(-1)!;
    expect(importedId).not.toBe(presentationId);
    const transferred = await db.presentation.findUniqueOrThrow({ where: { id: importedId }, include: { slides: true, tests: { include: { questions: true } } } });
    expect(transferred.slides).toHaveLength(17);
    expect(transferred.tests).toHaveLength(1);
    expect(transferred.tests[0].questions).toHaveLength(2);
    expect(transferred.tests[0].questions.every((q) => q.source === "teacher")).toBe(true);
  } finally {
    await browser.close();
    await db.$disconnect();
  }
  expect(outside).toEqual([]);
  // Сервери (вчитель, учень, worker) теж не виходили в мережу.
  const log = join(process.env.TESTY_E2E_DATA!, "no-network.log");
  expect(existsSync(log) ? readFileSync(log, "utf8") : "").toBe("");
});
