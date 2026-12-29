import Link from "next/link";

import { Badge, Card, Empty, Title } from "@/components/ui";
import { DIFFICULTY_LABEL, type Difficulty } from "@/lib/questions/levels";
import { questions as qWord } from "@/lib/plural";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";

import { CombineForm } from "./combine-form";
import { ImportBankForm } from "./import-form";

export default async function TestsPage() {
  const teacher = await requireTeacher();
  const tests = await (await getDb()).test.findMany({ where: { teacherId: teacher.id }, include: { _count: { select: { questions: { where: { status: "active" } } } } }, orderBy: { createdAt: "desc" } });
  const ready = tests.filter((t) => t.status === "ready" && t._count.questions > 0);
  return (
    <>
      <Title>Тести</Title>
      {ready.length >= 2 && <CombineForm tests={ready.map((t) => ({ id: t.id, title: t.title, count: t._count.questions }))} />}
      <Card className="mb-6">
        <p className="mb-2 text-sm text-muted">Банк питань з іншого комп’ютера (файл «Банк — …json»):</p>
        <ImportBankForm />
      </Card>
      {tests.length === 0 ? (
        <Empty>
          Тестів ще немає. Відкрийте <Link href="/presentations" className="underline">презентацію</Link> і натисніть «Скласти питання».
        </Empty>
      ) : (
        <div className="space-y-2">
          {tests.map((t) => (
            <Link key={t.id} href={`/tests/${t.id}`} className="block">
              <Card className="flex items-center justify-between gap-3 py-4 hover:border-olive">
                <div>
                  <h2 className="font-semibold">{t.title}</h2>
                  <p className="text-sm text-muted">
                    {DIFFICULTY_LABEL[t.difficulty as Difficulty]} · {t.choicePerPupil} {qWord(t.choicePerPupil)} на учня · банк {t._count.questions}
                  </p>
                </div>
                {t.status === "ready" ? <Badge tone="green">Готовий</Badge> : t.status === "failed" ? <Badge tone="red">Помилка</Badge> : <Badge tone="blue">Складаю…</Badge>}
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
