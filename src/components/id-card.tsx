import { BRAND } from "@/lib/brand";

const today = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
};

/** «Посвідчення інструктора» з макета першого запуску: ім'я вчителя й печатка «Дійсне». */
export function IdCard({ name, valid }: { name: string; valid: boolean }) {
  return (
    <div role="img" aria-label={`Посвідчення інструктора: ${name || "без імені"}`} className="relative flex w-full max-w-[400px] -rotate-[1.5deg] gap-4 overflow-hidden rounded-[14px] border-2 border-olive-dk bg-paper p-5 shadow-[0_24px_50px_-26px_rgba(31,38,21,0.8)]">
      <span aria-hidden="true" className="flex h-[110px] w-[92px] flex-none items-end justify-center overflow-hidden rounded-lg border-2 border-khaki bg-sand">
        <svg width="80" height="96" viewBox="0 0 80 96">
          <circle cx="40" cy="34" r="18" fill="#9C9273" />
          <path d="M6 96c4-24 18-34 34-34s30 10 34 34z" fill="#9C9273" />
        </svg>
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="font-mono text-[10px] tracking-[0.18em] text-muted">{BRAND.toUpperCase()} · ПОСВІДЧЕННЯ ІНСТРУКТОРА</div>
        <div className={"display min-h-8 leading-tight text-olive-dk " + (name.length > 14 ? "text-[19px]" : "text-[26px]")}>{name || "—"}</div>
        <div className="font-mono text-[11px] leading-relaxed tracking-[0.1em] text-muted">
          ДОСТУП: ЛИШЕ ЦЕЙ НОУТБУК
          <br />
          ВИДАНО: {today()}
        </div>
      </div>
      <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-2 bg-[repeating-linear-gradient(90deg,#4E5B31_0_14px,#E3B23C_14px_28px)]" />
      {valid && (
        <span aria-hidden="true" className="display absolute right-4 bottom-5 -rotate-12 animate-stamp rounded-md border-[3px] border-stamp px-2 text-xl text-stamp">
          ДІЙСНЕ
        </span>
      )}
    </div>
  );
}
