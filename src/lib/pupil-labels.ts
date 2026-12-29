/** Однакові імена в класі розрізняємо номером: «Іваненко Олег (2)». Вибір іде за id. */
export function pupilLabels(pupils: { id: string; fullName: string }[]): { id: string; label: string }[] {
  const seen = new Map<string, number>();
  const totals = new Map<string, number>();
  for (const p of pupils) totals.set(p.fullName, (totals.get(p.fullName) ?? 0) + 1);
  return pupils.map((p) => {
    const n = (seen.get(p.fullName) ?? 0) + 1;
    seen.set(p.fullName, n);
    return { id: p.id, label: (totals.get(p.fullName) ?? 1) > 1 && n > 1 ? `${p.fullName} (${n})` : p.fullName };
  });
}
