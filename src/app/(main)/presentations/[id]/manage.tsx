"use client";

import { DeleteForm } from "@/components/delete-form";
import { lessons as lessonsWord } from "@/lib/plural";
import { archivePresentation, removePresentation } from "@/server/actions/presentations";

const BTN = "min-h-11 rounded-lg border-[1.5px] px-3.5 font-mono text-[12px] font-semibold tracking-[0.1em]";

/** Прибрати презентацію: в архів — тести й оцінки лишаються; видалити — разом з ними. */
export function ManagePresentation({ id, title, archived, tests, lessons }: { id: string; title: string; archived: boolean; tests: number; lessons: number }) {
  const gone = [tests ? `тести з неї (${tests})` : "", lessons ? `${lessons} ${lessonsWord(lessons)} з оцінками` : ""].filter(Boolean).join(" і ");
  return (
    <div className="flex flex-wrap items-start justify-end gap-2">
      <form action={archivePresentation}>
        <input type="hidden" name="presentationId" value={id} />
        <input type="hidden" name="archive" value={archived ? "0" : "1"} />
        <button className={`${BTN} border-khaki text-olive-dk hover:bg-sand`}>{archived ? "ПОВЕРНУТИ З АРХІВУ" : "В АРХІВ"}</button>
      </form>
      <DeleteForm
        action={removePresentation}
        fields={{ presentationId: id }}
        question={`Видалити «${title}»?${gone ? ` Разом з нею зникнуть ${gone}.` : ""}${lessons ? " Якщо оцінки ще потрібні — краще в архів." : ""} Це не можна скасувати.`}
      />
    </div>
  );
}
