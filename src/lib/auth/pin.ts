import { randomInt } from "node:crypto";

/** PIN, який діти не вгадають з першого разу: без 0000, 1111, 1234, 4321. */
export function isTrivialPin(pin: string): boolean {
  if (/^(\d)\1{3}$/.test(pin)) return true;
  const d = [...pin].map(Number);
  const steps = d.slice(1).map((x, i) => x - d[i]);
  return steps.every((s) => s === 1) || steps.every((s) => s === -1);
}

/** 4 цифри. `rng` — для тестів; за замовчуванням криптографічний. */
export function generatePin(rng: () => number = () => randomInt(0, 10_000) / 10_000): string {
  for (;;) {
    const pin = String(Math.floor(rng() * 10_000)).padStart(4, "0");
    if (!isTrivialPin(pin)) return pin;
  }
}
