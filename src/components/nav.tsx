"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { cx } from "./ui";

export function NavLink({ href, icon, children }: { href: string; icon: ReactNode; children: ReactNode }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      data-tour={href}
      className={cx("flex items-center gap-3 rounded-lg px-3 py-[11px] no-underline transition-colors", active ? "bg-sand font-semibold text-olive-dk" : "text-[#E3DCC4] hover:bg-white/5")}
    >
      {icon}
      {children}
    </Link>
  );
}

/** Кроки туру: що підсвітити (перший знайдений на сторінці елемент) і що сказати. */
const STEPS = [
  { at: ['[data-tour="/classes"]'], title: "Класи", text: "Список учнів можна не готувати: на уроці кожен впише ім’я й прізвище сам. Кодів пам’ятати не треба." },
  { at: ['[data-tour="/presentations"]'], title: "Презентації", text: "Киньте файл PowerPoint, PDF чи Word — програма сама прочитає слайди, а ШІ складе з них питання." },
  { at: ['[data-tour="/tests"]'], title: "Перегляньте питання", text: "Перед уроком перегляньте банк питань: ШІ інколи помиляється. Невдале питання виправте чи приберіть одним кліком." },
  { at: ['[data-tour="next-lesson"]', '[data-tour="/tests"]'], title: "Урок: збір", text: "Учні під’єднуються до Wi-Fi класу, сканують QR-код і вписують ім’я та прізвище — і вже на радарі. Коли всі на місці — «Почати тест для всіх»." },
  { at: ['[data-tour="waiting"]', '[data-tour="/tests"]'], title: "Письмові", text: "Письмові відповіді ШІ оцінює сам і показує, за що дав бал. Сумнівні позначені «перевірте» — підтверджуєте одним кліком." },
  { at: ['[data-tour="briefing"]'], title: "Брифінг завжди тут", text: "Цей тур і коротка інструкція — у кнопці «Брифінг». Там же — що робити, якщо щось пішло не так." },
];
const TOUR_KEY = "testy:tour-done";

/**
 * Туторіал у програмі: тур «Брифінг» підсвічує розділи по черзі, а панель
 * «Брифінг» — як провести урок і що робити, якщо щось не так. Тур сам
 * запускається один раз, далі — з панелі.
 */
export function Briefing() {
  const [panel, setPanel] = useState(false);
  const [step, setStep] = useState<number | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);

  useEffect(() => {
    let seen = "1";
    try {
      seen = localStorage.getItem(TOUR_KEY) ?? "";
    } catch {
      /* без сховища тур не показуємо */
    }
    if (!seen) {
      const t = setTimeout(() => setStep(0), 600);
      return () => clearTimeout(t);
    }
  }, []);

  useEffect(() => {
    if (step === null) return;
    const s = STEPS[step];
    const find = () => s.at.map((q) => document.querySelector<HTMLElement>(q)).find(Boolean);
    const place = () => setBox(find()?.getBoundingClientRect() ?? null);
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [step]);

  function finish() {
    setStep(null);
    try {
      localStorage.setItem(TOUR_KEY, "1");
    } catch {
      /* нічого */
    }
  }

  const s = step === null ? null : STEPS[step];
  return (
    <>
      <button
        type="button"
        data-tour="briefing"
        onClick={() => setPanel(true)}
        className="flex w-full items-center gap-3 rounded-lg border border-dashed border-[#E3DCC4]/40 px-3 py-[11px] text-left text-[#E3DCC4] hover:bg-white/5"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 4h12l4 4v12H4z" />
          <path d="M8 10h8M8 14h8M8 18h5" />
        </svg>
        БРИФІНГ
      </button>

      {panel && (
        <div className="fixed inset-0 z-40 font-sans text-[15px] tracking-normal" role="presentation" onClick={() => setPanel(false)}>
          <div className="absolute inset-0 bg-olive-dk/40" />
          <aside
            aria-labelledby="brief"
            onClick={(e) => e.stopPropagation()}
            className="absolute top-0 right-0 bottom-0 flex w-[min(460px,100%)] animate-slide-in flex-col gap-6 overflow-y-auto bg-paper p-7 text-ink shadow-[-30px_0_60px_-30px_rgba(31,38,21,0.7)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="kicker">Довідка</div>
                <h1 id="brief" className="display text-4xl text-olive-dk">
                  Брифінг
                </h1>
              </div>
              <button type="button" aria-label="Закрити брифінг" onClick={() => setPanel(false)} className="h-10 w-10 rounded-lg border-[1.5px] border-khaki text-lg hover:bg-sand">
                ✕
              </button>
            </div>
            <section className="flex flex-col gap-3">
              <h2 className="kicker text-[13px]">Як провести урок</h2>
              <ol className="relative flex flex-col gap-3">
                {[
                  ["Клас.", "Можна не готувати: досить назви, учні впишуть себе самі. Для контрольних («з PIN») — вставте список у «Класах»."],
                  ["Презентація.", "Киньте PowerPoint, PDF чи Word, вимкніть зайві слайди."],
                  ["Тест.", "Виберіть складність і кількість питань — ШІ складе банк. Перегляньте його: невдале питання виправте чи приберіть одним кліком."],
                  ["Збір.", "Учні під’єднуються до Wi-Fi класу, сканують QR-код і вписують ім’я та прізвище. Коли всі на радарі — «Почати тест для всіх»."],
                  ["Оцінки.", "Ставляться самі. Письмові з позначкою «перевірте» підтвердіть, і — в Excel."],
                ].map(([b, t], i) => (
                  <li key={b} className="relative flex animate-rise gap-3.5" style={{ animationDelay: `${0.1 * (i + 1)}s` }}>
                    <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-olive font-mono text-sm font-bold text-[#F2ECD9]">{i + 1}</span>
                    <span>
                      <strong>{b}</strong> {t}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
            <section className="flex flex-col gap-2.5">
              <h2 className="kicker text-[13px]">Якщо щось не так</h2>
              {[
                ["Учень не може відкрити адресу", "Телефон має бути в тому самому Wi-Fi, що й ноутбук. Якщо пише «Без інтернету» — «Залишатися на зв’язку»."],
                ["Сів телефон чи зник Wi-Fi", "Хай відкриє адресу знову — телефон пам’ятає учня, відповіді збереглися. З іншого телефона: учень тисне своє ім’я, а ви — «Дозволити» біля нього."],
                ["Учень увійшов під чужим іменем", "На екрані збору біля імені натисніть «✕» — його телефон повернеться до входу."],
                ["Забув PIN (урок «з PIN»)", "«Класи» — PIN видно біля кожного учня."],
                ["Зникло світло", "Після ввімкнення відкрийте програму — тест продовжиться, а час, поки ноутбук не працював, не рахується."],
              ].map(([q, a], i) => (
                <details key={q} open={i === 0} className="rounded-[10px] border border-[#DCD1B2] bg-cream px-3.5 py-3">
                  <summary className="cursor-pointer font-semibold">{q}</summary>
                  <p className="mt-2 text-sm text-[#3E4232]">{a}</p>
                </details>
              ))}
            </section>
            <div className="mt-auto flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setPanel(false);
                  setStep(0);
                }}
                className="min-h-11 rounded-lg bg-olive px-4 font-mono text-sm font-semibold tracking-[0.08em] text-[#F2ECD9] hover:bg-olive-dk"
              >
                ▶ ПОКАЗАТИ ТУР ЩЕ РАЗ
              </button>
            </div>
          </aside>
        </div>
      )}

      {s && step !== null && (
        <div className="fixed inset-0 z-50 font-sans tracking-normal" role="presentation">
          {box ? (
            <div
              className="pointer-events-none absolute rounded-xl transition-all duration-300"
              style={{ left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12, boxShadow: "0 0 0 9999px rgba(31,38,21,0.62), 0 0 0 3px #E3B23C" }}
            />
          ) : (
            <div className="absolute inset-0 bg-[rgba(31,38,21,0.62)]" />
          )}
          <section
            key={step}
            role="dialog"
            aria-labelledby="tour-title"
            className="absolute flex max-h-[calc(100vh-32px)] w-[340px] max-w-[calc(100vw-32px)] animate-rise flex-col gap-3 overflow-y-auto rounded-[14px] border-2 border-olive-dk bg-paper p-5 text-ink shadow-[0_24px_50px_-20px_rgba(0,0,0,0.7)]"
            style={{ left: Math.max(16, Math.min((box?.right ?? 300) + 24, (typeof window === "undefined" ? 1200 : window.innerWidth) - 360)), top: Math.max(16, Math.min((box?.top ?? 120) - 10, (typeof window === "undefined" ? 800 : window.innerHeight) - 360)) }}
          >
            <div className="font-mono text-[11px] tracking-[0.18em] text-brown">
              БРИФІНГ · КРОК {step + 1} З {STEPS.length}
            </div>
            <h2 id="tour-title" className="display text-[26px] leading-none text-olive-dk">
              {s.title}
            </h2>
            <p className="text-[15px] leading-relaxed text-[#3E4232]">{s.text}</p>
            <div className="relative flex justify-between px-2" aria-hidden="true">
              <span className="absolute top-1/2 right-2 left-2 border-t-2 border-dashed border-khaki-dk" />
              {STEPS.map((_, k) => (
                <span key={k} className={cx("relative h-3.5 w-3.5 rounded-full border-2", k < step ? "border-olive-dk bg-olive" : k === step ? "border-olive-dk bg-signal" : "border-khaki-dk bg-paper")} />
              ))}
            </div>
            <div className="flex items-center justify-between gap-2.5">
              <button type="button" onClick={finish} className="px-1 py-2 text-sm text-muted underline">
                Пропустити
              </button>
              <button type="button" onClick={() => (step < STEPS.length - 1 ? setStep(step + 1) : finish())} className="min-h-11 rounded-lg bg-olive px-4 font-bold tracking-wide text-[#F2ECD9] hover:bg-olive-dk">
                {step < STEPS.length - 1 ? "ДАЛІ ▸" : "ДО РОБОТИ ✓"}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
