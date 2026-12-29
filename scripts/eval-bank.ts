/**
 * Оцінка складання питань справжнім кодом програми на живій моделі:
 * `npx tsx scripts/eval-bank.ts <вихідна тека> [файл …]`. Без файлів — обидва
 * зразки (PPTX і PDF). Слайди — ті, що програма бере за замовчуванням (не
 * приховані, з текстом), середня складність, 10 питань з варіантами й 1
 * письмове на учня. Результат — markdown для ручного перегляду, підсумок і
 * журнал запитів (вид, час, токени) у JSON.
 *
 * `TESTY_EVAL_FIXTURES=<тека>` — записувати відповіді ШІ (режим fill): прогін
 * зміненого коду бере з запису всі запити, що не змінилися, і живу модель
 * питає лише про нові. Так два варіанти порівнюються на тих самих чернетках.
 * `TESTY_EVAL_LANG=off` — без перевірки правопису офлайн (як до 20.10).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import { createLlm, fixtureKey, type LlmRequest } from "@/lib/llm/client";
import { parsePresentation } from "@/lib/parse";
import { generateBank, WORKERS } from "@/lib/questions/generate";
import { bankTargets } from "@/lib/questions/levels";
import { langCheck } from "@/lib/text/spell";

const root = join(import.meta.dirname, "..");
const outDir = process.argv[2] ?? join(root, "build/eval");
const files = process.argv.length > 3 ? process.argv.slice(3).map((f) => resolve(f)) : ["fotosyntez.pptx", "khmelnychchyna.pdf"].map((f) => join(root, "tests/fixtures/decks", f));
mkdirSync(outDir, { recursive: true });

const kindOf = (req: LlmRequest) => {
  const questions = (req.schema as { properties: { questions?: { items: { required: string[] } } } }).properties.questions;
  if (!questions) return "proofread";
  const required = questions.items.required;
  return required.includes("distractors") ? "choice" : required.includes("reference_answer") ? "written" : "verify";
};
const log: { deck: string; kind: string; startS: number; ms: number; outTokens: number; replayed: boolean }[] = [];
let deck = "", t0 = 0;
const fixturesDir = process.env.TESTY_EVAL_FIXTURES;
const live = createLlm({ mode: fixturesDir ? "fill" : "live", baseUrl: process.env.TESTY_LLM_URL ?? "http://127.0.0.1:47801", fixturesDir: fixturesDir ?? "/dev/null" });
const llm = {
  chatJson: async <T,>(req: LlmRequest) => {
    const startS = Math.round((Date.now() - t0) / 100) / 10;
    const replayed = !!fixturesDir && existsSync(join(fixturesDir, `${fixtureKey(req)}.json`));
    const r = await live.chatJson<T>(req);
    log.push({ deck, kind: kindOf(req), startS, ms: r.ms, outTokens: r.outTokens, replayed });
    return r;
  },
};

const summary: Record<string, unknown> = {};
let md = "";
for (const file of files) {
  deck = basename(file);
  const { slides } = await parsePresentation(new Uint8Array(readFileSync(file)));
  const content = slides.filter((s) => !s.hidden && s.text.trim()).map((s) => ({ n: s.n, text: s.text, notes: s.notes }));
  const targets = bankTargets(10, 1, "medium");
  t0 = Date.now();
  const title = deck.replace(/\.[^.]+$/, "");
  const lang = process.env.TESTY_EVAL_LANG === "off" ? undefined : await langCheck([title, ...content.map((s) => `${s.text}\n${s.notes}`)].join("\n"));
  const r = await generateBank({ title, slides: content, targets }, llm, undefined, WORKERS, lang);
  const seconds = Math.round((Date.now() - t0) / 1000);
  const mine = log.filter((x) => x.deck === deck);
  const byKind = Object.fromEntries(["choice", "verify", "written", "proofread"].map((k) => [k, { calls: mine.filter((x) => x.kind === k).length, outTokens: mine.filter((x) => x.kind === k).reduce((s, x) => s + x.outTokens, 0), seconds: Math.round(mine.filter((x) => x.kind === k).reduce((s, x) => s + x.ms, 0) / 1000) }]));
  summary[deck] = { seconds, slides: content.length, chars: content.reduce((s, x) => s + x.text.length, 0), calls: mine.length, liveCalls: mine.filter((x) => !x.replayed).length, outTokens: mine.reduce((s, x) => s + x.outTokens, 0), byKind, accepted: r.choice.length, written: r.written.length, shortfall: r.shortfall, rejected: r.rejected.length, rejectReasons: r.rejected.reduce<Record<string, number>>((m, x) => ((m[x.fails[0].replace(/«.*/, "«…»")] = (m[x.fails[0].replace(/«.*/, "«…»")] ?? 0) + 1), m), {}) };
  md += `# ${deck} — ${seconds} с, прийнято ${r.choice.length}+${r.written.length}, нестача ${r.shortfall}\n\n`;
  r.choice.forEach((q, i) => (md += `${i + 1}. [Р${q.level}] **${q.question}**\n   - ✔ ${q.answer}\n${q.distractors.map((d) => `   - ✘ ${d}`).join("\n")}\n   - слайд ${q.slides}: «${q.quote}»\n`));
  r.written.forEach((q) => (md += `- ✍ **${q.question}** — зразок: ${q.reference_answer}; критерії: ${q.criteria.map((c) => `${c.text} (${c.points})`).join("; ")}\n`));
  md += `\n## Відкинуто (${r.rejected.length})\n${r.rejected.map((x) => `- ${x.fails.join("; ")} — ${(x.draft as { question?: string }).question ?? ""}`).join("\n")}\n\n`;
  writeFileSync(join(outDir, "bank.md"), md);
  writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 1));
  writeFileSync(join(outDir, "calls.json"), JSON.stringify(log, null, 1));
  writeFileSync(join(outDir, `${deck}.json`), JSON.stringify(r, null, 1));
  console.log(deck, JSON.stringify(summary[deck]));
}
