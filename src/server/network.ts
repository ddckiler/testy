import { networkInterfaces } from "node:os";

import QRCode from "qrcode";

import { hotspotState } from "./hotspot";

const PRIVATE = [/^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./];

/** Адреси ноутбука в локальній мережі (приватні IPv4), з яких учні відкривають тест. */
export function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal && PRIVATE.some((r) => r.test(a.address))) out.push(a.address);
  }
  // 192.168.* — найчастіше Wi-Fi роутера класу; йому першість.
  return out.sort((a, b) => Number(b.startsWith("192.168.")) - Number(a.startsWith("192.168.")));
}

export const pupilPort = () => Number(process.env.TESTY_PUPIL_PORT ?? 8080);

/** Адреси сторінки учня; коли ноутбук сам роздає Wi-Fi — спершу адреса в його мережі. */
export function pupilUrls(): string[] {
  const port = pupilPort();
  const hs = hotspotState();
  const prefer = hs.status !== "off" ? hs.ip : null;
  const ips = lanAddresses();
  const ordered = prefer && ips.includes(prefer) ? [prefer, ...ips.filter((ip) => ip !== prefer)] : ips;
  return ordered.map((ip) => `http://${ip}${port === 80 ? "" : `:${port}`}/`);
}

/** QR для входу в Wi-Fi: телефон підключається, навівши камеру. */
export async function wifiQr(ssid: string, password: string): Promise<string> {
  const esc = (v: string) => v.replace(/([\\;,:"])/g, "\\$1");
  return QRCode.toString(`WIFI:T:${password ? "WPA" : "nopass"};S:${esc(ssid)};P:${esc(password)};;`, { type: "svg", margin: 1 });
}
