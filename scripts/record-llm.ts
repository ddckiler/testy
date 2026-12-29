/**
 * `npm run record:llm` — записує відповіді живої моделі як зразки для тестів
 * (tests/fixtures/llm). Той самий файл і ті самі параметри, що в
 * tests/e2e/journey.spec.ts: середня складність, 5 питань з варіантами й 1
 * письмове на учня, а також перевірка письмових відповідей, які там пишуть
 * учні (зразкова відповідь і «Не знаю.»). Змінили промпт, схему чи зразок
 * презентації — запишіть знову.
 * `--fill` — не стирати наявні зразки, а дописати лише відсутні (шлях змінився
 * з одного боку, а решта записів ще годиться).
 * Потрібен llama-server на TESTY_LLM_URL (за замовчуванням 127.0.0.1:47801).
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { gradeWritten, type Criterion } from "@/lib/grading/grade";
import { createLlm } from "@/lib/llm/client";
import { openDb } from "@/server/db";
import { storeFile } from "@/server/files";
import { applyMigrations } from "@/server/migrate";
import { handleGenerate } from "@/worker/handlers/generate";
import { handleParse } from "@/worker/handlers/parse";

const root = join(import.meta.dirname, "..");
/** Хибна письмова відповідь учня в e2e (tests/e2e/journey.spec.ts). */
const WRONG_ANSWER = "Не знаю.";
const fixtures = join(root, "tests/fixtures/llm");
const dir = mkdtempSync(join(tmpdir(), "testy-record-"));
const file = join(dir, "testy.db");
applyMigrations(file, join(root, "prisma/migrations"));
const db = await openDb(file);

const fill = process.argv.includes("--fill");
if (!fill) rmSync(fixtures, { recursive: true, force: true });
const llm = createLlm({ mode: fill ? "fill" : "record", baseUrl: process.env.TESTY_LLM_URL ?? "http://127.0.0.1:47801", fixturesDir: fixtures });

const teacher = await db.teacher.create({ data: { name: "Запис", passwordHash: "x" } });
const filesDir = join(dir, "files");
const hash = storeFile(new Uint8Array(readFileSync(join(root, "tests/fixtures/decks/fotosyntez.pptx"))), filesDir);
const p = await db.presentation.create({ data: { teacherId: teacher.id, title: "fotosyntez", fileName: "fotosyntez.pptx", fileHash: hash, format: "pptx" } });
await handleParse(db, { presentationId: p.id }, filesDir);
const t = await db.test.create({ data: { teacherId: teacher.id, presentationId: p.id, title: "fotosyntez", difficulty: "medium", choicePerPupil: 5, writtenPerPupil: 1 } });
const started = Date.now();
await handleGenerate(db, llm, { testId: t.id });
const done = await db.test.findUniqueOrThrow({ where: { id: t.id }, include: { questions: true } });
// Ті самі вхідні дані, що в handleGrade: без прикладів учителя, текст — як його ввів учень.
const written = done.questions.filter((q) => q.type === "written" && q.status === "active");
for (const q of written)
  for (const answer of [q.reference, WRONG_ANSWER]) {
    const r = await gradeWritten(llm, { question: q.text, reference: q.reference, criteria: JSON.parse(q.criteria) as Criterion[], answer, examples: [] });
    console.log(`перевірка «${answer.slice(0, 30)}…»: ${r.points} з ${r.maxPoints}${r.flags.length ? `, ${r.flags.join(", ")}` : ""}`);
  }
console.log(`записано за ${Math.round((Date.now() - started) / 1000)} с: ${done.questions.length} питань (письмових ${written.length}), нестача ${done.shortfall}, стан ${done.status}`);
await db.$disconnect();
