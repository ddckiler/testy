import Link from "next/link";
import type { ReactNode } from "react";

import { AutoRefresh, PrintButton } from "@/components/client";
import { Counter } from "@/components/fx";
import { icons } from "@/components/icons";
import { DeleteForm } from "@/components/delete-form";
import { cx } from "@/components/ui";
import { BRAND } from "@/lib/brand";
import { deviceCode } from "@/lib/device-code";
import { pupils as pupilsWord } from "@/lib/plural";
import { toggleHotspot } from "@/server/actions/network";
import { approveDevice, endSession, releasePupil, removeSession, startForAll } from "@/server/actions/tests";
import type { HotspotState } from "@/server/hotspot";

import { ConfirmSubmit, CopyLink, Countdown, StartButton, TimeLeft } from "./live";

export type Row = {
  id: string;
  name: string;
  short: string;
  status: string;
  joinedAt: Date | null;
  answered: number;
  total: number;
  /** Відбиток телефона, що проситься під це ім'я. */
  pendingDevice: string | null;
  grade12: number | null;
  points: number | null;
  maxPoints: number | null;
  choice: [number, number];
  written: [number, number] | null;
  review: number;
};

export type Join = { url: string | null; qr: string | null; others: string[]; wifi: { ssid: string; password: string; qr: string } | null; hotspot: HotspotState; canHotspot: boolean; back: string; joinMode: "list" | "pin" };

const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
const n2 = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** Точка на радарі: золотий кут, відстань від центру — за станом учня. */
function spot(i: number, r: number) {
  const a = (((i * 137.5 + 20) % 360) - 90) * (Math.PI / 180);
  return { x: 50 + Math.cos(a) * r * 44, y: 50 + Math.sin(a) * r * 44 };
}

function LessonBar({ kind, test, klass, right }: { kind: string; test: string; klass: string; right: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-3 bg-olive-dk px-8 py-3.5 text-sand" style={{ backgroundImage: "repeating-linear-gradient(135deg, rgba(255,255,255,0.025) 0 2px, transparent 2px 6px)" }}>
      <Link href="/" className="font-display text-2xl tracking-[0.04em] text-sand" title="До меню програми">
        {BRAND}
      </Link>
      <div className="min-w-0 flex-[1_1_240px] font-mono text-[13px] tracking-[0.14em] text-pale">
        {kind} · {test.toUpperCase()} · {klass}
      </div>
      {right}
    </header>
  );
}

/** «Заходьте на тест»: Wi-Fi, QR сторінки учня, ім'я і PIN. */
function JoinCard({ join }: { join: Join }) {
  const hs = join.hotspot;
  const wifi = hs.status !== "off" ? { ssid: hs.ssid, password: hs.password, qr: join.wifi?.qr ?? "" } : join.wifi;
  return (
    <section aria-labelledby="join" className="flex max-w-[330px] flex-[1_1_280px] flex-col items-center gap-3.5 rounded-[14px] border-[1.5px] border-khaki bg-paper/95 p-5 text-center shadow-[0_18px_40px_-28px_rgba(47,56,32,0.6)]">
      <h2 id="join" className="display text-2xl text-olive-dk">
        Заходьте на тест
      </h2>
      {join.qr ? (
        <>
          <div className="w-[210px] rounded-[10px] border border-[#DCD1B2] bg-white p-3" role="img" aria-label="QR-код сторінки тесту" dangerouslySetInnerHTML={{ __html: join.qr }} />
          <div className="kicker -mb-2">Посилання для учнів</div>
          <div className="font-mono text-[22px] font-semibold break-all" data-testid="pupil-url">
            {join.url?.replace(/^http:\/\//, "").replace(/\/$/, "")}
          </div>
          {join.url && <CopyLink url={join.url} />}
          {join.others.length > 0 && <div className="text-xs text-muted">Інші адреси: {join.others.join(", ")}</div>}
        </>
      ) : (
        <p className="rounded-lg bg-signal-soft p-3 text-sm text-[#3D2F00]">Ноутбук не в мережі. Під’єднайте його до роутера класу або роздайте Wi-Fi кнопкою нижче — тут з’явиться адреса для учнів.</p>
      )}
      <ol className="flex w-full flex-col gap-2.5 border-t border-dashed border-khaki pt-3 text-left text-sm">
        <li className="flex items-center gap-2.5">
          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-signal font-mono text-xs font-semibold">1</span>
          {wifi ? (
            <span>
              Wi-Fi «<b>{wifi.ssid}</b>»{wifi.password && <> · пароль <b className="font-mono">{wifi.password}</b></>}
            </span>
          ) : (
            "Wi-Fi класу (той самий, що в ноутбука)"
          )}
        </li>
        <li className="flex items-center gap-2.5">
          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-signal font-mono text-xs font-semibold">2</span>Камера на QR-код
        </li>
        <li className="flex items-center gap-2.5">
          <span className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-signal font-mono text-xs font-semibold">3</span>
          {join.joinMode === "pin" ? "Своє ім’я і PIN з картки" : "Ім’я й прізвище — і готово, без кодів"}
        </li>
      </ol>
      {wifi?.qr && hs.status === "off" && (
        <details className="w-full text-left text-sm">
          <summary className="cursor-pointer font-semibold text-olive">QR для входу в Wi-Fi</summary>
          <div className="mx-auto mt-2 w-40" dangerouslySetInnerHTML={{ __html: wifi.qr }} />
        </details>
      )}
      <div className="w-full rounded-[10px] border-[1.5px] border-dashed border-khaki-dk p-3 text-left text-sm">
        <div className="kicker mb-1.5 flex items-center gap-2">
          {icons.wifi} Wi-Fi з ноутбука · до 8 телефонів
        </div>
        {!join.canHotspot ? (
          <p className="text-muted">Роздати Wi-Fi кнопкою можна на Windows. Для всього класу — роутер: його назву й пароль впишіть у «Налаштування».</p>
        ) : hs.status === "off" ? (
          <form action={toggleHotspot} className="flex flex-col gap-2">
            <input type="hidden" name="on" value="1" />
            <input type="hidden" name="back" value={join.back} />
            {hs.error && <p className="font-semibold text-stamp">{hs.error}</p>}
            <button className="min-h-11 rounded-lg bg-olive px-4 font-semibold text-[#F2ECD9] hover:bg-olive-dk">Роздати Wi-Fi з ноутбука</button>
            <p className="text-xs text-muted">Для малої групи. Для всього класу — роутер.</p>
          </form>
        ) : (
          <form action={toggleHotspot} className="flex flex-col gap-2">
            <input type="hidden" name="on" value="0" />
            <input type="hidden" name="back" value={join.back} />
            <p>
              {hs.status === "starting" ? "Вмикаю…" : <>Роздаю «<b>{hs.ssid}</b>»{hs.clients ? ` · підключено ${hs.clients}` : ""}</>}
            </p>
            <button className="min-h-10 rounded-lg border-[1.5px] border-khaki px-3 font-semibold text-olive-dk hover:bg-sand">Вимкнути</button>
          </form>
        )}
      </div>
    </section>
  );
}

function RadarFrame({ label, size, children, center }: { label: string; size: number; children: ReactNode; center?: ReactNode }) {
  return (
    <div role="img" aria-label={label} className="radar-bg relative overflow-hidden rounded-full border-[6px] border-olive shadow-[0_0_0_2px_#B9AA82,0_30px_60px_-30px_rgba(31,38,21,0.9)]" style={{ width: size, height: size, maxWidth: "88vw", maxHeight: "88vw" }}>
      <svg viewBox="0 0 528 528" aria-hidden="true" className="absolute inset-0 h-full w-full">
        <g fill="none" stroke="rgba(237,230,211,0.22)" strokeWidth="1">
          <circle cx="264" cy="264" r="64" />
          <circle cx="264" cy="264" r="150" />
          <circle cx="264" cy="264" r="238" />
          <path d="M264 10v508M10 264h508" />
        </g>
      </svg>
      <div aria-hidden="true" className="radar-sweep absolute inset-0 animate-sweep rounded-full" />
      {children}
      {center}
    </div>
  );
}

function Blip({ x, y, name, color, ping }: { x: number; y: number; name: string; color: string; ping?: boolean }) {
  return (
    <span className="absolute h-0 w-0" style={{ left: `${x}%`, top: `${y}%` }}>
      <span aria-hidden="true" className="absolute -top-1.5 -left-1.5 h-3 w-3 rounded-full" style={{ background: color, boxShadow: `0 0 10px ${color}` }} />
      {ping && <span aria-hidden="true" className="absolute -top-1.5 -left-1.5 h-3 w-3 animate-ping-slow rounded-full border-2 border-signal" />}
      <span className="absolute -top-2 font-mono text-[11px] font-semibold whitespace-nowrap text-sand [text-shadow:0_1px_2px_rgba(0,0,0,0.8)]" style={x > 68 ? { right: 12 } : { left: 12 }}>
        {name}
      </span>
    </span>
  );
}

/** Інший телефон просить зайти під уже зайнятим ім’ям (сів телефон чи хтось натиснув чуже ім’я). */
function DeviceRequests({ rows }: { rows: Row[] }) {
  return (
    <>
      {rows
        .filter((r) => r.pendingDevice)
        .map((r) => (
          <form key={r.id} action={approveDevice} className="flex flex-col gap-2 rounded-xl border-2 border-orange bg-[#FBEBD4] p-3.5">
            <input type="hidden" name="attemptId" value={r.id} />
            <input type="hidden" name="device" value={r.pendingDevice ?? ""} />
            <div className="font-mono text-[11px] tracking-[0.16em] text-brown">ІНШИЙ ТЕЛЕФОН · КОД {deviceCode(r.pendingDevice!)}</div>
            <div className="text-sm">
              Під ім’ям <strong>{r.name}</strong> хочуть зайти з іншого телефона. Дозвольте, якщо це справді цей учень, — старий телефон від’єднається.
            </div>
            <button className="min-h-10 rounded-lg bg-orange font-mono text-[13px] font-semibold tracking-[0.1em] text-ink">ДОЗВОЛИТИ</button>
          </form>
        ))}
    </>
  );
}

/** Хто на зв’язку, з кнопкою «✕»: зайвого (чуже ім’я) прибираєте одним дотиком. */
function OnlineList({ rows }: { rows: Row[] }) {
  const online = rows.filter((r) => r.joinedAt);
  if (!online.length) return null;
  return (
    <div className="flex flex-col gap-1 rounded-xl border-[1.5px] border-khaki bg-paper/95 px-3.5 py-3 text-[13px]">
      <div className="kicker mb-1">На зв’язку · {online.length}</div>
      <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
        {online.map((r) => (
          <form key={r.id} action={releasePupil} className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 hover:bg-sand">
            <input type="hidden" name="attemptId" value={r.id} />
            <span className="truncate">{r.name}</span>
            <button title="Викинути: телефон повернеться до списку імен" aria-label={`Викинути ${r.name}`} className="flex-none rounded px-1.5 font-mono text-xs text-muted hover:bg-stamp-soft hover:text-stamp">
              ✕
            </button>
          </form>
        ))}
      </div>
    </div>
  );
}

/** Збір: учні з’являються на радарі, вчитель запускає тест для всіх. */
export function LobbyView({ session, rows, join, now }: { session: { id: string; test: string; klass: string; timeLimitMin: number | null }; rows: Row[]; join: Join; now: Date }) {
  const joined = rows.filter((r) => r.joinedAt);
  const missing = rows.filter((r) => !r.joinedAt);
  const recent = [...joined].sort((a, b) => b.joinedAt!.getTime() - a.joinedAt!.getTime()).slice(0, 4);
  return (
    <div className="fixed inset-0 z-30 overflow-auto bg-sand topo">
      <div className="flex min-h-full flex-col">
      <AutoRefresh every={2000} />
      <LessonBar
        kind="ЗБІР"
        test={session.test}
        klass={session.klass}
        right={
          <>
            <span className="inline-flex items-center gap-2.5 rounded-lg bg-sand px-3.5 py-1.5 font-mono text-[13px] tracking-[0.1em] text-ink">
              ЧАС НА ТЕСТ <strong className="text-xl">{session.timeLimitMin ? `${session.timeLimitMin} ХВ` : "БЕЗ ЛІМІТУ"}</strong>
            </span>
            <form action={endSession}>
              <input type="hidden" name="sessionId" value={session.id} />
              <ConfirmSubmit question="Скасувати урок? Учні, що вже зайшли, побачать «Тест скасовано»." className="font-mono text-[12px] tracking-[0.12em] text-pale underline">
                СКАСУВАТИ УРОК
              </ConfirmSubmit>
            </form>
          </>
        }
      />
      <div className="flex flex-1 flex-wrap items-start gap-6 px-8 pt-6 pb-8">
        <JoinCard join={join} />
        <section aria-label="Радар: хто на зв’язку" className="mx-auto flex flex-[0_1_540px] flex-col items-center gap-3">
          <RadarFrame
            size={520}
            label={`На зв’язку ${joined.length} з ${rows.length}`}
            center={
              <div className="absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center text-sand">
                <span className="display text-5xl leading-none" data-testid="joined-count">
                  <Counter value={joined.length} />
                </span>
                <span className="font-mono text-[11px] tracking-[0.16em] text-pale">НА ЗВ’ЯЗКУ</span>
              </div>
            }
          >
            {joined.map((r, i) => {
              const p = spot(i, 0.42 + 0.5 * ((i * 0.618) % 1));
              return <Blip key={r.id} x={p.x} y={p.y} name={r.short} color="#EDE6D3" ping={now.getTime() - r.joinedAt!.getTime() < 15_000} />;
            })}
          </RadarFrame>
          <p className="font-mono text-xs tracking-[0.08em] text-muted">Учні бачать «Чекаємо на старт» — питань ще немає</p>
        </section>
        <aside className="flex max-w-[310px] flex-[1_1_260px] flex-col gap-3.5">
          <div className="rounded-xl bg-olive-dk p-4 text-sand">
            <div className="font-mono text-[11px] tracking-[0.16em] text-moss">НА ЗВ’ЯЗКУ</div>
            <div className="display text-[46px] leading-tight">
              <Counter value={joined.length} />
              <span className="font-mono text-lg text-moss"> / {rows.length}</span>
            </div>
            <div aria-hidden="true" className="mt-2.5 grid gap-0.5" style={{ gridTemplateColumns: `repeat(${Math.max(1, rows.length)}, minmax(0, 1fr))` }}>
              {rows.map((r) => (
                <span key={r.id} className={cx("h-2.5 rounded-[1px]", r.joinedAt ? "bg-signal" : "bg-white/15")} />
              ))}
            </div>
          </div>
          <form action={startForAll}>
            <input type="hidden" name="sessionId" value={session.id} />
            <StartButton disabled={joined.length === 0} />
          </form>
          <p className="-mt-1 text-[13px] leading-snug text-[#3E4232]">На проєкторі й на кожному телефоні буде однаковий відлік 3-2-1. Хто зайде пізніше — почне одразу, а закінчить разом з усіма.</p>
          <DeviceRequests rows={rows} />
          {missing.length > 0 && (
            <div className="flex flex-col gap-1.5 rounded-xl border-[1.5px] border-dashed border-khaki-dk p-3.5">
              <div className="kicker">Ще не зайшли · {missing.length}</div>
              <div className="text-sm leading-normal text-[#3E4232]">{missing.map((r) => r.name).join(", ")}</div>
            </div>
          )}
          <OnlineList rows={rows} />
          {recent.length > 0 && (
            <div role="log" aria-label="Хто щойно зайшов" className="flex flex-col gap-1 rounded-xl border-[1.5px] border-khaki bg-paper/95 px-3.5 py-3 text-[13px]">
              {recent.map((r, i) => (
                <div key={r.id} className={cx("flex gap-2.5 rounded-md px-1.5 py-1", i === 0 && now.getTime() - r.joinedAt!.getTime() < 15_000 && "bg-signal-soft")}>
                  <span className="font-mono text-muted2">{hm(r.joinedAt!)}</span>
                  <span>{r.short} на зв’язку</span>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
      </div>
    </div>
  );
}

const STATE_LABEL: Record<string, string> = { ready: "не зайшов", in_progress: "пише", submitted: "перевіряється", graded: "здав" };

/** Тест іде: радар прогресу — хто пише, їде до центру, хто здав. */
export function LessonView({ session, rows, join, now }: { session: { id: string; test: string; klass: string; startsAt: Date; endsAt: Date | null }; rows: Row[]; join: Join; now: Date }) {
  const online = rows.filter((r) => r.joinedAt);
  const writing = rows.filter((r) => r.status === "in_progress");
  const done = rows.filter((r) => r.status === "submitted" || r.status === "graded");
  let k = 0;
  return (
    <div className="fixed inset-0 z-30 overflow-auto bg-sand topo">
      <div className="flex min-h-full flex-col">
      <AutoRefresh every={2500} />
      {now.getTime() < session.startsAt.getTime() + 1200 && <Countdown startsAt={session.startsAt.toISOString()} joined={online.length} />}
      <LessonBar
        kind="УРОК"
        test={session.test}
        klass={session.klass}
        right={
          <>
            {session.endsAt && <TimeLeft endsAt={session.endsAt.toISOString()} />}
            <Badge>Тест іде</Badge>
            <form action={endSession}>
              <input type="hidden" name="sessionId" value={session.id} />
              <ConfirmSubmit question="Завершити тест? Недоздані роботи здадуться як є." className="min-h-11 rounded-lg bg-stamp px-4 font-mono text-[13px] font-semibold tracking-[0.1em] text-sand hover:brightness-110">
                ЗАВЕРШИТИ ТЕСТ
              </ConfirmSubmit>
            </form>
          </>
        }
      />
      <div className="flex flex-wrap items-start gap-6 px-8 pt-6">
        <JoinCard join={join} />
        <section aria-label="Радар учнів" className="mx-auto flex flex-[0_1_540px] flex-col items-center gap-3">
          <RadarFrame size={528} label={`На зв’язку ${online.length} з ${rows.length}: ${done.length} здали, ${writing.length} пишуть`}>
            <svg viewBox="0 0 528 528" aria-hidden="true" className="absolute inset-0 h-full w-full">
              <circle cx="264" cy="264" r="64" fill="rgba(140,200,90,0.12)" />
              <g fontFamily="var(--font-plex-mono), monospace" fontSize="10" letterSpacing="2" fill="rgba(237,230,211,0.6)">
                <text x="270" y="216">ЗДАЛИ</text>
                <text x="270" y="128">ПИШУТЬ</text>
                <text x="270" y="40">ЗАЙШЛИ</text>
              </g>
            </svg>
            {online.map((r, i) => {
              const finished = r.status === "submitted" || r.status === "graded";
              const p = finished ? spot(i, 0.1 + 0.06 * (k++ % 3)) : spot(i, 0.88 - 0.55 * (r.total ? r.answered / r.total : 0));
              return <Blip key={r.id} x={p.x} y={p.y} name={r.short} color={r.pendingDevice ? "#D9822B" : finished ? "#8CC85A" : r.answered ? "#E3B23C" : "#EDE6D3"} ping={!!r.pendingDevice || (!finished && !r.answered)} />;
            })}
          </RadarFrame>
          <div className="flex flex-wrap justify-center gap-4 font-mono text-[11px] tracking-[0.1em] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sand ring-1 ring-khaki-dk" />
              ЩОЙНО ЗАЙШОВ
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-signal" />
              ПИШЕ · ЇДЕ ДО ЦЕНТРУ
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#8CC85A]" />
              ЗДАВ
            </span>
          </div>
        </section>
        <aside className="flex max-w-[300px] flex-[1_1_250px] flex-col gap-3.5">
          <div className="grid grid-cols-3 gap-2">
            {[
              ["НА ЗВ’ЯЗКУ", online.length, true],
              ["ПИШУТЬ", writing.length, false],
              ["ЗДАЛИ", done.length, false],
            ].map(([label, n, dark]) => (
              <div key={String(label)} className={cx("rounded-[10px] p-3", dark ? "bg-olive-dk text-sand" : "border-[1.5px] border-khaki bg-paper")}>
                <div className={cx("font-mono text-[10px] tracking-[0.14em]", dark ? "text-moss" : "text-muted")}>{label}</div>
                <div className="display text-[30px] leading-tight">
                  <Counter value={Number(n)} />
                </div>
              </div>
            ))}
          </div>
          <DeviceRequests rows={rows} />
        </aside>
      </div>
      <section className="mx-8 mt-6 mb-10 overflow-hidden rounded-xl border-[1.5px] border-khaki bg-paper">
        <table className="w-full text-left text-[15px]">
          <thead className="font-mono text-[11px] tracking-[0.14em] text-muted">
            <tr>
              <th className="px-5 py-2.5 font-medium">УЧЕНЬ</th>
              <th className="px-2 py-2.5 font-medium">СТАН</th>
              <th className="px-2 py-2.5 font-medium">ВІДПОВІДІ</th>
              <th className="px-5 py-2.5 text-right font-medium">ОЦІНКА</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-dashed border-line" data-testid="attempt-row">
                <td className="px-5 py-2 font-semibold">
                  <Link href={`/sessions/${session.id}/attempts/${r.id}`} className="hover:underline">
                    {r.name}
                  </Link>
                </td>
                <td className="px-2 py-2">
                  <Badge tone={r.status === "graded" ? "green" : r.status === "submitted" ? "amber" : r.status === "in_progress" ? "blue" : "stone"}>{r.joinedAt || r.status !== "ready" ? STATE_LABEL[r.status] : "не зайшов"}</Badge>
                </td>
                <td className="px-2 py-2 font-mono text-muted">
                  {r.answered} з {r.total}
                </td>
                <td className="px-5 py-2 text-right">
                  {r.grade12 !== null ? (
                    <span className="display inline-flex -rotate-6 items-center rounded-md border-2 border-stamp px-1.5 text-lg text-stamp" data-testid="grade">
                      {r.grade12}
                    </span>
                  ) : (
                    <span className="text-muted2">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      </div>
    </div>
  );
}

function Badge({ tone = "stone", children }: { tone?: "stone" | "green" | "amber" | "blue"; children: ReactNode }) {
  const t = { stone: "bg-line/70 text-olive-dk", green: "bg-olive text-[#F2ECD9]", amber: "bg-signal-soft text-brown", blue: "bg-sand text-olive-dk" }[tone];
  return <span className={cx("inline-flex rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tracking-[0.1em] uppercase", t)}>{children}</span>;
}

/** Результати уроку: середня-печатка, розподіл оцінок, таблиця, Excel і друк. */
export function ResultsView({ session, rows }: { session: { id: string; test: string; klass: string; openedAt: Date; closedAt: Date | null }; rows: Row[] }) {
  const graded = rows.filter((r) => r.grade12 !== null);
  const avg = graded.length ? graded.reduce((s, r) => s + (r.grade12 ?? 0), 0) / graded.length : null;
  const absent = rows.filter((r) => !r.joinedAt && r.status === "ready").length;
  const counts = Array.from({ length: 12 }, (_, i) => graded.filter((r) => r.grade12 === i + 1).length);
  const max = Math.max(1, ...counts);
  const toReview = rows.filter((r) => r.review > 0);
  const day = `${String(session.openedAt.getDate()).padStart(2, "0")}.${String(session.openedAt.getMonth() + 1).padStart(2, "0")}`;
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="kicker text-[12px]">
            УРОК {day} · {hm(session.openedAt)}
            {session.closedAt ? `–${hm(session.closedAt)}` : ""} · {session.klass}
          </div>
          <h1 className="display mt-1 text-[40px] leading-none text-olive-dk">Результати · {session.test}</h1>
        </div>
        <div className="flex flex-wrap gap-2.5 print:hidden">
          <a href={`/sessions/${session.id}/export`} className="inline-flex min-h-11 items-center rounded-lg bg-olive px-4 text-sm font-semibold text-[#F2ECD9] hover:bg-olive-dk">
            Вивантажити в Excel
          </a>
          <PrintButton>Друкувати відомість</PrintButton>
          <DeleteForm action={removeSession} fields={{ sessionId: session.id }} question={`Видалити урок ${day} у ${session.klass} з роботами й оцінками всіх учнів (${rows.length})? Це не можна скасувати.`}>
            ВИДАЛИТИ УРОК
          </DeleteForm>
        </div>
      </header>
      <div className="flex flex-wrap gap-4">
        <div className="flex flex-[1_1_240px] items-center gap-4 rounded-[14px] bg-olive-dk p-5 text-sand">
          <span className="display inline-flex h-16 min-w-20 -rotate-6 animate-stamp items-center justify-center rounded-lg border-[3px] border-[#E06A5C] px-2 text-4xl text-[#F4B2A8]">{avg !== null ? n2(avg) : "—"}</span>
          <div>
            <div className="font-mono text-[11px] tracking-[0.16em] text-moss">СЕРЕДНЯ ОЦІНКА</div>
            <div className="text-sm text-pale">
              {graded.length} з {rows.length} здали{absent ? ` · ${absent} не ${absent === 1 ? "був" : "були"}` : ""}
            </div>
          </div>
        </div>
        <div className="flex flex-[2_1_360px] flex-col gap-2 rounded-[14px] border-[1.5px] border-khaki bg-paper p-5">
          <div className="kicker">Розподіл оцінок</div>
          <div aria-hidden="true" className="flex h-[74px] items-end gap-1.5">
            {counts.map((n, i) => (
              <span key={i} className="flex-1 animate-rise rounded-t-[3px]" style={{ height: `${Math.max(4, Math.round((n / max) * 70))}px`, background: i < 3 ? "#C9BB93" : i < 6 ? "#B7B48C" : i < 9 ? "#6E7A3C" : "#4E5B31", animationDelay: `${i * 0.04}s` }} />
            ))}
          </div>
          <div aria-hidden="true" className="flex gap-1.5 font-mono text-[11px] text-muted">
            {counts.map((_, i) => (
              <span key={i} className="flex-1 text-center">
                {i + 1}
              </span>
            ))}
          </div>
        </div>
        <Link href={toReview.length ? `/sessions/${session.id}/attempts/${toReview[0].id}` : "#"} className={cx("relative flex flex-[1_1_200px] flex-col gap-1 rounded-[14px] border-2 p-5", toReview.length ? "border-stamp bg-stamp-soft/50 hover:bg-stamp-soft" : "border-khaki bg-paper")}>
          <span className="font-mono text-[11px] tracking-[0.16em] text-stamp">ПЕРЕВІРТЕ</span>
          <span className="display text-[34px] leading-none">{toReview.reduce((s, r) => s + r.review, 0)}</span>
          <span className="text-sm">{toReview.length ? "письмові з позначкою ШІ →" : "усе перевірено"}</span>
        </Link>
      </div>
      <section aria-label="Таблиця оцінок" className="overflow-hidden rounded-xl border-[1.5px] border-khaki bg-paper">
        <table className="w-full border-collapse text-left text-[15px]">
          <thead className="font-mono text-[11px] tracking-[0.14em] text-muted">
            <tr>
              <th className="px-5 py-3 font-medium">УЧЕНЬ</th>
              <th className="px-2 py-3 font-medium">З ВАРІАНТАМИ</th>
              <th className="px-2 py-3 font-medium">ПИСЬМОВІ</th>
              <th className="px-2 py-3 font-medium">БАЛИ</th>
              <th className="px-5 py-3 text-right font-medium">ОЦІНКА</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className="border-t border-dashed border-line" data-testid="attempt-row">
                <td className="px-5 py-2.5 font-semibold">
                  <Link href={`/sessions/${session.id}/attempts/${r.id}`} className="hover:underline">
                    {r.name}
                  </Link>
                </td>
                <td className="px-2 py-2.5 font-mono">{r.status === "ready" ? "—" : `${n2(r.choice[0])}/${n2(r.choice[1])}`}</td>
                <td className="px-2 py-2.5">
                  <span className="inline-flex items-center gap-2 font-mono">
                    {r.written && r.status !== "ready" ? `${n2(r.written[0])}/${n2(r.written[1])}` : "—"}
                    {r.review > 0 && <span className="rounded bg-stamp px-1.5 py-0.5 text-[10px] tracking-[0.12em] text-sand">ПЕРЕВІРТЕ</span>}
                  </span>
                </td>
                <td className="px-2 py-2.5 font-mono text-muted">{r.points !== null ? `${n2(r.points)}/${n2(r.maxPoints ?? 0)}` : r.status === "submitted" ? "чекає" : "—"}</td>
                <td className="px-5 py-2 text-right">
                  {r.grade12 !== null ? (
                    <span data-testid="grade" className="display inline-flex h-9 min-w-10 animate-stamp items-center justify-center rounded-md border-[2.5px] border-stamp px-1 text-xl text-stamp" style={{ animationDelay: `${i * 0.05}s` }}>
                      {r.grade12}
                    </span>
                  ) : (
                    <span className="text-muted2">{r.status === "submitted" ? "…" : "—"}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="text-sm text-muted print:hidden">{pupilsWord(rows.length) && `${rows.length} ${pupilsWord(rows.length)} у класі.`} Бали письмових можна змінити — натисніть на учня.</p>
    </div>
  );
}
