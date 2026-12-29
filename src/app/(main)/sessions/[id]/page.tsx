import { notFound } from "next/navigation";
import QRCode from "qrcode";

import type { VariantItem } from "@/lib/variants/build";
import { deviceTag } from "@/lib/device-code";
import { pupilLabels } from "@/lib/pupil-labels";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { getSigningKey } from "@/server/keys";
import { hotspotState, hotspotSupported } from "@/server/hotspot";
import { pupilUrls, wifiQr } from "@/server/network";

import { LessonView, LobbyView, ResultsView, type Join, type Row } from "./views";

/** «Анна Б.» — на радарі й у журналі збору; однакові — з номером. */
function shortName(label: string): string {
  const m = label.match(/^(\S+)\s+(\S+)(.*)$/);
  return m ? `${m[2]} ${m[1][0]}.${m[3]}` : label;
}

/** Урок: збір → відлік і тест → результати. */
export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const teacher = await requireTeacher();
  const db = await getDb();
  const session = await db.session.findFirst({
    where: { id, test: { teacherId: teacher.id } },
    include: {
      test: { include: { questions: { select: { id: true, type: true, maxPoints: true } } } },
      class: true,
      attempts: {
        include: { pupil: true, answers: { select: { questionId: true, flags: true, teacherPoints: true, points: true, gradedBy: true, position: true, text: true } } },
        orderBy: { pupil: { position: "asc" } },
      },
    },
  });
  if (!session) notFound();
  const now = new Date();
  const qtype = new Map(session.test.questions.map((q) => [q.id, q]));
  const labels = new Map(pupilLabels(session.attempts.map((a) => a.pupil)).map((p) => [p.id, p.label]));

  const key = await getSigningKey(db);
  const rows: Row[] = session.attempts.map((a) => {
    const variant = JSON.parse(a.variant) as VariantItem[];
    const answers = new Map(a.answers.map((x) => [x.questionId, x]));
    const choice: [number, number] = [0, 0];
    let written: [number, number] | null = null;
    for (const item of variant) {
      const q = qtype.get(item.questionId);
      if (!q) continue;
      const x = answers.get(q.id);
      const got = x ? (x.teacherPoints ?? x.points ?? 0) : 0;
      if (q.type === "choice") {
        choice[0] += got;
        choice[1] += q.maxPoints;
      } else {
        written ??= [0, 0];
        written[0] += got;
        written[1] += q.maxPoints;
      }
    }
    const label = labels.get(a.pupil.id) ?? a.pupil.fullName;
    return {
      id: a.id,
      name: label,
      short: shortName(label),
      status: a.status,
      joinedAt: a.joinedAt,
      answered: a.answers.filter((x) => x.position !== null || (x.text ?? "").trim()).length,
      total: variant.length,
      pendingDevice: a.pendingDeviceId ? deviceTag(key, a.id, a.pendingDeviceId) : null,
      grade12: a.grade12,
      points: a.points,
      maxPoints: a.maxPoints,
      choice,
      written,
      review: a.answers.filter((x) => x.teacherPoints === null && (x.gradedBy === "held" || x.flags !== "[]")).length,
    };
  });

  const base = { id: session.id, test: session.test.title, klass: session.class.name };
  if (session.status !== "open") return <ResultsView session={{ ...base, openedAt: session.openedAt, closedAt: session.closedAt }} rows={rows} />;

  const urls = pupilUrls();
  const saved = JSON.parse((await db.setting.findUnique({ where: { key: "wifi" } }))?.value ?? "{}") as { ssid?: string; password?: string };
  const hs = hotspotState();
  const wifi = hs.status !== "off" ? { ssid: hs.ssid, password: hs.password } : saved.ssid ? { ssid: saved.ssid, password: saved.password ?? "" } : null;
  const join: Join = {
    url: urls[0] ?? null,
    qr: urls[0] ? await QRCode.toString(urls[0], { type: "svg", margin: 0, errorCorrectionLevel: "M" }) : null,
    others: urls.slice(1).map((u) => u.replace(/^http:\/\//, "").replace(/\/$/, "")),
    wifi: wifi ? { ...wifi, qr: await wifiQr(wifi.ssid, wifi.password) } : null,
    hotspot: hs,
    canHotspot: hotspotSupported(),
    back: `/sessions/${session.id}`,
    joinMode: session.joinMode === "pin" ? "pin" : "list",
  };
  if (!session.startsAt) return <LobbyView session={{ ...base, timeLimitMin: session.test.timeLimitMin }} rows={rows} join={join} now={now} />;
  return <LessonView session={{ ...base, startsAt: session.startsAt, endsAt: session.endsAt }} rows={rows} join={join} now={now} />;
}
