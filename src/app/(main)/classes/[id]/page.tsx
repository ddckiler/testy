import Link from "next/link";
import { notFound } from "next/navigation";
import QRCode from "qrcode";

import { DeleteForm } from "@/components/delete-form";
import { BRAND } from "@/lib/brand";
import { lessons as lessonsWord, pupils as pupilsWord } from "@/lib/plural";
import { pupilLabels } from "@/lib/pupil-labels";
import { removeClass, removePupil } from "@/server/actions/classes";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { pupilUrls } from "@/server/network";

import { AddPupilsForm, PinCell, PinsToggle, PrintCardsButton, ResetPinButton } from "./forms";

/** Клас: учні й їхні PIN-и — їх завжди видно вчителю, на проєкторі можна сховати. */
export default async function ClassPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const teacher = await requireTeacher();
  const db = await getDb();
  const [klass, all] = await Promise.all([
    db.class.findFirst({ where: { id, teacherId: teacher.id }, include: { pupils: { where: { removedAt: null }, orderBy: { position: "asc" } } } }),
    db.class.findMany({ where: { teacherId: teacher.id, archivedAt: null }, include: { _count: { select: { pupils: { where: { removedAt: null } } } } }, orderBy: { name: "asc" } }),
  ]);
  if (!klass) notFound();
  // Журнал: усі уроки класу з оцінкою кожного учня — історія по учнях.
  const lessons = await db.session.findMany({ where: { classId: klass.id }, orderBy: { openedAt: "asc" }, include: { test: { select: { title: true } }, attempts: { select: { id: true, pupilId: true, grade12: true, submittedAt: true } } } });
  const lessonCount = lessons.length;
  const url = pupilUrls()[0] ?? null;
  const qr = url ? await QRCode.toString(url, { type: "svg", margin: 0 }) : null;
  const labels = pupilLabels(klass.pupils);
  const fresh = new Date().getTime() - 10 * 60_000;
  const rows = klass.pupils.map((p, i) => ({ id: p.id, label: labels[i].label, pin: p.pin, isNew: p.createdAt.getTime() > fresh }));
  const newCount = rows.filter((r) => r.isNew).length;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3.5 print:hidden">
        <h1 className="display text-[40px] leading-none text-olive-dk">Класи</h1>
        <nav aria-label="Класи" className="flex flex-wrap gap-2">
          {all.map((c) => (
            <Link
              key={c.id}
              href={`/classes/${c.id}`}
              aria-current={c.id === klass.id ? "page" : undefined}
              className={
                "inline-flex min-h-[42px] items-center rounded-lg px-4 font-mono text-sm font-semibold " +
                (c.id === klass.id ? "bg-olive-dk text-sand" : "border-[1.5px] border-khaki text-olive-dk hover:bg-paper")
              }
            >
              {c.name} · {c._count.pupils}
            </Link>
          ))}
          <Link href="/classes" className="inline-flex min-h-[42px] items-center rounded-lg border-[1.5px] border-dashed border-khaki-dk px-4 font-mono text-sm font-semibold text-olive">
            + НОВИЙ КЛАС
          </Link>
        </nav>
      </header>

      <div className="flex flex-wrap items-start gap-5 print:block">
        <section aria-labelledby="roster" className="min-w-0 flex-[3_1_460px] overflow-hidden rounded-[14px] border-[1.5px] border-khaki bg-paper/95 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-olive-dk px-[18px] py-3.5 text-sand">
            <h2 id="roster" className="display text-[22px] tracking-[0.03em]">
              Особовий склад · {klass.name}
            </h2>
            <span className="font-mono text-xs tracking-[0.12em] text-pale">
              {rows.length} {pupilsWord(rows.length).toUpperCase()}
              {newCount ? ` · ${newCount} ЩОЙНО ДОДАНІ` : ""}
            </span>
          </div>
          {rows.length === 0 ? (
            <p className="p-5 text-muted">Учнів ще немає — і це нормально: на першому уроці кожен впише ім’я й прізвище сам і з’явиться тут. Для контрольних «з PIN» вставте список праворуч — кожен отримає PIN.</p>
          ) : (
            <>
              <div role="note" className="flex flex-wrap items-center gap-3 bg-signal-soft px-[18px] py-3 text-sm">
                <span>
                  <strong>PIN-и потрібні лише для тестів «з PIN»</strong> (контрольні) — зазвичай учні заходять просто за іменем. Забув учень — підкажіть звідси; на проєкторі PIN-и можна сховати.
                </span>
                <PinsToggle />
                <PrintCardsButton />
              </div>
              <table className="w-full border-collapse text-[15px]">
                <thead>
                  <tr className="text-left font-mono text-[11px] tracking-[0.14em] text-muted">
                    <th className="px-[18px] py-2.5 font-medium">№</th>
                    <th className="px-1.5 py-2.5 font-medium">УЧЕНЬ</th>
                    <th className="px-1.5 py-2.5 font-medium">PIN</th>
                    <th className="px-[18px] py-2.5 text-right font-medium">ДІЇ</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.id} className={"animate-rise border-t border-dashed border-line " + (r.isNew ? "bg-signal-soft/45" : "")} style={{ animationDelay: `${Math.min(i, 20) * 0.03}s` }}>
                      <td className="px-[18px] py-2.5 font-mono text-muted2">{i + 1}</td>
                      <td className="px-1.5 py-2.5 font-semibold">{r.label}</td>
                      <td className="px-1.5 py-2.5">
                        <PinCell pin={r.pin} />
                      </td>
                      <td className="px-[18px] py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          <ResetPinButton pupilId={r.id} />
                          <form action={removePupil}>
                            <input type="hidden" name="pupilId" value={r.id} />
                            <button className="rounded-md px-2 py-1 font-mono text-xs tracking-[0.08em] text-muted hover:bg-sand">ПРИБРАТИ</button>
                          </form>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>

        <aside className="flex min-w-0 flex-[2_1_300px] flex-col gap-4">
          <section aria-labelledby="add" className="flex flex-col gap-2.5 rounded-[14px] border-[1.5px] border-khaki bg-paper/95 p-[18px] print:hidden">
            <h2 id="add" className="kicker text-[13px]">
              Додати учнів
            </h2>
            <AddPupilsForm classId={klass.id} />
          </section>
          <section aria-label="Так виглядає картка з PIN" className="flex flex-col gap-2 print:hidden">
            <div className="kicker">Картка учня (друк)</div>
            <div className="flex -rotate-[1.2deg] items-center gap-3.5 rounded-[10px] border-2 border-dashed border-khaki-dk bg-cream px-[18px] py-4 shadow-[0_14px_24px_-16px_rgba(47,56,32,0.6)]">
              <div className="min-w-0 flex-1">
                <div className="font-mono text-[10px] tracking-[0.18em] text-muted">
                  {BRAND.toUpperCase()} · {klass.name}
                </div>
                <div className="display truncate text-[22px] text-olive-dk">{rows[0]?.label ?? "Прізвище Ім’я"}</div>
                <div className="text-xs text-muted">Wi-Fi класу → QR на дошці → ім’я → PIN</div>
              </div>
              <div className="text-center">
                <div className="font-mono text-[10px] tracking-[0.18em] text-muted">PIN</div>
                <div className="font-mono text-[28px] font-bold tracking-[0.16em]">{rows[0]?.pin ?? "0000"}</div>
              </div>
            </div>
          </section>
          <div className="flex justify-end print:hidden">
            <DeleteForm
              action={removeClass}
              fields={{ classId: klass.id }}
              question={`Видалити клас «${klass.name}» з усіма учнями (${rows.length})?${lessonCount ? ` Разом з ним зникнуть ${lessonCount} ${lessonsWord(lessonCount)} з оцінками.` : ""} Це не можна скасувати.`}
            >
              ВИДАЛИТИ КЛАС
            </DeleteForm>
          </div>
        </aside>

        {lessons.length > 0 && rows.length > 0 && (
          <section aria-labelledby="journal" className="min-w-0 basis-full overflow-hidden rounded-[14px] border-[1.5px] border-khaki bg-paper/95 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2.5 bg-olive-dk px-[18px] py-3.5 text-sand">
              <h2 id="journal" className="display text-[22px] tracking-[0.03em]">
                Журнал · {klass.name}
              </h2>
              <span className="font-mono text-xs tracking-[0.12em] text-pale">
                {lessons.length} {lessonsWord(lessons.length).toUpperCase()}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[15px]">
                <thead>
                  <tr className="text-left font-mono text-[11px] tracking-[0.1em] text-muted">
                    <th className="sticky left-0 bg-paper px-[18px] py-2.5 font-medium">УЧЕНЬ</th>
                    {lessons.map((l) => (
                      <th key={l.id} className="px-2 py-2.5 text-center font-medium" title={l.test.title}>
                        <Link href={`/sessions/${l.id}`} className="block hover:text-olive">
                          {l.openedAt.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" })}
                          <span className="block max-w-[96px] truncate normal-case tracking-normal">{l.test.title}</span>
                        </Link>
                      </th>
                    ))}
                    <th className="px-[18px] py-2.5 text-right font-medium">СЕРЕДНЯ</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const marks = lessons.map((l) => l.attempts.find((a) => a.pupilId === r.id));
                    const graded = marks.flatMap((a) => (a?.grade12 != null ? [a.grade12] : []));
                    return (
                      <tr key={r.id} className="border-t border-dashed border-line">
                        <td className="sticky left-0 bg-paper px-[18px] py-2 font-semibold whitespace-nowrap">{r.label}</td>
                        {marks.map((a, i) => (
                          <td key={lessons[i].id} className="px-2 py-2 text-center font-mono">
                            {a?.grade12 != null ? (
                              <Link href={`/sessions/${lessons[i].id}/attempts/${a.id}`} className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-md bg-sand font-bold text-olive-dk hover:bg-olive hover:text-[#F2ECD9]">
                                {a.grade12}
                              </Link>
                            ) : (
                              <span className="text-muted2" title={a?.submittedAt ? "Ще перевіряється" : "Немає оцінки"}>
                                {a?.submittedAt ? "…" : "—"}
                              </span>
                            )}
                          </td>
                        ))}
                        <td className="px-[18px] py-2 text-right font-mono font-semibold">{graded.length ? (graded.reduce((x, y) => x + y, 0) / graded.length).toFixed(1).replace(".", ",") : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Картки для друку: ім'я, клас, PIN і QR сторінки учня. На екрані їх не видно. */}
        <div className="hidden grid-cols-2 gap-3 print:grid">
          {rows.map((r) => (
            <div key={r.id} className="flex break-inside-avoid items-center gap-4 rounded-lg border-2 border-dashed border-[#9C9273] p-4">
              {qr && <div className="w-24 shrink-0" dangerouslySetInnerHTML={{ __html: qr }} />}
              <div>
                <p className="font-mono text-xs tracking-[0.16em] text-[#5E604F]">
                  {BRAND.toUpperCase()} · {klass.name}
                </p>
                <p className="text-lg font-semibold">{r.label}</p>
                <p className="mt-1">
                  PIN: <span className="font-mono text-2xl font-bold tracking-[0.16em]">{r.pin ?? "попросіть новий"}</span>
                </p>
                {url && <p className="mt-1 font-mono text-xs">{url}</p>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
