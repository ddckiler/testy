/** Групи сусідніх слайдів для одного запиту до ШІ: не більше 5 слайдів і ~1800 знаків тексту. */
export function chunkSlides<T extends { text: string }>(slides: T[], maxChars = 1800, maxSlides = 5): T[][] {
  const chunks: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const s of slides) {
    if (current.length && (current.length >= maxSlides || size + s.text.length > maxChars)) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(s);
    size += s.text.length;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

/** Ділить `target` між групами пропорційно вагам (обсягу тексту); сума — рівно `target`. */
export function distribute(target: number, weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0);
  if (!weights.length) return [];
  if (total <= 0) return weights.map((_, i) => (i < target % weights.length ? 1 : 0) + Math.floor(target / weights.length));
  const raw = weights.map((w) => (w / total) * target);
  const out = raw.map(Math.floor);
  let rest = target - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (const { i } of order) {
    if (rest-- <= 0) break;
    out[i]++;
  }
  return out;
}
