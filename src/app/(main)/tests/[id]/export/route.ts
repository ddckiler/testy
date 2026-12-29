import { bankData } from "@/server/bank-data";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";

/** Банк питань у файл: питання й налаштування тесту, без учнів. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const teacher = await requireTeacher();
  const t = await (await getDb()).test.findFirst({ where: { id, teacherId: teacher.id }, include: { presentation: true, questions: { where: { status: "active" }, orderBy: [{ level: "asc" }, { createdAt: "asc" }] } } });
  if (!t) return new Response("Не знайдено", { status: 404 });
  if (!t.questions.length) return new Response("У банку немає активних питань.", { status: 409 });
  const bank = bankData(t, t.presentation.title);
  const name = `Банк — ${t.title}.json`.replace(/[\\/:*?"<>|]/g, "-");
  return new Response(JSON.stringify(bank, null, 1), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="bank.json"; filename*=UTF-8''${encodeURIComponent(name)}` },
  });
}
