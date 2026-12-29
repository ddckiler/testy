import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

import { BRAND } from "../../lib/brand";
import { cipherOf, countAt, countMs, decryptFrame, decryptMs, motionAllowed } from "../../lib/fx";

/** Верх кожного екрана: назва програми й «тема · клас». */
export function Bar({ right, aside }: { right?: ComponentChildren; aside?: ComponentChildren }) {
  return (
    <div class="bar">
      <span class="brand">{BRAND}</span>
      {right !== undefined && <span class="tag-line">{right}</span>}
      {aside}
    </div>
  );
}

/** Точки на радарі: золотий кут — рівномірно й однаково на всіх телефонах. */
export function blips(n: number): { x: string; y: string }[] {
  const out = [];
  for (let i = 0; i < n; i++) {
    const angle = ((i * 137.5 + 40) % 360) - 90;
    const radius = 0.35 + 0.55 * ((i * 0.618) % 1);
    const rad = (angle * Math.PI) / 180;
    out.push({ x: (50 + Math.cos(rad) * radius * 44).toFixed(1) + "%", y: (50 + Math.sin(rad) * radius * 44).toFixed(1) + "%" });
  }
  return out;
}

export function Radar({ label, children }: { label: string; children?: ComponentChildren }) {
  return (
    <div class="radar" role="img" aria-label={label}>
      <svg viewBox="0 0 270 270" aria-hidden="true">
        <g fill="none" stroke="rgba(237,230,211,0.22)">
          <circle cx="135" cy="135" r="45" />
          <circle cx="135" cy="135" r="90" />
          <path d="M135 5v260M5 135h260" />
        </g>
      </svg>
      <div class="sweep" aria-hidden="true" />
      {children}
    </div>
  );
}

/** Годинник сервера: телефон може поспішати чи відставати, тож рахуємо від `serverNow`. */
export function useServerClock(serverNow: string, every = 250): number {
  const [offset] = useState(() => new Date(serverNow).getTime() - Date.now());
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset), every);
    return () => clearInterval(t);
  }, [offset, every]);
  return now;
}

export const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** «1 питання», «2 питання», «5 питань». */
export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export const reducedMotion = () => {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
};

/** Заголовок, що розшифровується; читачу екрана — одразу справжній текст. */
export function Decrypt({ text }: { text: string }) {
  const [shown, setShown] = useState(() => cipherOf(text));
  useEffect(() => {
    const ms = motionAllowed() ? decryptMs(text) : 0;
    const start = Date.now();
    let raf = 0;
    let last = 0;
    const tick = () => {
      const now = Date.now();
      const p = ms ? (now - start) / ms : 1;
      if (p >= 1) return setShown(text);
      if (now - last > 45) {
        last = now;
        setShown(decryptFrame(text, p, Math.random));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text]);
  return (
    <span class="fx-decrypt" data-text={text}>
      <span class="sr-only">{text}</span>
      <span aria-hidden="true">{shown}</span>
    </span>
  );
}

/** Лічильник: число доїжджає до нового значення, як на табло. */
export function Counter({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const at = useRef(value);
  useEffect(() => {
    const a = at.current;
    if (a === value) return;
    const ms = motionAllowed() ? countMs(a, value) : 0;
    const start = Date.now();
    let raf = 0;
    const tick = () => {
      const t = ms ? (Date.now() - start) / ms : 1;
      const v = t >= 1 ? value : countAt(a, value, t);
      at.current = v;
      setShown(v);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span class="num-tab">{shown}</span>;
}

/** Перехід блоками: новий екран відкривається з-під оливкових плиток. Лише CSS; торкання проходять крізь плитки. */
const TONES = ["#2F3820", "#36402A", "#4E5B31", "#2F3820", "#3E4A27", "#2F3820"];
export function Blocks() {
  return (
    <div class="fx-blocks" aria-hidden="true">
      {Array.from({ length: 40 }, (_, i) => (
        <span key={i} style={{ background: TONES[(i * 7) % TONES.length], animationDelay: `${(i % 5) * 40 + Math.floor(i / 5) * 26 + ((i * 37) % 5) * 10}ms` }} />
      ))}
    </div>
  );
}
