// Збирає сторінку учня в dist/pupil: ES2017 (Safari 15), без мап і без звернень назовні.
import { build } from "esbuild";
import { cpSync, mkdirSync, readdirSync } from "node:fs";

mkdirSync("dist/pupil/fonts", { recursive: true });
await build({
  entryPoints: ["src/pupil/app/main.tsx"],
  bundle: true,
  minify: true,
  target: ["es2017", "safari15", "chrome80"],
  jsx: "automatic",
  jsxImportSource: "preact",
  outfile: "dist/pupil/app.js",
  legalComments: "none",
  logLevel: "warning",
});
cpSync("src/pupil/static", "dist/pupil", { recursive: true });
// Шрифти стилю А — свої файли, без Google Fonts.
for (const f of readdirSync("src/fonts")) if (f.endsWith(".woff2")) cpSync(`src/fonts/${f}`, `dist/pupil/fonts/${f}`);
console.log("pupil page → dist/pupil");
