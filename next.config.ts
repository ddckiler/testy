import type { NextConfig } from "next";

// Вчительська частина відкривається лише на самому ноутбуці (127.0.0.1), але
// базові заголовки однаково ставимо: сторінку не можна вкласти в чужу.
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
];

const nextConfig: NextConfig = {
  // Electron запускає .next/standalone окремим Node-процесом.
  output: "standalone",
  devIndicators: false,
  // Картинок не оптимізуємо (їх майже немає): так у збірку не їде sharp з нативними модулями під одну платформу.
  images: { unoptimized: true },
  poweredByHeader: false,
  // Документи, зразки і дані розробки в збірку не потрібні.
  outputFileTracingExcludes: { "*": ["./docs/**", "./tests/**", "./data/**", "./.claude/**"] },
  // Презентація до 50 МБ + слайди й банки у комплекті для перенесення.
  experimental: { agentUpgrade: false, serverActions: { bodySizeLimit: "60mb" } },
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
