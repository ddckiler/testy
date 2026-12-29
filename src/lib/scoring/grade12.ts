/**
 * 12-бальна шкала. Таблиця — нижні межі відсотка для оцінок 1…12.
 * За замовчуванням рівні смуги по 8⅓%; вчитель може задати свою.
 */
export const DEFAULT_GRADE_TABLE: readonly number[] = Array.from({ length: 12 }, (_, i) => (i * 100) / 12);

export function toGrade12(points: number, max: number, table: readonly number[] = DEFAULT_GRADE_TABLE): number {
  if (!(max > 0)) return 1;
  const pct = (Math.max(0, Math.min(points, max)) / max) * 100;
  let grade = 1;
  for (let g = 1; g <= 12; g++) if (pct + 1e-9 >= table[g - 1]) grade = g;
  return grade;
}

export function isValidGradeTable(table: readonly number[]): boolean {
  return table.length === 12 && table[0] === 0 && table.every((v, i) => v >= 0 && v <= 100 && (i === 0 || v > table[i - 1]));
}
