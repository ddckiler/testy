import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["tests/unit/**/*.test.ts", "src/**/*.test.ts"],
    exclude: ["**/node_modules/**"],
    // Тести ніколи не ходять до моделі: лише записані зразки або фальшивий клієнт.
    env: { TESTY_LLM: "replay", NEXT_TELEMETRY_DISABLED: "1" },
  },
});
