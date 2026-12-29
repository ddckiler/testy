"use client";

import { useActionState, useEffect } from "react";

import { SubmitButton } from "@/components/client";
import { ErrorText, Textarea } from "@/components/ui";
import { addPupils, resetPin, type PinsState } from "@/server/actions/classes";

const HIDE_KEY = "testy:pins-hidden";

/** PIN у таблиці; «Сховати PIN-и» — для проєктора. */
export function PinCell({ pin }: { pin: string | null }) {
  if (!pin) return <span className="text-sm text-muted2">— видайте новий</span>;
  return (
    <span data-testid="pin" className="pin-value inline-block font-mono text-[17px] font-bold tracking-[0.2em]">
      {pin}
    </span>
  );
}

export function PinsToggle() {
  // Стан — клас на <html>: так і після оновлення сторінки PIN-и лишаються сховані, без зайвих рендерів.
  useEffect(() => {
    try {
      if (localStorage.getItem(HIDE_KEY) === "1") document.documentElement.classList.add("pins-hidden");
    } catch {
      /* без сховища — видно */
    }
  }, []);
  return (
    <>
      <style>{`.pins-hidden .pin-value{filter:blur(7px);user-select:none}.pins-hidden .pins-hide-label,html:not(.pins-hidden) .pins-show-label{display:none}`}</style>
      <button
        type="button"
        onClick={() => {
          const on = document.documentElement.classList.toggle("pins-hidden");
          try {
            localStorage.setItem(HIDE_KEY, on ? "1" : "0");
          } catch {
            /* нічого */
          }
        }}
        className="font-semibold text-olive underline"
      >
        <span className="pins-hide-label">Сховати PIN-и</span>
        <span className="pins-show-label">Показати PIN-и</span>
      </button>
    </>
  );
}

export function PrintCardsButton() {
  return (
    <button type="button" onClick={() => window.print()} className="ml-auto min-h-10 animate-ready rounded-lg bg-ink px-3.5 font-mono text-[13px] font-semibold tracking-[0.1em] text-signal-soft">
      ДРУКУВАТИ КАРТКИ
    </button>
  );
}

export function AddPupilsForm({ classId }: { classId: string }) {
  const [state, action] = useActionState(addPupils, null);
  return (
    <form action={action} className="flex flex-col gap-2.5">
      <input type="hidden" name="classId" value={classId} />
      <label htmlFor="names" className="text-sm">
        Вставте список — кожен учень з нового рядка
      </label>
      <Textarea id="names" name="names" rows={6} aria-label="Додати учнів" placeholder={"Іваненко Олег\nПетренко Марія"} className="leading-normal" />
      <p className="text-[13px] text-muted">Однакові імена програма розрізнить сама: «Іваненко Олег (2)».</p>
      <ErrorText>{state?.error}</ErrorText>
      <SubmitButton pending="Додаю…">ДОДАТИ В КЛАС</SubmitButton>
      {state?.pins?.length ? (
        <p role="status" className="rounded-lg bg-signal-soft px-3 py-2 text-sm">
          Додано {state.pins.length}. PIN-и — у таблиці ліворуч, їх видно завжди.
        </p>
      ) : null}
    </form>
  );
}

export function ResetPinButton({ pupilId }: { pupilId: string }) {
  const [state, action] = useActionState<PinsState, FormData>(resetPin, null);
  return (
    <form action={action}>
      <input type="hidden" name="pupilId" value={pupilId} />
      <button className="rounded-md px-2 py-1 font-mono text-xs tracking-[0.08em] text-olive hover:bg-sand" title="Видати новий PIN — старий перестане діяти">
        {state?.pins?.length ? "✓ НОВИЙ" : "НОВИЙ PIN"}
      </button>
    </form>
  );
}
