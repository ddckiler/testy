"use client";

import { useActionState, useState } from "react";

import { SubmitButton } from "@/components/client";
import { IdCard } from "@/components/id-card";
import { cx, ErrorText, Input } from "@/components/ui";
import { setupTeacher } from "@/server/actions/auth";

const strength = (p: string) => (p.length >= 6 ? 1 : 0) + (p.length >= 10 ? 1 : 0) + (/\d/.test(p) && /\p{L}/u.test(p) ? 1 : 0) + (/[^\p{L}\d]/u.test(p) ? 1 : 0);

/** Перший запуск, «Знайомство»: поки вчитель пише ім'я, поруч заповнюється посвідчення. */
export function SetupForm() {
  const [state, action] = useActionState(setupTeacher, null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const s = strength(password);
  return (
    <div className="flex flex-wrap items-center gap-10">
      <form action={action} className="flex max-w-[460px] flex-[1_1_380px] flex-col gap-4">
        <h1 className="display text-[44px] leading-none text-olive-dk">Знайомство</h1>
        <p className="text-[17px] leading-relaxed text-[#3E4232]">Пароль захищає ваші класи й оцінки, якщо ноутбуком користується ще хтось.</p>
        <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
          Як до вас звертатися
          <Input name="name" required maxLength={80} autoFocus placeholder="Наприклад, Василь Петрович" value={name} onChange={(e) => setName(e.target.value)} className="min-h-12 text-lg font-normal" />
        </label>
        <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
          Пароль
          <Input name="password" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} className="min-h-12 font-normal" />
        </label>
        <div aria-hidden="true" className="-mt-2 grid grid-cols-4 gap-1">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={cx("h-1.5 rounded-sm", i < s ? (s >= 3 ? "bg-olive" : "bg-signal") : "bg-line")} />
          ))}
        </div>
        <label className="flex flex-col gap-1.5 text-[15px] font-semibold">
          Пароль ще раз
          <Input name="confirm" type="password" required minLength={6} value={confirm} onChange={(e) => setConfirm(e.target.value)} className="min-h-12 font-normal" />
        </label>
        <ErrorText>{state?.error}</ErrorText>
        <SubmitButton pending="Готую…">ГОТОВО ▸</SubmitButton>
      </form>
      <div className="flex flex-[0_1_400px] flex-col items-center gap-4">
        <IdCard name={name.trim()} valid={name.trim().length > 1 && password.length >= 6 && password === confirm} />
        <p className="flex max-w-[400px] items-center gap-3 rounded-xl border-[1.5px] border-dashed border-khaki-dk px-4 py-3 text-sm text-[#3E4232]">
          <span aria-hidden="true">🔒</span>
          Наступного разу — лише пароль: програма покаже це посвідчення і попросить пароль.
        </p>
      </div>
    </div>
  );
}
