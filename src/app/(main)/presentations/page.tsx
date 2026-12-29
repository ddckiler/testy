import Link from "next/link";

import { Badge, Card, Empty, Title } from "@/components/ui";
import { isDocumentFormat } from "@/lib/parse/types";
import { parts as partsWord, slides as slidesWord } from "@/lib/plural";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";

import { PasteForm, UploadForm } from "./upload-form";

const STATUS = { queued: ["Чекає", "stone"], parsing: ["Читаю…", "blue"], ready: ["Готово", "green"], failed: ["Помилка", "red"] } as const;

export default async function PresentationsPage() {
  const teacher = await requireTeacher();
  const all = await (await getDb()).presentation.findMany({ where: { teacherId: teacher.id }, include: { _count: { select: { slides: true } } }, orderBy: { createdAt: "desc" } });
  // Архів: прибрані з головного списку — внизу, згорнуто.
  const list = all.filter((p) => !p.archivedAt);
  const archived = all.filter((p) => p.archivedAt);
  return (
    <>
      <Title>Презентації</Title>
      <Card className="mb-6">
        <UploadForm />
        <PasteForm />
      </Card>
      {list.length === 0 ? (
        <Empty>Завантажте презентацію з уроку — з неї програма складе питання.</Empty>
      ) : (
        <div className="space-y-2">
          {list.map((p) => {
            const [label, tone] = STATUS[p.status as keyof typeof STATUS] ?? STATUS.queued;
            return (
              <Link key={p.id} href={`/presentations/${p.id}`} className="block">
                <Card className="flex items-center justify-between gap-3 py-4 hover:border-olive">
                  <div>
                    <h2 className="font-semibold">{p.title}</h2>
                    <p className="text-sm text-muted">
                      {p.fileName} · {p._count.slides} {(isDocumentFormat(p.format) ? partsWord : slidesWord)(p._count.slides)}
                    </p>
                  </div>
                  <Badge tone={tone}>{label}</Badge>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      {archived.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer font-mono text-[13px] font-semibold tracking-[0.12em] text-muted">АРХІВ · {archived.length}</summary>
          <div className="mt-2 space-y-2">
            {archived.map((p) => (
              <Link key={p.id} href={`/presentations/${p.id}`} className="block opacity-75 hover:opacity-100">
                <Card className="flex items-center justify-between gap-3 border-dashed py-3">
                  <div>
                    <h2 className="font-semibold">{p.title}</h2>
                    <p className="text-sm text-muted">
                      {p.fileName} · {p._count.slides} {(isDocumentFormat(p.format) ? partsWord : slidesWord)(p._count.slides)}
                    </p>
                  </div>
                  <Badge>В архіві</Badge>
                </Card>
              </Link>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
