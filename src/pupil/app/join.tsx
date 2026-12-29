import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { api, deviceId, loadMe, saveMe, type ApiResult, type Attempt, type OpenSession, type PupilItem } from "./api";
import { Bar, blips, Counter, Decrypt, plural, Radar, useServerClock } from "./bits";

export function Sessions({ sessions, onChoose }: { sessions: OpenSession[]; onChoose: (s: OpenSession) => void }) {
  return (
    <main class="screen topo">
      <Bar />
      {sessions.length === 0 ? (
        <>
          <div>
            <div class="kicker">● На зв’язку з комп’ютером учителя</div>
            <h1 class="title">Тест ще не почався</h1>
          </div>
          <Radar label="Чекаємо, поки вчитель відкриє тест" />
          <p class="center muted">Зачекай, поки вчитель відкриє тест. Сторінка оновиться сама.</p>
        </>
      ) : (
        <>
          <h1 class="title">Вибери тест</h1>
          <div class="names">
            {sessions.map((s) => (
              <button class="name" key={s.id} onClick={() => onChoose(s)}>
                {s.test}
                <span class="sub">{s.className}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </main>
  );
}

/**
 * «Хто ти?»: учень вписує ім’я й прізвище — і він на зв’язку, без жодного
 * коду; список класу заздалегідь не потрібен. Хто вже є в класі, може знайти себе в
 * списку. Зайняте ім'я позначене; якщо це справді він, учитель підтвердить. Урок «з PIN»
 * (контрольна) — лише зі списку й з PIN з картки (знизу, як у макеті P-Join).
 */
export function Pupils({ session, pupils, onJoined }: { session: OpenSession; pupils: PupilItem[]; onJoined: (a: Attempt) => void }) {
  const [q, setQ] = useState("");
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<PupilItem | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<{ label: string; again: () => Promise<ApiResult<Attempt>> } | null>(null);
  const pinRef = useRef<HTMLInputElement>(null);
  const byPin = session.joinMode === "pin";
  const shown = useMemo(() => pupils.filter((p) => p.label.toLowerCase().indexOf(q.trim().toLowerCase()) >= 0), [pupils, q]);
  const [me] = useState(() => loadMe());
  const meHere = me ? pupils.find((p) => p.id === me.pupilId && !p.taken) : undefined;

  useEffect(() => {
    if (picked && byPin) pinRef.current?.focus();
  }, [picked, byPin]);

  function done(r: ApiResult<Attempt>, label: string, again: () => Promise<ApiResult<Attempt>>): void {
    if (r.data) {
      saveMe({ pupilId: r.data.pupilId, label: r.data.pupil || label });
      return onJoined(r.data);
    }
    if (r.error === "other-device" && !byPin) {
      setPicked(null);
      return setWaiting({ label, again });
    }
    // Тезки в класі: хай знайде себе в списку.
    if (r.error === "several") setQ(name.trim().split(/\s+/)[0] ?? "");
    setPin("");
    setError(r.message || "Не вдалося увійти. Спробуй ще раз.");
  }

  async function join(p: PupilItem): Promise<void> {
    if (busy) return;
    setBusy(true);
    const again = () => api<Attempt>("POST", "/api/join", { sessionId: session.id, pupilId: p.id, deviceId: deviceId(), ...(byPin ? { pin } : {}) });
    const r = await again();
    setBusy(false);
    done(r, p.label, again);
  }

  async function register(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError("");
    const typed = name;
    const again = () => api<Attempt>("POST", "/api/register", { sessionId: session.id, name: typed, deviceId: deviceId() });
    const r = await again();
    setBusy(false);
    done(r, typed, again);
  }

  // Ім'я зайняте: учитель дозволяє цей телефон — пробуємо зайти знову кожні 3 с.
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(async () => {
      const r = await waiting.again();
      if (r.data) {
        clearInterval(t);
        saveMe({ pupilId: r.data.pupilId, label: r.data.pupil || waiting.label });
        onJoined(r.data);
      }
    }, 3000);
    return () => clearInterval(t);
  }, [waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  if (waiting)
    return (
      <main class="screen topo">
        <Bar right={`${session.test} · ${session.className}`} />
        <div>
          <div class="kicker">● Чекаємо на вчителя</div>
          <h1 class="title">Це ім’я вже зайняте</h1>
        </div>
        <Radar label="Чекаємо, поки вчитель підтвердить" />
        <div class="panel">
          <div class="label">{waiting.label}</div>
          <div>З іншого телефона вже зайшли під цим ім’ям. Якщо це ти — учитель натисне «Дозволити», і тест відкриється тут сам. Якщо в класі є тезка — допиши до імені першу літеру по батькові.</div>
        </div>
        <button class="link" onClick={() => setWaiting(null)}>
          ◂ Це не я — назад
        </button>
      </main>
    );

  const twoWords = name.trim().split(/\s+/).filter(Boolean).length >= 2;
  return (
    <main class="screen topo">
      <Bar right={`${session.test} · ${session.className}`} />
      <h1 class="title">Хто ти?</h1>
      {meHere && !picked && (
        <button class="btn signal" onClick={() => (byPin ? (setPicked(meHere), setError("")) : void join(meHere))} disabled={busy}>
          Я — {meHere.label} ▸
        </button>
      )}
      {!byPin && (
        <form
          class="reg"
          onSubmit={(e) => {
            e.preventDefault();
            if (twoWords) void register();
          }}
        >
          <label for="fullname">Впиши ім’я та прізвище</label>
          <input
            id="fullname"
            class="field"
            autoComplete="name"
            autoCapitalize="words"
            maxLength={60}
            placeholder="Наприклад, Олег Іваненко"
            value={name}
            onInput={(e) => setName((e.target as HTMLInputElement).value)}
          />
          {error && !picked && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          <button class={meHere ? "btn" : "btn signal"} type="submit" disabled={busy || !twoWords}>
            {busy && !picked ? "Заходжу…" : "Увійти ▸"}
          </button>
        </form>
      )}
      {!byPin && pupils.length > 0 && <div class="kicker or">Або знайди себе в списку</div>}
      {pupils.length > 8 && (
        <label class="search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5E604F" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input placeholder="Знайди своє прізвище" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        </label>
      )}
      <div class="names">
        {shown.map((p) => (
          <button
            class={"name" + (p.taken ? " taken" : "")}
            key={p.id}
            aria-pressed={picked?.id === p.id}
            onClick={() => {
              setPicked(p);
              setPin("");
              setError("");
            }}
          >
            {p.label}
            {picked?.id === p.id ? " ✓" : ""}
            {p.taken && <span class="sub">● уже на зв’язку</span>}
          </button>
        ))}
      </div>
      {picked && byPin && (
        <form
          class="sheet"
          onSubmit={(e) => {
            e.preventDefault();
            if (pin.length === 4) void join(picked);
          }}
          aria-labelledby="pin-title"
        >
          <h2 id="pin-title">PIN з картки · {picked.label}</h2>
          <label class="pin-boxes" for="pin">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} class={i === pin.length ? "on" : ""}>
                {pin[i] ?? ""}
              </span>
            ))}
            <input
              ref={pinRef}
              id="pin"
              aria-label="PIN з картки"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              maxLength={4}
              value={pin}
              onInput={(e) => setPin((e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 4))}
            />
          </label>
          {error && (
            <p class="error" role="alert" style="color:#F4B2A8">
              {error}
            </p>
          )}
          <button class="btn signal" type="submit" disabled={busy || pin.length !== 4}>
            {busy ? "Заходжу…" : "Зайти на тест ▸"}
          </button>
          <p>Цей тест — з PIN. PIN на картці від учителя; забув — учитель підкаже.</p>
        </form>
      )}
      {picked && !byPin && (
        <section class="sheet" aria-labelledby="me-title">
          <h2 id="me-title">{picked.taken ? "Це ім’я вже на зв’язку" : "Це ти?"}</h2>
          <div class="who">{picked.label}</div>
          {error && (
            <p class="error" role="alert" style="color:#F4B2A8">
              {error}
            </p>
          )}
          <button class="btn signal" onClick={() => void join(picked)} disabled={busy}>
            {busy ? "Заходжу…" : picked.taken ? "Це я — попросити вчителя" : "Так, це я ▸"}
          </button>
          <button class="btn ghost" style="border-color:rgba(237,230,211,0.4);color:#EDE6D3" onClick={() => setPicked(null)}>
            Ні, не я
          </button>
        </section>
      )}
    </main>
  );
}

/**
 * Збір: учень на зв’язку, бачить радар і брифінг. Коли вчитель тисне
 * «Почати для всіх», у всіх однаковий відлік 3-2-1, а питання приходять
 * у ту саму секунду.
 */
export function Wait({ attempt, onUpdate }: { attempt: Attempt; onUpdate: (a: Attempt) => void }) {
  const now = useServerClock(attempt.serverNow, 100);
  const startsAt = attempt.startsAt ? new Date(attempt.startsAt).getTime() : null;
  const left = startsAt === null ? null : startsAt - now;
  const fetching = useRef(false);

  // Поки вчитель не запустив тест — питаємо щопівтори секунди; на нулі — по питання.
  useEffect(() => {
    const t = setInterval(async () => {
      if (fetching.current) return;
      if (left !== null && left > 0) return;
      fetching.current = true;
      const r = await api<Attempt>("GET", "/api/me");
      fetching.current = false;
      if (r.data) onUpdate(r.data);
    }, left !== null && left <= 0 ? 300 : 1500);
    return () => clearInterval(t);
  }, [left !== null && left > 0, left !== null && left <= 0]); // eslint-disable-line react-hooks/exhaustive-deps

  const joined = attempt.lobby?.joined ?? 1;
  const dots = useMemo(() => blips(Math.max(0, joined - 1)), [joined]);
  const c = attempt.counts;
  const brief = [`${c.choice} ${plural(c.choice, "питання", "питання", "питань")} з варіантами`, c.written ? `${c.written} ${plural(c.written, "письмове", "письмові", "письмових")}` : ""].filter(Boolean).join(" й ");

  if (attempt.closed)
    return (
      <main class="screen topo">
        <Bar right={`${attempt.test} · ${attempt.className}`} />
        <h1 class="title">Тест скасовано</h1>
        <p class="muted">Учитель закрив цей тест. Якщо це помилка — скажи вчителю.</p>
      </main>
    );

  const n = left === null ? null : left > 3000 ? 3 : left > 2000 ? 2 : left > 1000 ? 1 : 0;
  return (
    <main class="screen topo">
      <Bar right={`${attempt.test} · ${attempt.className}`} />
      <div>
        <div class="kicker">● На зв’язку</div>
        <h1 class="title">
          <Decrypt text="Чекаємо на старт" />
        </h1>
      </div>
      <Radar label={`Ти на зв’язку, разом з тобою ${joined} ${plural(joined, "учень", "учні", "учнів")}`}>
        {dots.map((d, i) => (
          <span key={i} class="blip" style={{ left: d.x, top: d.y }} aria-hidden="true" />
        ))}
        <span class="me" aria-hidden="true" />
        <span class="me-label" aria-hidden="true">
          ТИ
        </span>
      </Radar>
      <div class="count-line">
        <strong>
          <Counter value={joined} />
        </strong>{" "}
        {plural(joined, "учень", "учні", "учнів")} на зв’язку
      </div>
      <div class="panel">
        <div class="label">Брифінг</div>
        <div>
          {attempt.pupil}: {brief}.{attempt.timeLimitMin ? ` На все — ${attempt.timeLimitMin} хв від старту.` : ""}
        </div>
        <div class="muted" style="margin-top:6px;font-size:14px">Тест почнеться в ту саму секунду в усіх, коли вчитель натисне «Почати». Не закривай сторінку.</div>
      </div>
      {n !== null && (
        <div class="countdown" role="alert">
          <span class="kicker">Починаємо</span>
          <span key={n} class={"num" + (n === 0 ? " go" : "")}>
            {n === 0 ? "Почали!" : n}
          </span>
        </div>
      )}
    </main>
  );
}
