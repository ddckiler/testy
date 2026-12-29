import { useEffect, useState } from "preact/hooks";

import { api, type Attempt, type ReviewItem } from "./api";
import { Bar, Decrypt, plural, Radar, reducedMotion } from "./bits";

/**
 * «ШІ перевіряє»: хід перевірки кожної письмової відповіді й черга
 * перед учнем; сторінка сама переходить до жетона, щойно оцінка готова.
 */
export function Checking({ attempt, onUpdate }: { attempt: Attempt; onUpdate: (a: Attempt) => void }) {
  const g = attempt.grading;
  const [finished, setFinished] = useState(false);
  const [now, setNow] = useState(0);
  // Найдовша черга, яку учень бачив, і коли ШІ взявся за поточну відповідь — для плавного прогресу.
  const [track, setTrack] = useState<{ aheadMax: number; run: { idx: number; at: number } | null }>({ aheadMax: g?.ahead ?? 0, run: null });

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    let stop = false;
    const t = setInterval(async () => {
      const r = await api<Attempt>("GET", "/api/me");
      if (stop || !r.data) return;
      const data = r.data;
      if (data.status === "graded") {
        stop = true;
        clearInterval(t);
        setFinished(true);
        setTimeout(() => onUpdate(data), reducedMotion() ? 0 : 1300);
        return;
      }
      const at = Date.now();
      const idx = data.grading ? data.grading.written.indexOf("running") : -1;
      setTrack((prev) => ({ aheadMax: Math.max(prev.aheadMax, data.grading?.ahead ?? 0), run: idx < 0 ? null : prev.run && prev.run.idx === idx ? prev.run : { idx, at } }));
      onUpdate(data);
    }, 1500);
    return () => {
      stop = true;
      clearInterval(t);
    };
    // Опитування — одне на екран.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const written = g?.written ?? [];
  const ahead = g?.ahead ?? 0;
  const aheadMax = Math.max(track.aheadMax, ahead);
  const runIdx = written.indexOf("running");
  const frac = runIdx >= 0 && track.run && track.run.idx === runIdx && g && now > track.run.at ? Math.min(0.9, (now - track.run.at) / g.msPerAnswer) : 0;
  const units = 1 + aheadMax + written.length;
  const done = 1 + (aheadMax - ahead) + written.filter((s) => s === "done" || s === "teacher").length + frac;
  const pct = finished ? 100 : Math.min(99, Math.round((done / units) * 100));
  const minutes = g ? Math.max(1, Math.round(((ahead + written.filter((s) => s !== "done").length) * g.msPerAnswer) / 60000)) : 1;
  const cells = Array.from({ length: 20 }, (_, i) => i < Math.round(pct / 5));
  const allDone = written.length > 0 && written.every((s) => s === "done" || s === "teacher");
  const teacher = allDone && written.some((s) => s === "teacher");

  return (
    <main class="screen topo">
      <Bar right={`${attempt.test} · ${attempt.className}`} />
      <div>
        <div class="kicker">✓ Відповіді в учителя</div>
        <h1 class="title">
          <Decrypt text={finished ? "Готово — вибиваємо жетон" : teacher ? "Перевіряє вчитель" : "ШІ перевіряє письмове"} />
        </h1>
      </div>
      <Radar label={`Перевірено ${pct}%`}>
        <span class="pct" data-testid="checking-pct">
          {pct}%
        </span>
      </Radar>
      <section class="panel" aria-label="Хід перевірки">
        <div class="cells" role="progressbar" aria-label="Перевірка" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          {cells.map((on, i) => (
            <span key={i} class={on ? "on" : ""} />
          ))}
        </div>
        <div class="steps" style="margin-top:12px">
          <div>
            <i class="ok">✓</i>
            {g?.choice ?? 0} {plural(g?.choice ?? 0, "питання", "питання", "питань")} з варіантами — перевірено одразу
          </div>
          {ahead > 0 && (
            <div>
              <i class="wait">…</i>У черзі перед тобою {ahead} {plural(ahead, "відповідь", "відповіді", "відповідей")} однокласників
            </div>
          )}
          {g?.busy && ahead === 0 && runIdx < 0 && (
            <div>
              <i class="run">●</i>ШІ закінчує іншу роботу — зараз візьметься за тебе
            </div>
          )}
          {written.map((s, i) => (
            <div key={i}>
              <i class={finished || s === "done" ? "ok" : s === "running" ? "run" : "wait"}>{finished || s === "done" ? "✓" : s === "running" ? "●" : s === "teacher" ? "✎" : "○"}</i>
              Письмове {i + 1} — {finished || s === "done" ? "перевірено" : s === "running" ? "ШІ читає відповідь…" : s === "teacher" ? "перевірить учитель" : "у черзі"}
            </div>
          ))}
        </div>
      </section>
      <p class="center muted" style="margin:0;font-size:14px">
        {teacher
          ? "Цю відповідь ШІ віддав учителю. Оцінка з’явиться тут, щойно вчитель її перевірить."
          : finished
            ? "Оцінка готова."
            : `Не закривай сторінку — оцінка з’явиться сама, приблизно за ${minutes} хв.`}
      </p>
    </main>
  );
}

const LEVEL = (g: number) => (g >= 10 ? "високий" : g >= 7 ? "достатній" : g >= 4 ? "середній" : "початковий");

type Line = { text: string; big: boolean };

function tagLines(a: Attempt): Line[] {
  const words = a.pupil.toUpperCase().split(/\s+/).filter(Boolean);
  const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "." : s);
  const d = new Date(a.serverNow);
  const date = `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
  return [
    { text: cut(words[0] ?? "", 13), big: true },
    { text: cut(words.slice(1).join(" "), 13), big: true },
    { text: cut(`${a.className} · ${a.test}`.toUpperCase(), 19), big: false },
    { text: date, big: false },
  ];
}

/**
 * «Тест здано» — жетон: падає на ланцюжку вже з ім’ям і оцінкою —
 * нічого не вибивається по літері. Торкнешся — перевернеться, на звороті
 * результати по питаннях.
 */
export function Tag({ attempt, onAnswers }: { attempt: Attempt; onAnswers: () => void }) {
  const lines = tagLines(attempt);
  const [flipped, setFlipped] = useState(false);
  const r = attempt.result!;
  const review = attempt.review ?? [];
  const marks = review.map((x) => (x.type === "written" ? `✎${x.points}/${x.maxPoints}` : `${x.n} ${x.mark === "ok" ? "●" : x.mark === "part" ? "◐" : "✕"}`));
  const rows = Math.ceil(marks.length / 4);
  const capTop = Math.min(236, 72 + rows * 28 + 14);
  const no = attempt.tagNo ?? 1;
  const chain = [2, 10, 18, 26, 34, 42, 50, 58, 66, 74, 82, 90, 98, 106, 114, 122, 130, 138, 146, 154, 160, 166];

  return (
    <main class="tagscreen">
      <Bar right={`${attempt.test} · ${attempt.className}`} />
      <div class="hang">
        <div class="sway">
          <svg class="chain" width="390" height="200" viewBox="0 0 390 200" aria-hidden="true">
            <g fill="#A3A89E">
              {chain.map((y) => (
                <circle key={y} cx="195" cy={y} r="3.4" />
              ))}
            </g>
          </svg>
          <div class="dog">
            <button
              type="button"
              class={flipped ? "flipped" : ""}
              aria-label={flipped ? "Перевернути жетон на лицьовий бік" : "Перевернути жетон: результати по питаннях"}
              onClick={() => setFlipped((f) => !f)}
            >
              <span class="face">
                <span class="hole" aria-hidden="true" />
                <span class="lines">
                  {lines.map((l, i) => (
                    <span key={i} class={l.big ? "big" : "small"}>
                      {l.text}
                    </span>
                  ))}
                </span>
                <span class="rule" aria-hidden="true" />
                <span class="grade">
                  <small>Оцінка</small>
                  <strong data-testid="grade" class="grade-value">
                    {r.grade12}
                  </strong>
                  <small>З 12 · {LEVEL(r.grade12).toUpperCase()}</small>
                </span>
                <span class="glint" aria-hidden="true" />
              </span>
              <span class="face back">
                <span class="hole" aria-hidden="true" />
                <span class="cap" style="top:46px">
                  ПО ПИТАННЯХ
                </span>
                <span class="marks">
                  {marks.map((m, i) => (
                    <span key={i}>{m}</span>
                  ))}
                </span>
                <span class="cap" style={{ top: capTop + "px", fontSize: "13px" }}>
                  {r.points} З {r.maxPoints} {plural(r.maxPoints, "БАЛА", "БАЛІВ", "БАЛІВ")}
                </span>
                <span class="cap" style="bottom:26px">
                  ЖЕТОН №{no}
                </span>
              </span>
            </button>
          </div>
        </div>
      </div>
      <div class="tagfoot">
        <div class="taphint">{flipped ? "Торкнись — повернеться" : "Торкнись жетона — перевернеться"}</div>
        <div>
          <h1>Тест здано</h1>
          <div class="sub">
            {r.points} з {r.maxPoints} балів · жетон №{no} у колекції
          </div>
        </div>
        <button class="btn signal" onClick={onAnswers}>
          Мої відповіді ▸
        </button>
      </div>
    </main>
  );
}

/** «Мої відповіді»: ✓/✕ і правильні відповіді — одразу, а на контрольних — коли вчитель завершить тест. */
export function Answers({ attempt, onUpdate, onBack }: { attempt: Attempt; onUpdate: (a: Attempt) => void; onBack: () => void }) {
  useEffect(() => {
    if (attempt.closed) return;
    const t = setInterval(async () => {
      const r = await api<Attempt>("GET", "/api/me");
      if (r.data) onUpdate(r.data);
    }, 5000);
    return () => clearInterval(t);
  }, [attempt.closed]); // eslint-disable-line react-hooks/exhaustive-deps
  const items: ReviewItem[] = attempt.review ?? [];
  return (
    <main class="screen">
      <Bar right={`${attempt.test} · ${attempt.className}`} />
      <button class="link" onClick={onBack}>
        ◂ До жетона
      </button>
      <div class="bar">
        <h1 class="title" style="font-size:32px">
          Мої відповіді
        </h1>
        {attempt.result && <span class="stamp">{attempt.result.grade12}</span>}
      </div>
      <div class={"note rise" + (attempt.closed ? " dark" : "")} role="status" key={`${attempt.rightShown}:${attempt.closed}`}>
        {!attempt.rightShown
          ? "Видно, де правильно і де помилка. Правильні відповіді з’являться, коли вчитель завершить тест — щоб ніхто не підглянув."
          : attempt.closed
            ? "Учитель завершив тест. Під кожною помилкою — правильна відповідь."
            : "Видно, де правильно і де помилка, а під помилкою — правильна відповідь."}
      </div>
      <ol class="review">
        {items.map((q, i) => (
          <li key={q.n} class={q.mark} style={{ animationDelay: (i * 0.05).toFixed(2) + "s" }}>
            <span class="mark" role="img" aria-label={q.mark === "ok" ? "правильно" : q.mark === "part" ? "частково" : "помилка"}>
              {q.mark === "ok" ? "✓" : q.mark === "part" ? "½" : "✕"}
            </span>
            <div class="body">
              <span class="q">
                {q.n}. {q.type === "written" ? "✎ " : ""}
                {q.text}
              </span>
              {q.type === "written" ? (
                <span class="yours">
                  {q.yours ? `«${q.yours.length > 140 ? q.yours.slice(0, 139) + "…" : q.yours}»` : "Без відповіді"} — {q.points} з {q.maxPoints}
                </span>
              ) : (
                <span class="yours choice">Твоя: {q.yours ?? "без відповіді"}</span>
              )}
              {q.right && <span class="right">{q.type === "written" ? "Зразок" : "Правильна"}: {q.right}</span>}
            </div>
          </li>
        ))}
      </ol>
    </main>
  );
}

export function Done({ attempt }: { attempt: Attempt }) {
  return (
    <main class="screen topo">
      <Bar right={`${attempt.test} · ${attempt.className}`} />
      <div>
        <div class="kicker">✓ Відповіді в учителя</div>
        <h1 class="title">Тест здано</h1>
      </div>
      <p class="muted">Оцінку покаже вчитель.</p>
    </main>
  );
}
