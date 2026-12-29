"use client";

import { useActionState, useState } from "react";

import { SubmitButton } from "@/components/client";
import { Input, Select } from "@/components/ui";
import { startSession } from "@/server/actions/tests";

/** «Почати збір»: клас — зі списку чи новий одним полем: учні впишуть себе самі. */
export function StartSessionForm({ testId, classes }: { testId: string; classes: { id: string; name: string }[] }) {
  const [state, action] = useActionState(startSession, null);
  const [classId, setClassId] = useState(classes[0]?.id ?? "new");
  const [showGrade, setShowGrade] = useState("immediately");
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="testId" value={testId} />
      <label htmlFor={classes.length ? "classId" : "newClass"} className="block text-sm font-semibold text-sand">
        Клас
      </label>
      {classes.length > 0 && (
        <div className="-mt-2">
          <Select id="classId" name="classId" value={classId} onChange={(e) => setClassId(e.target.value)}>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="new">＋ Новий клас…</option>
          </Select>
        </div>
      )}
      {classId === "new" && (
        <div className="-mt-2 space-y-1">
          <Input id="newClass" name="newClass" placeholder="Наприклад, 7-Б" maxLength={40} required />
          <p className="text-xs text-pale">Список учнів не потрібен: на уроці кожен впише ім’я й прізвище сам.</p>
        </div>
      )}
      <fieldset className="space-y-2 text-sm text-sand">
        <legend className="mb-1.5 font-semibold">Вхід учнів</legend>
        <label className="flex items-start gap-2">
          <input type="radio" name="joinMode" value="list" defaultChecked className="mt-1" />
          <span>
            за іменем — учень вписує ім’я й прізвище
            <span className="block text-xs text-pale">Нічого не треба пам’ятати; хто вже в класі — знайде себе в списку. Зайвого прибираєте з радара.</span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="radio" name="joinMode" value="pin" className="mt-1" />
          <span>
            з PIN з картки
            <span className="block text-xs text-pale">Для контрольних: потрібен список класу, PIN-и — у «Класах».</span>
          </span>
        </label>
      </fieldset>
      <fieldset className="space-y-2 text-sm text-sand">
        <legend className="mb-1.5 font-semibold">Оцінку учень бачить</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="showGrade" value="immediately" defaultChecked onChange={() => setShowGrade("immediately")} /> одразу після перевірки
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="showGrade" value="after_review" onChange={() => setShowGrade("after_review")} /> лише в журналі, після мого перегляду
        </label>
      </fieldset>
      {showGrade === "immediately" && (
        <fieldset className="space-y-2 text-sm text-sand">
          <legend className="mb-1.5 font-semibold">Правильні відповіді учень бачить</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="showAnswers" value="immediately" defaultChecked /> одразу, разом з оцінкою
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name="showAnswers" value="after_close" className="mt-1" />
            <span>
              коли я завершу тест
              <span className="block text-xs text-pale">Для контрольних: поки інші ще пишуть, ніхто не підгляне.</span>
            </span>
          </label>
        </fieldset>
      )}
      {state?.error && <p className="text-sm font-semibold text-[#F4B2A8]">{state.error}</p>}
      <SubmitButton pending="Готую варіанти…" variant="signal">
        ▶ Почати збір
      </SubmitButton>
    </form>
  );
}
