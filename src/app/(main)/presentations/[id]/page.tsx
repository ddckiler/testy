import Link from "next/link";
import { notFound } from "next/navigation";

import { AutoRefresh } from "@/components/client";
import { cx } from "@/components/ui";
import { isDocumentFormat } from "@/lib/parse/types";
import { parts as partsWord, slides as slidesWord } from "@/lib/plural";
import { toggleSlide } from "@/server/actions/presentations";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { lastSystemCheck } from "@/server/system-check";

import { CreateTestForm } from "./create-test-form";
import { ManagePresentation } from "./manage";

/** Презентація: що програма прочитала з кожного слайда, які підуть у питання, і складання тесту. */
export default async function PresentationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const teacher = await requireTeacher();
  const db = await getDb();
  const p = await db.presentation.findFirst({ where: { id, teacherId: teacher.id }, include: { slides: { orderBy: { n: "asc" } } } });
  if (!p) notFound();
  const included = p.slides.filter((s) => s.included).length;
  const [tests, lessons] = await Promise.all([db.test.count({ where: { presentationId: p.id } }), db.session.count({ where: { test: { presentationId: p.id } } })]);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link href="/presentations" className="font-mono text-xs tracking-[0.12em] text-olive">
            ПРЕЗЕНТАЦІЇ
          </Link>
          <span className="font-mono text-xs text-muted2"> / {p.title.toUpperCase()}</span>
          {p.archivedAt && <span className="ml-2 rounded bg-line/70 px-1.5 font-mono text-[11px] font-semibold tracking-[0.1em] text-olive-dk">В АРХІВІ</span>}
          <h1 className="display mt-1 text-[40px] leading-none text-olive-dk">{p.title}</h1>
          <p className="mt-1 text-[15px] text-muted">
            {p.fileName} · {p.slides.length} {(isDocumentFormat(p.format) ? partsWord : slidesWord)(p.slides.length)}
          </p>
        </div>
        <ManagePresentation id={p.id} title={p.title} archived={!!p.archivedAt} tests={tests} lessons={lessons} />
      </div>
      {p.status === "ready" && <div className="text-sm text-muted">
        <a href={`/presentations/${p.id}/export`} className="font-semibold text-olive-dk underline">Експортувати презентацію з питаннями</a>
        <p>Збережіть комплект .testy на флешку. На іншому комп’ютері відкрийте «Презентації» → «Імпортувати комплект».</p>
        <p>Готові тести: {tests}. Знайти їх можна в розділі <Link href="/tests" className="underline">«Тести»</Link>.</p>
      </div>}
      {(p.status === "queued" || p.status === "parsing") && (
        <div className="flex items-center gap-4 rounded-[14px] bg-olive-dk p-5 text-sand">
          <AutoRefresh every={1500} />
          <span aria-hidden="true" className="radar-bg relative h-12 w-12 overflow-hidden rounded-full border-2 border-olive">
            <span className="radar-sweep absolute inset-0 animate-sweep rounded-full" />
          </span>
          <p>Читаю презентацію… Це кілька секунд.</p>
        </div>
      )}
      {p.status === "failed" && (
        <div className="rounded-[14px] border-2 border-stamp/50 bg-stamp-soft/50 p-5">
          <p className="font-semibold text-stamp">Не вдалося прочитати файл</p>
          <p className="text-stamp">{p.error}</p>
        </div>
      )}
      {p.status === "ready" && (
        <div className="flex flex-wrap items-start gap-6">
          <section aria-labelledby="slides" className="flex min-w-0 flex-[3_1_460px] flex-col gap-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2.5">
              <h2 id="slides" className="display text-[22px] text-olive-dk">
                Розвідка: що прочитано
              </h2>
              <span className="text-[13px] text-muted">
                Питання будуть лише з позначених {isDocumentFormat(p.format) ? "частин" : "слайдів"}: {included} з {p.slides.length}.
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {p.slides.map((s, i) => {
                const body = s.text.split("\n").slice(1).join(" ").trim();
                return (
                  <div key={s.id} className={cx("flex animate-rise flex-col gap-2 rounded-xl border-[1.5px] p-2.5 transition-opacity", s.included ? "border-khaki bg-paper" : "border-dashed border-khaki-dk bg-transparent opacity-60")} style={{ animationDelay: `${Math.min(i, 15) * 0.03}s` }}>
                    <div className="relative flex aspect-video flex-col gap-1 overflow-hidden rounded-lg border border-[#DCD1B2] bg-cream p-2.5">
                      <span className="font-mono text-[10px] text-muted2">{s.n}</span>
                      <h3 className="line-clamp-2 text-[13px] leading-tight font-bold">{s.title || "Без заголовка"}</h3>
                      <p className="line-clamp-4 text-[11px] leading-snug text-muted">{body || s.ocrText || (s.images ? "Лише картинка" : "Тексту немає")}</p>
                      {s.ocrText && <span className="absolute right-1.5 bottom-1.5 rounded bg-signal px-1.5 font-mono text-[9px] font-bold tracking-[0.1em]">ТЕКСТ З КАРТИНКИ</span>}
                    </div>
                    <form action={toggleSlide}>
                      <input type="hidden" name="slideId" value={s.id} />
                      <button aria-pressed={s.included} className={cx("flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px]", s.included ? "font-semibold text-olive-dk" : "text-muted")}>
                        <span className={cx("flex h-[18px] w-[18px] items-center justify-center rounded border-[1.5px] text-[11px]", s.included ? "border-olive bg-olive text-[#F2ECD9]" : "border-khaki-dk")}>{s.included ? "✓" : ""}</span>
                        {s.included ? "У тесті" : "Не в тесті"}
                      </button>
                    </form>
                  </div>
                );
              })}
            </div>
          </section>
          <section className="flex min-w-0 flex-[1_1_300px] flex-col gap-4 rounded-[14px] border-[1.5px] border-khaki bg-paper/95 p-5 lg:sticky lg:top-6 lg:max-w-[380px]">
            <CreateTestForm presentationId={p.id} title={p.title} disabled={included === 0} check={lastSystemCheck()} />
          </section>
        </div>
      )}
    </div>
  );
}
