"use client";

import { useEffect, useRef, useState } from "react";

import { cipherOf, countAt, countMs, decryptFrame, decryptMs, motionAllowed } from "@/lib/fx";

/**
 * Текст, що розшифровується: на екранах очікування заголовок проступає з шифру.
 * Читачу екрана — одразу справжній текст; місце під заголовок тримає його ж невидима копія.
 */
export function Decrypt({ text }: { text: string }) {
  const [shown, setShown] = useState(() => cipherOf(text));
  useEffect(() => {
    const ms = motionAllowed() ? decryptMs(text) : 0;
    const start = performance.now();
    let raf = 0;
    let last = -Infinity;
    const tick = (now: number) => {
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
    <span className="fx-decrypt" data-text={text}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">{shown}</span>
    </span>
  );
}

/** Лічильник: число доїжджає до нового значення, як на табло. `from` — з чого рахувати першого разу. */
export function Counter({ value, from }: { value: number; from?: number }) {
  const [shown, setShown] = useState(from ?? value);
  const at = useRef(from ?? value);
  useEffect(() => {
    const a = at.current;
    if (a === value) return;
    const ms = motionAllowed() ? countMs(a, value) : 0;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = ms ? (now - start) / ms : 1;
      const v = t >= 1 ? value : countAt(a, value, t);
      at.current = v;
      setShown(v);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className="tabular-nums">{shown}</span>;
}
