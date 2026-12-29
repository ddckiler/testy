import { AutoRefresh } from "@/components/client";
import { Counter, Decrypt } from "@/components/fx";
import { cx } from "@/components/ui";

/**
 * «ШІ прокладає маршрут»: поки складається банк, слайди — точки маршруту,
 * готові питання — жовті клітинки, поруч фактичний час роботи. Заголовок розшифровується,
 * числа доїжджають, як на табло.
 */
export function GenerationLoader({ title, groups, done, total, elapsedMinutes }: { title: string; groups: [number, number][]; done: number; total: number; elapsedMinutes: number | null }) {
  const n = Math.max(1, groups.length);
  const current = total ? Math.min(n - 1, Math.floor((done / total) * n)) : 0;
  // Точки на хвилястій лінії зліва направо.
  const pts = groups.map((_, i) => {
    const x = 70 + (620 * i) / Math.max(1, n - 1);
    const y = 230 - Math.sin((i / Math.max(1, n - 1)) * Math.PI * 1.6) * 110;
    return { x: n === 1 ? 380 : x, y };
  });
  const path = pts.map((p, i) => (i === 0 ? `M${p.x} ${p.y}` : `S${(pts[i - 1].x + p.x) / 2} ${p.y - 40} ${p.x} ${p.y}`)).join(" ");
  const label = (g: [number, number]) => (g[0] === g[1] ? `${g[0]}` : `${g[0]}–${g[1]}`);
  return (
    <section aria-live="polite" className="topo relative flex flex-col gap-5 overflow-hidden rounded-[14px] border-[1.5px] border-khaki bg-paper/95 p-6">
      <AutoRefresh every={2000} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="kicker">Підготовка тесту · {title}</div>
          <h2 className="display text-[30px] leading-none text-olive-dk">
            <Decrypt text="ШІ прокладає маршрут" />
          </h2>
        </div>
        <div className="text-right font-mono text-[11px] uppercase tracking-[0.16em] text-muted">
          {elapsedMinutes === null ? "Статус" : "У роботі"}
          <br />
          <span className="text-[22px] font-semibold text-ink">
            {elapsedMinutes === null ? "Очікує запуску" : elapsedMinutes === 0 ? "Менше хвилини" : `${elapsedMinutes} хв`}
          </span>
        </div>
      </header>
      <svg viewBox="0 0 760 360" className="w-full" role="img" aria-label={`Пройдено ${current} точок з ${n}, зараз — слайди ${label(groups[current] ?? [1, 1])}`}>
        <path d="M60 330c80-40 120-10 190-40s110-90 190-70 150 70 230 30" fill="none" stroke="#C9BB93" strokeWidth="1.2" aria-hidden="true" />
        <path d="M40 290c90-30 140 0 200-40s120-110 210-90 170 60 270 10" fill="none" stroke="#C9BB93" strokeWidth="1.2" aria-hidden="true" />
        <path d="M80 360c60-70 160-40 220-80s140-70 230-40 130 20 200-20" fill="none" stroke="#D6CAA6" strokeWidth="1.2" aria-hidden="true" />
        <path d={path} fill="none" stroke="#9C9273" strokeWidth="3" strokeDasharray="8 10" strokeLinecap="round" />
        <path d={pts.slice(0, current + 1).map((p, i, a) => (i === 0 ? `M${p.x} ${p.y}` : `S${(a[i - 1].x + p.x) / 2} ${p.y - 40} ${p.x} ${p.y}`)).join(" ")} fill="none" stroke="#4E5B31" strokeWidth="5" strokeLinecap="round" />
        {pts.map((p, i) => (
          <g key={i}>
            {i < current ? (
              <>
                <circle cx={p.x} cy={p.y} r="15" fill="#4E5B31" />
                <path d={`m${p.x - 7} ${p.y} 5 5 9-10`} fill="none" stroke="#EDE6D3" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              </>
            ) : i === current ? (
              <>
                <circle cx={p.x} cy={p.y} r="15" fill="#D9822B" className="animate-ping" style={{ transformOrigin: `${p.x}px ${p.y}px`, transformBox: "fill-box" }} />
                <circle cx={p.x} cy={p.y} r="15" fill="#D9822B" stroke="#22261B" strokeWidth="2" />
                <circle cx={p.x} cy={p.y} r="5" fill="#22261B" />
              </>
            ) : (
              <circle cx={p.x} cy={p.y} r="14" fill="#F7F3E8" stroke="#9C9273" strokeWidth="2.5" />
            )}
            {i === n - 1 && i !== current && <path d={`M${p.x - 6} ${p.y + 6}v-14l12 4-12 4`} fill="#A6261C" stroke="#A6261C" strokeWidth="1.5" strokeLinejoin="round" />}
            <text x={p.x} y={p.y + (i % 2 ? -26 : 40)} textAnchor="middle" fontFamily="var(--font-plex-mono), monospace" fontSize={i === current ? 13 : 12} fontWeight={i === current ? 600 : 400} fill={i === current ? "#22261B" : i < current ? "#5E604F" : "#8C7F5E"}>
              {i === 0 ? "СЛАЙДИ " : ""}
              {label(groups[i])}
              {i === current ? " · ЗАРАЗ" : i === n - 1 ? " · ФІНІШ" : ""}
            </text>
          </g>
        ))}
      </svg>
      <div className="flex flex-wrap items-center gap-4 rounded-xl bg-olive-dk px-5 py-4 text-sand">
        <div className="flex-1">
          <div className="font-mono text-[11px] tracking-[0.16em] text-moss">ГОТОВІ ПИТАННЯ</div>
          <div className="display text-[32px] leading-tight">
            <Counter value={done} from={0} />
            <span className="font-mono text-base text-moss"> / {total || "…"}</span>
          </div>
        </div>
        <div aria-hidden="true" className="grid flex-[2_1_320px] gap-1" style={{ gridTemplateColumns: `repeat(${Math.min(Math.max(total, 1), 40)}, minmax(0, 1fr))` }}>
          {Array.from({ length: Math.min(Math.max(total, 1), 40) }, (_, i) => (
            <span key={i} className={cx("h-4 rounded-[2px] transition-colors", i < Math.round((done / Math.max(total, 1)) * Math.min(Math.max(total, 1), 40)) ? "bg-signal" : "bg-sand/20")} />
          ))}
        </div>
      </div>
      <p className="text-sm text-muted">ШІ працює на цьому ноутбуці, без інтернету. Кожне питання він перевіряє за слайдами; невдалі складає наново. Сторінку можна закрити — питання складуться самі.</p>
    </section>
  );
}
