/** Next викликає register() один раз під час старту сервера. Код для Node — окремим файлом (так радить документація Next 16). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./instrumentation-node");
}
