import { redirect } from "next/navigation";

import { BRAND } from "@/lib/brand";
import { getDb } from "@/server/db";

import { SetupForm } from "./setup-form";

const STEPS = [
  ["Модель ШІ", "Готова на цьому ноутбуці"],
  ["Ім’я і пароль", "Зараз"],
  ["Брифінг", "Тур на 1 хвилину"],
];

/** Перший запуск: крок «Знайомство» з посвідченням інструктора. */
export default async function SetupPage() {
  if ((await (await getDb()).teacher.count()) > 0) redirect("/login");
  return (
    <main className="topo flex min-h-screen flex-wrap gap-12 px-12 py-12">
      <aside className="flex flex-[0_0_260px] flex-col gap-7">
        <div>
          <div className="font-display text-[34px] tracking-[0.04em] text-olive-dk">{BRAND}</div>
          <div className="kicker">Перший запуск</div>
        </div>
        <ol className="relative flex flex-col gap-6">
          <span aria-hidden="true" className="absolute top-5 bottom-5 left-[17px] border-l-[3px] border-dashed border-khaki-dk" />
          {STEPS.map(([t, s], i) => (
            <li key={t} aria-current={i === 1 ? "step" : undefined} className="relative flex items-center gap-3.5">
              <span className={"flex h-9 w-9 flex-none items-center justify-center rounded-full border-[3px] font-mono font-bold " + (i === 0 ? "border-olive-dk bg-olive text-[#F2ECD9]" : i === 1 ? "border-brown bg-signal text-ink" : "border-khaki-dk bg-paper text-muted")}>
                {i === 0 ? "✓" : i + 1}
              </span>
              <span>
                <strong className={"block " + (i === 2 ? "text-muted" : "")}>{t}</strong>
                <span className="text-[13px] text-muted">{s}</span>
              </span>
            </li>
          ))}
        </ol>
      </aside>
      <div className="flex flex-1 items-center">
        <SetupForm />
      </div>
    </main>
  );
}
