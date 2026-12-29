/**
 * Демо-дані для перегляду екранів без моделі ШІ: учитель, клас із PIN-ами, тест
 * «Фотосинтез» і урок на зборі. Окрема тека (data-demo), справжні дані не чіпає.
 *
 *   TESTY_DATA_DIR=data-demo npx tsx scripts/demo.ts
 *   TESTY_DATA_DIR=data-demo TESTY_LLM=replay npm run dev
 *
 * Вхід учителя — пароль DEMO_PASSWORD нижче; PIN-и учнів скрипт друкує.
 */
import { rmSync } from "node:fs";

import { hashSecret } from "@/lib/auth/password";
import { getDb } from "@/server/db";
import { applyMigrations } from "@/server/migrate";
import { dataDir, dbFile } from "@/server/paths";
import { createSession } from "@/server/sessions";

const DEMO_PASSWORD = "demo-parol-2026";
const PUPILS: [string, string][] = [
  ["Бойко Анна", "5162"],
  ["Гнатюк Юлія", "8840"],
  ["Дорошенко Тарас", "1937"],
  ["Іваненко Олег", "6025"],
  ["Іваненко Олег", "4817"],
  ["Мельник Ірина", "2093"],
  ["Шевчук Назар", "7356"],
  ["Коваль Дмитро", "3608"],
];
const CHOICE: [number, string, string, string[]][] = [
  [1, "Де переважно розташовані продихи на листку рослини?", "На нижньому боці листка", ["Лише на верхньому боці листка", "У центрі листка", "По краях листка"]],
  [1, "Яка речовина утворюється з глюкози як запасна?", "Крохмаль", ["Целюлоза", "Білок", "Жир"]],
  [1, "У яких органелах клітини відбувається фотосинтез?", "У хлоропластах", ["У мітохондріях", "У ядрі", "У рибосомах"]],
  [1, "Який газ рослина поглинає під час фотосинтезу?", "Вуглекислий газ", ["Кисень", "Азот", "Водень"]],
  [1, "Який пігмент надає листкам зеленого кольору?", "Хлорофіл", ["Каротин", "Меланін", "Гемоглобін"]],
  [2, "Що показує дослід із йодом на листку, частину якого закрили від світла?", "Крохмаль утворюється лише на світлі", ["Крохмаль утворюється в темряві", "Йод руйнує хлорофіл", "У листку немає крохмалю"]],
  [2, "Що відбувається в темновій фазі фотосинтезу?", "З вуглекислого газу утворюється глюкоза", ["Вода розщеплюється на кисень і водень", "Хлорофіл поглинає світло", "Рослина виділяє кисень"]],
  [2, "Навіщо рослині вода під час фотосинтезу?", "Вона розщеплюється, і виділяється кисень", ["Вона охолоджує листок", "З неї утворюється хлорофіл", "Вона розчиняє крохмаль"]],
  [2, "Чому восени листя жовтіє?", "Руйнується хлорофіл", ["Листок накопичує воду", "Посилюється фотосинтез", "Утворюється більше крохмалю"]],
  [3, "Рослину на тиждень поставили в темну шафу. Що станеться із запасами крохмалю в листках?", "Вони зменшаться", ["Вони збільшаться", "Вони не зміняться", "Вони стануть хлорофілом"]],
  [3, "У теплицю додали вуглекислого газу. Як зміниться фотосинтез, якщо світла й води досить?", "Посилиться", ["Зупиниться", "Не зміниться", "Сповільниться"]],
  [3, "Мишу посадили під скляний ковпак разом із рослиною на світлі. Чому вона не загинула?", "Рослина виділяла кисень", ["Рослина поглинала кисень", "Під ковпаком був азот", "Миша дихала вуглекислим газом"]],
];
const WRITTEN: [string, string, [string, number][]][] = [
  ["Яке головне значення фотосинтезу для життя на Землі?", "Фотосинтез утворює органічні речовини — їжу для живих організмів — і виділяє кисень, яким вони дихають.", [["Органічні речовини чи їжа для організмів", 1], ["Виділення кисню", 1]]],
  ["Поясни, чому рослина не росте в повній темряві.", "Без світла не відбувається фотосинтез, тож рослина не утворює органічних речовин для росту й витрачає запаси.", [["Без світла немає фотосинтезу", 1], ["Немає органічних речовин для росту", 1]]],
];

async function main() {
  rmSync(dataDir(), { recursive: true, force: true });
  applyMigrations(dbFile(), "prisma/migrations");
  const db = await getDb();
  const teacher = await db.teacher.create({ data: { name: "Василь Петрович", passwordHash: await hashSecret(DEMO_PASSWORD) } });
  const klass = await db.class.create({ data: { teacherId: teacher.id, name: "7-Б" } });
  for (const [i, [fullName, pin]] of PUPILS.entries()) await db.pupil.create({ data: { classId: klass.id, fullName, pin, pinHash: await hashSecret(pin), position: i + 1 } });
  const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "Фотосинтез", fileName: "fotosyntez.pptx", fileHash: "0".repeat(64), format: "pptx", status: "ready" } });
  await db.slide.createMany({ data: ["Що таке фотосинтез", "Умови фотосинтезу", "Хлоропласти", "Світлова фаза", "Темнова фаза", "Дослід із йодом"].map((title, i) => ({ presentationId: p.id, n: i + 1, title, text: title })) });
  const test = await db.test.create({ data: { teacherId: teacher.id, presentationId: p.id, title: "Фотосинтез", difficulty: "medium", choicePerPupil: 6, writtenPerPupil: 1, timeLimitMin: 20, status: "ready" } });
  await db.question.createMany({ data: CHOICE.map(([level, text, answer, distractors]) => ({ testId: test.id, type: "choice", level, text, answer, distractors: JSON.stringify(distractors), quote: answer, slides: "[1]" })) });
  await db.question.createMany({ data: WRITTEN.map(([text, reference, criteria]) => ({ testId: test.id, type: "written", level: 2, text, reference, criteria: JSON.stringify(criteria.map(([t, points]) => ({ text: t, points }))), maxPoints: 2, quote: reference, slides: "[1]" })) });
  const session = await createSession(db, { testId: test.id, classId: klass.id });
  console.log(`Демо в ${dataDir()}: учитель «${teacher.name}», пароль ${DEMO_PASSWORD}; урок ${session.id} на зборі.`);
  console.log(PUPILS.map(([n, pin]) => `${n} — ${pin}`).join("\n"));
  await db.$disconnect();
}

void main();
