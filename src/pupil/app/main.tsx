import { render } from "preact";
import { useEffect, useState } from "preact/hooks";

import { Answers, Checking, Done, Tag } from "./after";
import { api, type Attempt, type OpenSession, type PupilItem } from "./api";
import { Blocks } from "./bits";
import { Pupils, Sessions, Wait } from "./join";
import { Test } from "./test";

type Screen =
  | { name: "loading" }
  | { name: "sessions"; sessions: OpenSession[] }
  | { name: "pupils"; session: OpenSession; pupils: PupilItem[] }
  | { name: "attempt"; attempt: Attempt };

function App() {
  const [screen, setScreen] = useState<Screen>({ name: "loading" });

  async function start() {
    const me = await api<Attempt>("GET", "/api/me");
    if (me.data && !me.data.closed) return setScreen({ name: "attempt", attempt: me.data });
    const s = await api<OpenSession[]>("GET", "/api/sessions");
    const sessions = s.data ?? [];
    // Минулий тест закрито: якщо вчитель уже відкрив новий — одразу до нього, інакше лишаємо свій результат.
    if (me.data && sessions.length === 0) return setScreen({ name: "attempt", attempt: me.data });
    if (sessions.length === 1) return choose(sessions[0]);
    setScreen({ name: "sessions", sessions });
  }

  async function choose(session: OpenSession) {
    const p = await api<PupilItem[]>("GET", `/api/sessions/${session.id}/pupils`);
    setScreen(p.data ? { name: "pupils", session, pupils: p.data } : { name: "sessions", sessions: [] });
  }

  // Лише раз під час відкриття сторінки.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void start(), []);

  // Тест ще не відкрито — питаємо знову раз на 5 с.
  useEffect(() => {
    if (screen.name !== "sessions" || screen.sessions.length) return;
    const t = setInterval(() => void start(), 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);

  switch (screen.name) {
    case "loading":
      return (
        <main class="screen topo">
          <p class="muted">Завантаження…</p>
        </main>
      );
    case "sessions":
      return (
        <>
          <Sessions sessions={screen.sessions} onChoose={(s) => void choose(s)} />
          <Blocks key="sessions" />
        </>
      );
    case "pupils":
      return (
        <>
          <Pupils session={screen.session} pupils={screen.pupils} onJoined={(attempt) => setScreen({ name: "attempt", attempt })} />
          <Blocks key="pupils" />
        </>
      );
    case "attempt":
      return <AttemptView attempt={screen.attempt} onUpdate={(attempt) => setScreen({ name: "attempt", attempt })} onLost={() => void start()} />;
  }
}

/** Куди вести учня: збір → тест → перевірка → жетон → мої відповіді. Кожен новий екран — переходом блоками, крім жетона: він падає сам. */
function AttemptView({ attempt, onUpdate, onLost }: { attempt: Attempt; onUpdate: (a: Attempt) => void; onLost: () => void }) {
  const [answers, setAnswers] = useState(false);
  const view =
    attempt.status === "graded" ? (!attempt.result ? "done" : answers ? "answers" : "tag") : attempt.status === "submitted" ? "checking" : attempt.questions.length === 0 ? "wait" : "test";
  return (
    <>
      {view === "done" ? (
        <Done attempt={attempt} />
      ) : view === "answers" ? (
        <Answers attempt={attempt} onUpdate={onUpdate} onBack={() => setAnswers(false)} />
      ) : view === "tag" ? (
        <Tag attempt={attempt} onAnswers={() => setAnswers(true)} />
      ) : view === "checking" ? (
        <Checking attempt={attempt} onUpdate={onUpdate} />
      ) : view === "wait" ? (
        <Wait attempt={attempt} onUpdate={onUpdate} />
      ) : (
        <Test attempt={attempt} onDone={onUpdate} onLost={onLost} />
      )}
      {view !== "tag" && <Blocks key={view} />}
    </>
  );
}

render(<App />, document.getElementById("app")!);
