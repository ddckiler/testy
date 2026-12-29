import type { Metadata } from "next";
import localFont from "next/font/local";

import { BRAND } from "@/lib/brand";

import "./globals.css";

// Кожна сторінка читає базу ноутбука: збирати її заздалегідь (статично) не можна.
export const dynamic = "force-dynamic";

// Шрифти стилю А — файлами в програмі, без Google Fonts.
const display = localFont({ src: "../fonts/rubik-dirt.woff2", variable: "--font-rubik-dirt", display: "swap" });
const sans = localFont({
  src: [
    { path: "../fonts/plex-sans-400.woff2", weight: "400" },
    { path: "../fonts/plex-sans-500.woff2", weight: "500" },
    { path: "../fonts/plex-sans-600.woff2", weight: "600" },
    { path: "../fonts/plex-sans-700.woff2", weight: "700" },
  ],
  variable: "--font-plex-sans",
  display: "swap",
});
const mono = localFont({
  src: [
    { path: "../fonts/plex-mono-500.woff2", weight: "500" },
    { path: "../fonts/plex-mono-600.woff2", weight: "600" },
    { path: "../fonts/plex-mono-700.woff2", weight: "700" },
  ],
  variable: "--font-plex-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: BRAND,
  description: "Тести для класу з власної презентації, без інтернету",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="uk" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body className="min-h-screen font-sans text-ink antialiased">{children}</body>
    </html>
  );
}
