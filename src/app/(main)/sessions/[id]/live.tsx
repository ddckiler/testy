"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

/**
 * Відлік 3-2-1 на проєкторі: той самий, що на телефонах учнів, бо обидва
 * рахують від `startsAt` сервера (проєктор і сервер — один ноутбук).
 */
export function Countdown({ startsAt, joined }: { startsAt: string; joined: number }) {
  const router = useRouter();
  const at = new Date(startsAt).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n > at + 1500) {
        clearInterval(t);
        router.refresh();
      }
    }, 100);
    return () => clearInterval(t);
  }, [at, router]);
  if (now === null || now > at + 1200) return null;
  const left = at - now;
  const n = left > 3000 ? 3 : left > 2000 ? 2 : left > 1000 ? 1 : 0;
  return (
    <div role="alert" className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-2.5 bg-[rgba(31,38,21,0.9)] text-sand">
      <span className="font-mono text-[15px] tracking-[0.24em] text-pale">
        УСІ {joined} ПОЧИНАЮТЬ ОДНОЧАСНО
      </span>
      <span key={n} className={"display animate-num leading-none " + (n === 0 ? "text-[120px] text-signal" : "text-[220px] text-sand")}>
        {n === 0 ? "ПОЧАЛИ!" : n}
      </span>
    </div>
  );
}

/** Скільки лишилось до кінця тесту. */
export function TimeLeft({ endsAt }: { endsAt: string }) {
  const end = new Date(endsAt).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, end - (now ?? end));
  const s = Math.ceil(left / 1000);
  const mm = Math.floor(s / 60), ss = String(s % 60).padStart(2, "0");
  return (
    <div role="timer" aria-label={`Залишилось ${mm} хв ${ss} с`} className="inline-flex items-center gap-2.5 rounded-lg bg-sand px-3.5 py-1.5 text-ink">
      <span className="font-mono text-[11px] tracking-[0.16em] text-muted">ЗАЛИШИЛОСЬ</span>
      <span className="font-mono text-2xl font-semibold tabular-nums">
        {now === null ? "…" : `${mm}:${ss}`}
      </span>
    </div>
  );
}

/** Кнопка з підтвердженням: завершити тест для всіх. */
export function ConfirmSubmit({ children, question, className }: { children: ReactNode; question: string; className?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={className}
      onClick={(e) => {
        if (!window.confirm(question)) e.preventDefault();
      }}
    >
      {pending ? "Зачекайте…" : children}
    </button>
  );
}

/** Велика кнопка «Почати тест для всіх». */
export function StartButton({ disabled }: { disabled?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className="min-h-[76px] w-full animate-ready rounded-xl bg-olive text-[19px] font-bold tracking-[0.06em] text-[#F2ECD9] hover:bg-olive-dk disabled:animate-none disabled:opacity-50"
    >
      {pending ? "ЗАПУСКАЮ…" : "▶ ПОЧАТИ ТЕСТ ДЛЯ ВСІХ"}
    </button>
  );
}

/** Посилання для учнів: скопіювати й надіслати в чат класу — відкриється в тій самій мережі. */
export function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          /* буфер обміну недоступний — посилання видно вище */
        }
      }}
      className="min-h-10 rounded-lg border-[1.5px] border-khaki px-3.5 font-mono text-[12px] font-semibold tracking-[0.1em] text-olive-dk hover:bg-sand"
    >
      {done ? "СКОПІЙОВАНО ✓" : "КОПІЮВАТИ ПОСИЛАННЯ"}
    </button>
  );
}
