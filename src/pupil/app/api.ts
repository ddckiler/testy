/** Запити сторінки учня. Помилка мережі — `{ status: 0 }`, щоб відрізнити її від відмови сервера. */
export type ApiResult<T> = { status: number; data: T | null; message: string; error: string };

export async function api<T>(method: string, path: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => null)) as (T & { message?: string; error?: string }) | null;
    const field = (k: "message" | "error") => (data && typeof data === "object" && k in data && String(data[k])) || "";
    return { status: res.status, data: res.ok ? data : null, message: field("message"), error: res.ok ? "" : field("error") };
  } catch {
    return { status: 0, data: null, message: "Немає зв'язку з комп'ютером вчителя.", error: "offline" };
  }
}

export type Question = { id: string; type: "choice" | "written"; text: string; maxPoints: number; options?: string[] };
export type Saved = { position?: number | null; text?: string | null };
/** Хід перевірки після здачі: стан кожної письмової відповіді й черга перед учнем. */
export type Grading = { choice: number; written: ("done" | "running" | "queued" | "teacher")[]; ahead: number; busy: boolean; held: number; msPerAnswer: number };
/** «Мої відповіді»: правильний варіант — лише після завершення тесту вчителем. */
export type ReviewItem = { n: number; type: "choice" | "written"; text: string; yours: string | null; points: number; maxPoints: number; mark: "ok" | "part" | "miss"; right: string | null };
export type Attempt = {
  serverNow: string;
  attemptId: string;
  status: "ready" | "in_progress" | "submitted" | "graded";
  /** Учитель завершив (чи скасував) тест. */
  closed: boolean;
  pupil: string;
  pupilId: string;
  test: string;
  className: string;
  /** Коли тест почнеться для всіх; null — ще збір. */
  startsAt: string | null;
  endsAt: string | null;
  timeLimitMin: number | null;
  counts: { choice: number; written: number };
  lobby: { joined: number; total: number } | null;
  questions: Question[];
  answers: Record<string, Saved>;
  grading: Grading | null;
  result: { points: number; maxPoints: number; grade12: number } | null;
  review: ReviewItem[] | null;
  /** Правильні відповіді вже видно: одразу чи — на контрольних — коли вчитель завершив тест. */
  rightShown: boolean;
  /** Котрий це жетон учня (скільки тестів уже оцінено). */
  tagNo: number | null;
};
/** list — учень вибирає своє ім'я; pin — ще й PIN з картки (контрольна). */
export type OpenSession = { id: string; test: string; className: string; joinMode: "list" | "pin" };
/** `taken` — ім'я вже на зв'язку з якогось телефона. */
export type PupilItem = { id: string; label: string; taken: boolean };

/** Хто заходив з цього телефона минулого разу — щоб наступного разу зайти одним дотиком. */
export type Me = { pupilId: string; label: string };
const ME_KEY = "testy:me";
export function loadMe(): Me | null {
  try {
    return JSON.parse(localStorage.getItem(ME_KEY) || "null") as Me | null;
  } catch {
    return null;
  }
}
export function saveMe(me: Me): void {
  try {
    localStorage.setItem(ME_KEY, JSON.stringify(me));
  } catch {
    /* приватний режим — не пам'ятаємо */
  }
}

/** Пристрій учня: випадковий id у localStorage (без crypto.randomUUID — його немає в Safari 15.0). */
export function deviceId(): string {
  const KEY = "testy:device";
  try {
    const known = localStorage.getItem(KEY);
    if (known) return known;
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    const id = Array.prototype.map.call(bytes, (b: number) => ("0" + b.toString(16)).slice(-2)).join("");
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    return "nostore-" + Math.random().toString(16).slice(2) + Date.now().toString(16);
  }
}

/** Черга незбережених відповідей — у localStorage, щоб пережити оновлення сторінки й сіле зарядження. */
export type Pending = Record<string, Saved & { changedAt: string }>;
const pendingKey = (attemptId: string) => "testy:pending:" + attemptId;

export function loadPending(attemptId: string): Pending {
  try {
    return JSON.parse(localStorage.getItem(pendingKey(attemptId)) || "{}") as Pending;
  } catch {
    return {};
  }
}

export function savePending(attemptId: string, p: Pending): void {
  try {
    localStorage.setItem(pendingKey(attemptId), JSON.stringify(p));
  } catch {
    /* приватний режим — черга лише в пам'яті */
  }
}
