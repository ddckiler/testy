import type { Level } from "@/lib/questions/levels";

import { seededRng, shuffle } from "./rng";

/**
 * `fact` — ключ факту (factKeys): два питання з однаковим ключем в один тест не потрапляють.
 * `near` — питання, схожі змістом (nearDuplicates): з жодним з них це питання в тест не потрапляє.
 */
export type BankQ = { part?: number; id: string; type: "choice" | "written"; level: Level; fact?: string; near?: string[] };
/** `order` — перестановка [правильна, ...неправильні]: на позиції p стоїть варіант order[p]; 0 — правильний. */
export type VariantItem = { questionId: string; order?: number[] };
export type VariantNeed = { choice: [number, number, number]; written: number };

/**
 * Свій тест кожному учню. Для кожного рівня беремо найменш використані
 * в цій сесії питання (рівні між собою — випадково), тож банк розходиться
 * рівномірно, а у двох учнів збігається мало питань. Спершу письмові, далі з
 * варіантами, і жодних двох питань про той самий факт чи схожих змістом: варіанти
 * одного підказали б відповідь на інше. Якщо на рівні питань бракує, беремо з
 * найближчого рівня. Якщо різних за змістом питань усе одно замало — варіант
 * коротший: повторів для заповнення нестачі не додаємо.
 * Порядок питань і варіантів — випадковий.
 * `usage` оновлюється: передавайте ту саму мапу для всіх учнів сесії.
 */
export function buildVariant(bank: BankQ[], need: VariantNeed, seed: string, usage: Map<string, number>): VariantItem[] {
  const rng = seededRng(seed);
  const taken = new Set<string>();
  const facts = new Set<string>();
  const leastUsed = (pool: BankQ[]) => shuffle([...pool], rng).sort((a, b) => (usage.get(a.id) ?? 0) - (usage.get(b.id) ?? 0));
  const fresh = (q: BankQ) => !taken.has(q.id) && !(q.fact && facts.has(q.fact)) && !q.near?.some((id) => taken.has(id));
  /** Бере до `count` питань, що не повторюють уже вибрані; повертає нестачу. */
  const take = (pool: BankQ[], count: number, into: BankQ[]) => {
    for (const q of pool) {
      if (count === 0) return 0;
      if (!fresh(q)) continue;
      taken.add(q.id);
      if (q.fact) facts.add(q.fact);
      into.push(q);
      count--;
    }
    return count;
  };

  const written: BankQ[] = [];
  const picked: BankQ[] = [];
  const remaining = [...need.choice];
  const parts = new Map<number, BankQ[]>();
  for (const q of bank) {
    if (!q.part) continue;
    const group = parts.get(q.part) ?? [];
    group.push(q);
    parts.set(q.part, group);
  }
  // Спершу представити кожен вихідний тест. Менші банки мають менше замін.
  for (const group of [...parts.values()].sort((a, b) => a.length - b.length)) {
    const candidates = leastUsed(group).filter(fresh);
    const q = candidates.find((q) => q.type === "choice" && remaining[q.level - 1] > 0)
      ?? candidates.find((q) => q.type === "written" && written.length < need.written)
      ?? candidates.find((q) => q.type === "choice" && remaining.some((n) => n > 0));
    if (!q) continue;
    if (q.type === "written") take([q], 1, written);
    else {
      take([q], 1, picked);
      const slot = remaining[q.level - 1] ? q.level - 1 : remaining.findIndex((n) => n > 0);
      remaining[slot]--;
    }
  }
  take(leastUsed(bank.filter((q) => q.type === "written")), need.written - written.length, written);
  const choice = bank.filter((q) => q.type === "choice");
  const deficit: { level: Level; count: number }[] = [];
  ([1, 2, 3] as Level[]).forEach((level, i) => {
    const left = take(leastUsed(choice.filter((q) => q.level === level)), remaining[i], picked);
    if (left > 0) deficit.push({ level, count: left });
  });
  for (const { level, count } of deficit) {
    const rest = leastUsed(choice.filter((q) => !taken.has(q.id))).sort((a, b) => Math.abs(a.level - level) - Math.abs(b.level - level));
    take(rest, count, picked);
  }

  for (const q of [...picked, ...written]) usage.set(q.id, (usage.get(q.id) ?? 0) + 1);
  return [
    ...shuffle(picked, rng).map((q) => ({ questionId: q.id, order: shuffle([0, 1, 2, 3], rng) })),
    ...shuffle(written, rng).map((q) => ({ questionId: q.id })),
  ];
}
