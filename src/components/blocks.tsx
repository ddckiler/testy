/**
 * Перехід блоками: нове вікно відкривається з-під оливкових плиток, що гаснуть по діагоналі
 * від меню. Лише CSS — грає ще до того, як завантажиться JavaScript; клацання проходять крізь плитки.
 */
const COLS = 8;
const ROWS = 6;
const TONES = ["#2F3820", "#36402A", "#4E5B31", "#2F3820", "#3E4A27", "#2F3820"];

export function Blocks() {
  return (
    <div aria-hidden="true" className="fx-blocks" style={{ gridTemplateColumns: `repeat(${COLS}, 1fr)`, gridTemplateRows: `repeat(${ROWS}, 1fr)` }}>
      {Array.from({ length: COLS * ROWS }, (_, i) => {
        const col = i % COLS;
        const row = Math.floor(i / COLS);
        return <span key={i} style={{ background: TONES[(i * 7) % TONES.length], animationDelay: `${col * 38 + row * 22 + ((i * 37) % 5) * 12}ms` }} />;
      })}
    </div>
  );
}
