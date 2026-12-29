import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { api, loadPending, savePending, type Attempt, type Pending, type Saved } from "./api";
import { Bar, mmss, plural } from "./bits";

type SaveState = "saved" | "saving" | "offline" | "sending";

const posKey = (attemptId: string) => "testy:pos:" + attemptId;
const HINT_KEY = "testy:hint-seen";
const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* приватний режим */
    }
  },
};

const isAnswered = (q: Attempt["questions"][number], a: Saved | undefined) => (q.type === "choice" ? !!a && typeof a.position === "number" : !!a && !!a.text && !!a.text.trim());

/**
 * Тест: одне питання на екран (P-Question, P-Written), перегляд перед здачею (P-Review).
 * Відповідь зберігається після кожної дії; без зв’язку — на телефоні, і надсилається,
 * щойно зв’язок повернеться (P-Offline).
 */
export function Test({ attempt, onDone, onLost }: { attempt: Attempt; onDone: (a: Attempt) => void; onLost: () => void }) {
  const total = attempt.questions.length;
  const [answers, setAnswers] = useState<Record<string, Saved>>(() => {
    const merged: Record<string, Saved> = { ...attempt.answers };
    const pending = loadPending(attempt.attemptId);
    for (const id in pending) merged[id] = { position: pending[id].position, text: pending[id].text };
    return merged;
  });
  const [index, setIndex] = useState(() => Math.min(total - 1, Math.max(0, Number(store.get(posKey(attempt.attemptId))) || 0)));
  const [reviewing, setReviewing] = useState(false);
  const [hint, setHint] = useState(() => !store.get(HINT_KEY));
  const [state, setState] = useState<SaveState>("saved");
  const [submitError, setSubmitError] = useState("");
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef<Pending>(loadPending(attempt.attemptId));
  const [pendingCount, setPendingCount] = useState(() => Object.keys(loadPending(attempt.attemptId)).length);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flushingRef = useRef(false);
  const wasOffline = useRef(false);

  function go(i: number) {
    setIndex(i);
    setReviewing(false);
    store.set(posKey(attempt.attemptId), String(i));
    window.scrollTo(0, 0);
  }

  async function flush(): Promise<boolean> {
    if (flushingRef.current) return false;
    flushingRef.current = true;
    try {
      for (const id of Object.keys(pendingRef.current)) {
        const entry = pendingRef.current[id];
        setState(wasOffline.current ? "sending" : "saving");
        const r = await api("PUT", "/api/answer", { questionId: id, position: entry.position ?? null, text: entry.text ?? null, changedAt: entry.changedAt });
        if (r.status === 0 || r.status >= 500) {
          wasOffline.current = true;
          setState("offline");
          clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => void flush(), 3000);
          return false;
        }
        if (r.status === 401 || r.status === 403) {
          onLost();
          return false;
        }
        if (pendingRef.current[id] === entry) delete pendingRef.current[id];
        savePending(attempt.attemptId, pendingRef.current);
        setPendingCount(Object.keys(pendingRef.current).length);
      }
      wasOffline.current = false;
      setState("saved");
      return true;
    } finally {
      flushingRef.current = false;
    }
  }

  function change(questionId: string, value: Saved, debounce: number) {
    setAnswers((a) => ({ ...a, [questionId]: value }));
    pendingRef.current = { ...pendingRef.current, [questionId]: { ...value, changedAt: new Date().toISOString() } };
    savePending(attempt.attemptId, pendingRef.current);
    setPendingCount(Object.keys(pendingRef.current).length);
    if (!wasOffline.current) setState("saving");
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void flush(), debounce);
  }

  useEffect(() => {
    void flush();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void api("POST", "/api/event", { type: "blur" });
      else void flush();
    };
    const onOnline = () => void flush();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      clearTimeout(timerRef.current);
    };
    // Підписки — один раз на спробу; flush читає лише refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const answeredCount = attempt.questions.filter((q) => isAnswered(q, answers[q.id])).length;

  async function submit() {
    if (busy) return;
    setSubmitError("");
    setBusy(true);
    if (!(await flush())) {
      setBusy(false);
      return setSubmitError("Немає зв’язку з комп’ютером учителя. Відповіді збережено на телефоні — натисни ще раз, щойно зв’язок з’явиться.");
    }
    const r = await api<Attempt>("POST", "/api/submit");
    setBusy(false);
    if (r.data) onDone(r.data);
    else setSubmitError(r.message || "Не вдалося здати. Спробуй ще раз.");
  }

  // Годинник телефона може брехати: рахуємо від часу сервера.
  const offset = useMemo(() => new Date(attempt.serverNow).getTime() - Date.now(), [attempt.serverNow]);
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!attempt.endsAt) return;
    const end = new Date(attempt.endsAt).getTime();
    const tick = () => {
      const ms = end - (Date.now() + offset);
      setLeft(Math.max(0, ms));
      if (ms <= 0) {
        clearInterval(t);
        void submit();
      }
    };
    const t = setInterval(tick, 1000);
    tick();
    return () => clearInterval(t);
    // Таймер — один на спробу.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt.endsAt, offset]);

  const banner =
    state === "offline" ? (
      <div class="offline off" role="status" aria-live="polite">
        <span class="ico" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M2 9a15 15 0 0 1 20 0M5 12.5a10.5 10.5 0 0 1 14 0M8.5 16a5.5 5.5 0 0 1 7 0" />
            <path d="M12 19.5h.01" />
          </svg>
        </span>
        <div>
          <div class="t">Немає зв’язку з учителем</div>
          <div class="d">
            {pendingCount} {plural(pendingCount, "відповідь збережено", "відповіді збережено", "відповідей збережено")} на телефоні — надішлемо, щойно зв’язок повернеться. Перевір, що телефон у Wi-Fi класу.
          </div>
        </div>
      </div>
    ) : state === "sending" ? (
      <div class="offline send" role="status">
        <span class="ico" aria-hidden="true">↑</span>
        <div>
          <div class="t">Зв’язок є · надсилаю…</div>
          <div class="d">Відправляю відповіді на комп’ютер учителя.</div>
        </div>
      </div>
    ) : null;

  const clock = left === null ? null : (
    <span class={"timer" + (left < 60000 ? " hurry" : "")} role="timer" aria-label={`Залишилось ${mmss(left)}`}>
      ⏱ {mmss(left)}
    </span>
  );
  const saveLabel = state === "saved" ? "Збережено ✓" : state === "offline" ? "На телефоні" : "Зберігаю…";

  if (reviewing) {
    const empty = attempt.questions.map((q, i) => (isAnswered(q, answers[q.id]) ? -1 : i)).filter((i) => i >= 0);
    return (
      <main class="screen topo">
        {banner}
        <Bar aside={clock} />
        <h1 class="title">Перед здачею</h1>
        <p style="margin:0">
          Відповіді: <b>{answeredCount} з {total}</b>. Торкнись питання, щоб повернутися до нього.
        </p>
        <div class="tiles">
          {attempt.questions.map((q, i) => {
            const done = isAnswered(q, answers[q.id]);
            return (
              <button key={q.id} class={"tile " + (done ? "done" : "empty")} aria-label={`Питання ${i + 1}: ${done ? "є відповідь" : "без відповіді"}`} onClick={() => go(i)}>
                <b>{i + 1}</b>
                <span>{q.type === "written" ? "✎" : done ? "✓" : "—"}</span>
              </button>
            );
          })}
        </div>
        {empty.length > 0 && (
          <p class="note">
            <b class="mono" style="color:#9A4F0C">
              !
            </b>
            <span>
              {empty.length === 1 ? `Питання ${empty[0] + 1} без відповіді.` : `Без відповіді: ${empty.map((i) => i + 1).join(", ")}.`} Після здачі змінити нічого не можна.
            </span>
          </p>
        )}
        <section class="confirm" aria-labelledby="confirm">
          <h2 id="confirm">Точно здаєш?</h2>
          {left !== null && <p>Час ще є — {mmss(left)}.</p>}
          <button class="btn signal" onClick={() => void submit()} disabled={busy}>
            {busy ? "Здаю…" : "Так, здати"}
          </button>
          <button class="btn ghost" onClick={() => go(empty.length ? empty[0] : total - 1)}>
            {empty.length ? `Ще подумаю — до питання ${empty[0] + 1}` : "Ще подумаю"}
          </button>
          {submitError && (
            <p class="error" role="alert" style="color:#F4B2A8">
              {submitError}
            </p>
          )}
        </section>
      </main>
    );
  }

  const q = attempt.questions[index];
  const a = answers[q.id];
  const last = index === total - 1;
  return (
    <main class="screen topo">
      {banner}
      <div class="qhead">
        <b>{q.type === "written" ? `${index + 1} з ${total} · ✎ письмове` : `Питання ${index + 1} з ${total}`}</b>
        {clock}
        <span class={"save " + state} role="status">
          {saveLabel}
        </span>
      </div>
      <div class="segs" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}>
        {attempt.questions.map((x, i) => (
          <span key={x.id} class={(isAnswered(x, answers[x.id]) ? "done" : "") + (i === index ? " here" : "")} />
        ))}
      </div>
      <h1 class="qtext" key={q.id}>
        {q.text}
      </h1>
      {q.options ? (
        <div class="options" role="radiogroup" aria-label="Варіанти відповіді">
          {q.options.map((o, pos) => {
            const chosen = !!a && a.position === pos;
            return (
              <button
                key={pos}
                class={"option" + (chosen ? " chosen" : "")}
                role="radio"
                aria-checked={chosen}
                onClick={() => {
                  change(q.id, { position: pos }, 0);
                  if (hint) {
                    setHint(false);
                    store.set(HINT_KEY, "1");
                  }
                }}
              >
                <span class="letter">{"АБВГ"[pos]}</span>
                {o}
              </button>
            );
          })}
          {hint && index === 0 && (
            // Будь-який дотик до підказки закриває її: під нею — варіанти відповіді.
            <div
              class="hint"
              role="dialog"
              aria-label="Підказка"
              onClick={() => {
                setHint(false);
                store.set(HINT_KEY, "1");
              }}
            >
              <div class="kicker">Підказка</div>
              <p>Торкнись відповіді — вона збережеться сама. Передумав — торкнись іншої. Між питаннями — кнопки внизу.</p>
              <button
                type="button"
                onClick={() => {
                  setHint(false);
                  store.set(HINT_KEY, "1");
                }}
              >
                Зрозуміло
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div class="wnote">
            <b>{q.maxPoints} б.</b>
            <span>Пиши своїми словами, 2–4 речення. Оцінює ШІ, а вчитель бачить твою відповідь і може змінити бал.</span>
          </div>
          <label for={"w-" + q.id} class="mono" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">
            Твоя відповідь
          </label>
          <textarea
            id={"w-" + q.id}
            class="answer"
            placeholder="Напиши відповідь своїми словами"
            value={(a && a.text) || ""}
            onInput={(e) => change(q.id, { text: (e.target as HTMLTextAreaElement).value }, 600)}
            onPaste={() => void api("POST", "/api/event", { type: "paste" })}
          />
          <div class="wmeta">
            <span>{((a && a.text) || "").length} знаків</span>
            <span>Вставлення тексту вчитель побачить</span>
          </div>
        </>
      )}
      <nav class="qnav" aria-label="Питання">
        <button class="btn ghost back" onClick={() => go(index - 1)} disabled={index === 0}>
          ◂ Назад
        </button>
        <button class="btn next" onClick={() => (last ? (setReviewing(true), window.scrollTo(0, 0)) : go(index + 1))}>
          {last ? "Переглянути і здати ▸" : "Далі ▸"}
        </button>
      </nav>
    </main>
  );
}
