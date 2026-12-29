import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { ChildProcess } from "node:child_process";
import { describe, expect, test } from "vitest";

import { applyHotspotLine, HOTSPOT_PASSWORD, HOTSPOT_SSID, hotspotArgs, hotspotScript, hotspotState, hotspotSupported, newHotspotConfig, startHotspot, stopHotspot, type HotspotState } from "@/server/hotspot";

function fakeChild() {
  const child = new EventEmitter() as ChildProcess & { killed: boolean };
  const stdout = new PassThrough();
  Object.assign(child, { stdout, stderr: new PassThrough(), killed: false, kill: () => ((child.killed = true), child.emit("exit", 0), true) });
  return { child, say: (o: object) => stdout.write(JSON.stringify(o) + "\n") };
}
const tick = () => new Promise((r) => setImmediate(r));

describe("laptop Wi-Fi for a small group", () => {
  test("name and password are easy to read from the board", () => {
    let i = 0;
    const c = newHotspotConfig((n) => i++ % n);
    expect(c.ssid).toMatch(/^Klas-[2-9]{4}$/);
    expect(c.password).toMatch(/^[a-z2-9]{10}$/);
    expect(c.password).not.toMatch(/[01ilo]/);
    expect(HOTSPOT_SSID.test(c.ssid) && HOTSPOT_PASSWORD.test(c.password)).toBe(true);
  });

  test("the script is a file with parameters (not an encoded command) and stops with its parent", () => {
    const s = hotspotScript();
    expect(s.startsWith("param([string]$Ssid, [string]$Password, [int]$ParentPid)")).toBe(true);
    expect(s).toContain("$legacy.Ssid = $Ssid");
    expect(s).toContain("$cred.Password = $Password");
    expect(s).toContain("Get-Process -Id $ParentPid");
    expect(s).toContain("IAsyncOperation`1");
    // Windows PowerShell 5.1 не підписується на події WinRT (перевірено на Windows 11) — події через C#-чергу, стан — опитуванням.
    expect(s).not.toMatch(/Register-ObjectEvent -InputObject/);
    expect(s).toContain("[TestyHotspotEvents]::Requests.TryDequeue");
    expect(s).toContain("$publisher.Status");
    expect(hotspotArgs("C:\\ProgramData\\Testy\\hotspot.ps1", { ssid: "Klas-2345", password: "abcd2345ef" }, 4242)).toEqual([
      "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", "C:\\ProgramData\\Testy\\hotspot.ps1", "-Ssid", "Klas-2345", "-Password", "abcd2345ef", "-ParentPid", "4242",
    ]);
    expect(() => hotspotArgs("x.ps1", { ssid: "Klas'; Remove-Item C:\\", password: "abcd2345ef" }, 1)).toThrow();
    expect(() => hotspotArgs("x.ps1", { ssid: "Klas", password: "short" }, 1)).toThrow();
  });

  test("state follows what the script reports", () => {
    const starting: HotspotState = { status: "starting", ssid: "Klas-2345", password: "abcd2345ef", ip: null, clients: 0, since: "2026-10-19T08:00:00Z" };
    const on = applyHotspotLine(starting, '{"event":"status","status":"Started","error":"Success"}');
    expect(on.status).toBe("on");
    expect(applyHotspotLine(on, '{"event":"net","ip":"192.168.137.1","clients":3}')).toMatchObject({ ip: "192.168.137.1", clients: 3 });
    expect(applyHotspotLine(on, "не json")).toBe(on);
    expect(applyHotspotLine(on, '{"event":"status","status":"Aborted","error":"RadioNotAvailable"}')).toEqual({ status: "off", error: expect.stringMatching(/Увімкніть Wi-Fi/) });
    expect(applyHotspotLine(starting, '{"event":"error","message":"0x800710DF"}')).toEqual({ status: "off", error: expect.stringMatching(/роутер/) });
  });

  test("start, report, stop — one PowerShell process at a time", async () => {
    const { child, say } = fakeChild();
    const calls: string[][] = [];
    const run = (cmd: string, args: string[]) => (calls.push([cmd, ...args]), child);
    const dir = mkdtempSync(join(tmpdir(), "testy-hs-"));
    expect(startHotspot({ ssid: "Klas-2345", password: "abcd2345ef" }, run, dir).status).toBe("starting");
    expect(calls[0].slice(0, 2)).toEqual(["powershell.exe", "-NoProfile"]);
    expect(calls[0]).toContain(join(dir, "hotspot.ps1"));
    const file = readFileSync(join(dir, "hotspot.ps1"), "utf8");
    expect(file.startsWith("\ufeffparam(")).toBe(true);
    expect(file).toContain("\r\n");
    expect(startHotspot({ ssid: "Klas-9999", password: "abcd2345ef" }, run, dir).status).toBe("starting");
    expect(calls).toHaveLength(1);
    say({ event: "status", status: "Started", error: "Success" });
    say({ event: "net", ip: "192.168.137.1", clients: 0 });
    await tick();
    expect(hotspotState()).toMatchObject({ status: "on", ssid: "Klas-2345", ip: "192.168.137.1" });
    stopHotspot();
    expect(child.killed).toBe(true);
    expect(hotspotState()).toEqual({ status: "off" });
  });

  test("only Windows can do it", () => {
    expect(hotspotSupported("win32")).toBe(true);
    expect(hotspotSupported("darwin")).toBe(false);
  });
});
