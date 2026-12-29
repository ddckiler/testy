import { spawn, type ChildProcess } from "node:child_process";
import { randomInt } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { dataDir } from "./paths";

/**
 * Ноутбук сам роздає Wi-Fi для малої групи.
 *
 * Windows: Wi-Fi Direct у режимі звичайної точки доступу (WinRT
 * `WiFiDirectAdvertisementPublisher` з LegacySettings, як у прикладі Microsoft
 * WiFiDirectLegacyAP). На відміну від «Мобільного хот-спота», не потребує
 * інтернету й прав адміністратора. Телефонів — до ~8, тож для всього класу —
 * роутер. Скрипт PowerShell — звичайний файл у теці даних (не закодована
 * команда: на таку реагують антивіруси); живе, доки живе сервер учителя, і сам
 * зупиняє точку, коли батьківського процесу не стало.
 */

export type HotspotConfig = { ssid: string; password: string };
export type HotspotState =
  | { status: "off"; error?: string }
  | { status: "starting" | "on"; ssid: string; password: string; ip: string | null; clients: number; since: string };

export const HOTSPOT_SSID = /^[A-Za-z0-9_-]{1,32}$/;
export const HOTSPOT_PASSWORD = /^[A-Za-z0-9]{8,63}$/;

/** Назва й пароль, які легко прочитати з дошки: без 0/O, 1/l/I. */
export function newHotspotConfig(rng: (n: number) => number = randomInt): HotspotConfig {
  const pick = (alphabet: string, n: number) => Array.from({ length: n }, () => alphabet[rng(alphabet.length)]).join("");
  return { ssid: `Klas-${pick("23456789", 4)}`, password: pick("abcdefghjkmnpqrstuvwxyz23456789", 10) };
}

export function checkHotspotConfig(config: HotspotConfig): void {
  if (!HOTSPOT_SSID.test(config.ssid) || !HOTSPOT_PASSWORD.test(config.password)) throw new Error("Назва мережі — латиниця й цифри до 32 знаків, пароль — від 8 латинських літер і цифр.");
}

/** Скрипт PowerShell: точка доступу, прийом телефонів і рядки JSON про стан у stdout. Назва, пароль і процес-батько — параметрами. */
export function hotspotScript(): string {
  return `param([string]$Ssid, [string]$Password, [int]$ParentPid)
$ErrorActionPreference = 'Stop'
function Say($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)); [Console]::Out.Flush() }
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Devices.WiFiDirect.WiFiDirectAdvertisementPublisher, Windows.Devices.WiFiDirect, ContentType = WindowsRuntime]
  $null = [Windows.Devices.WiFiDirect.WiFiDirectConnectionListener, Windows.Devices.WiFiDirect, ContentType = WindowsRuntime]
  $null = [Windows.Devices.WiFiDirect.WiFiDirectDevice, Windows.Devices.WiFiDirect, ContentType = WindowsRuntime]
  $null = [Windows.Security.Credentials.PasswordCredential, Windows.Security.Credentials, ContentType = WindowsRuntime]
  $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
  function Await($op, $type) { $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $null = $t.Wait(15000); $t.Result }

  $publisher = New-Object Windows.Devices.WiFiDirect.WiFiDirectAdvertisementPublisher
  $legacy = $publisher.Advertisement.LegacySettings
  $legacy.IsEnabled = $true
  $legacy.Ssid = $Ssid
  $cred = New-Object Windows.Security.Credentials.PasswordCredential
  $cred.Password = $Password
  $legacy.Passphrase = $cred
  $publisher.Advertisement.IsAutonomousGroupOwnerEnabled = $true
  $listener = New-Object Windows.Devices.WiFiDirect.WiFiDirectConnectionListener
  $devices = New-Object System.Collections.ArrayList
  # Windows PowerShell 5.1 не підписується на події WinRT (Register-ObjectEvent: «cannot subscribe
  # to Windows RT events», перевірено на Windows 11). Події приймає C#-клас і кладе в
  # чергу, а цикл нижче її забирає; стан точки ще й опитуємо напряму.
  Add-Type -TypeDefinition @"
using System.Collections.Concurrent;
public static class TestyHotspotEvents {
  public static readonly ConcurrentQueue<object> Requests = new ConcurrentQueue<object>();
  public static readonly ConcurrentQueue<object> Statuses = new ConcurrentQueue<object>();
  public static void OnRequest(object sender, object args) { Requests.Enqueue(args); }
  public static void OnStatus(object sender, object args) { Statuses.Enqueue(args); }
}
"@
  function Subscribe($target, $name, $method) {
    $info = $target.GetType().GetEvent($name)
    $handler = [Delegate]::CreateDelegate($info.EventHandlerType, [TestyHotspotEvents].GetMethod($method))
    try { $null = $target."add_$name"($handler) } catch { $info.AddEventHandler($target, $handler) }
  }
  try { Subscribe $listener 'ConnectionRequested' 'OnRequest' } catch { Say @{ event = 'warning'; message = 'conn: ' + $_.Exception.Message } }
  try { Subscribe $publisher 'StatusChanged' 'OnStatus' } catch { Say @{ event = 'warning'; message = 'status: ' + $_.Exception.Message } }
  $publisher.Start()
} catch {
  Say @{ event = 'error'; message = $_.Exception.Message }
  exit 1
}
$ip = $null
$last = $null
$tick = 0
while ($true) {
  Start-Sleep -Milliseconds 1000
  $req = $null
  while ([TestyHotspotEvents]::Requests.TryDequeue([ref]$req)) {
    try {
      $r = $req.GetConnectionRequest()
      $dev = Await ([Windows.Devices.WiFiDirect.WiFiDirectDevice]::FromIdAsync($r.DeviceInformation.Id)) ([Windows.Devices.WiFiDirect.WiFiDirectDevice])
      if ($dev) { $null = $devices.Add($dev) }
    } catch { Say @{ event = 'client-failed'; message = $_.Exception.Message } }
  }
  $ev = $null
  while ([TestyHotspotEvents]::Statuses.TryDequeue([ref]$ev)) {
    $st = [string]$ev.Status
    Say @{ event = 'status'; status = $st; error = [string]$ev.Error }
    if ($st -eq 'Aborted') { exit 2 }
  }
  $now = [string]$publisher.Status
  if ($now -ne $last) {
    $last = $now
    Say @{ event = 'status'; status = $now }
    if ($now -eq 'Aborted') { exit 2 }
  }
  $tick++
  if (-not $ip -or ($tick % 10) -eq 0) {
    $a = Get-NetAdapter -IncludeHidden -ErrorAction SilentlyContinue | Where-Object { $_.InterfaceDescription -like '*Wi-Fi Direct*' -and $_.Status -eq 'Up' }
    $found = $null
    if ($a) { $found = (Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $a.ifIndex -ErrorAction SilentlyContinue | Select-Object -First 1).IPAddress }
    $alive = @($devices | Where-Object { [string]$_.ConnectionStatus -eq 'Connected' }).Count
    if ($found -ne $ip -or ($tick % 10) -eq 0) { $ip = $found; Say @{ event = 'net'; ip = $ip; clients = $alive } }
  }
  if (-not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
}
$publisher.Stop()
`;
}

type Spawn = (cmd: string, args: string[]) => ChildProcess;
type Holder = { child?: ChildProcess; state: HotspotState };

// Один на процес сервера; globalThis — щоб гаряче перезавантаження в розробці не губило запущену точку.
const holder: Holder = ((globalThis as { __testyHotspot?: Holder }).__testyHotspot ??= { state: { status: "off" } });

export const hotspotSupported = (platform = process.platform) => platform === "win32";

export function hotspotState(): HotspotState {
  return holder.state;
}

/** Обробляє рядок JSON від скрипта. Чисте — для тестів. */
export function applyHotspotLine(state: HotspotState, line: string): HotspotState {
  let msg: { event?: string; status?: string; error?: string; message?: string; ip?: string | null; clients?: number };
  try {
    msg = JSON.parse(line);
  } catch {
    return state;
  }
  if (msg.event === "error") return { status: "off", error: friendlyError(msg.message ?? "") };
  if (state.status === "off") return state;
  if (msg.event === "status" && msg.status === "Started") return { ...state, status: "on" };
  if (msg.event === "status" && msg.status === "Aborted") return { status: "off", error: friendlyError(msg.error ?? "") };
  if (msg.event === "net") return { ...state, ip: msg.ip ?? null, clients: msg.clients ?? state.clients };
  return state;
}

function friendlyError(raw: string): string {
  if (/RadioNotAvailable|radio|0x8007139F/i.test(raw)) return "Wi-Fi ноутбука вимкнено. Увімкніть Wi-Fi (не режим «У літаку») і спробуйте ще раз.";
  if (/ResourceInUse|0x800710DF|NotSupported/i.test(raw)) return "Wi-Fi ноутбука не вміє роздавати мережу так. Для класу потрібен роутер.";
  return `Не вдалося роздати Wi-Fi${raw ? `: ${raw}` : ""}. Для класу потрібен роутер.`;
}

/** Аргументи PowerShell: скрипт файлом і параметри (назва й пароль перевірені — лише латиниця й цифри). */
export function hotspotArgs(file: string, config: HotspotConfig, parentPid: number): string[] {
  checkHotspotConfig(config);
  return ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file, "-Ssid", config.ssid, "-Password", config.password, "-ParentPid", String(parentPid)];
}

export function startHotspot(config: HotspotConfig, run: Spawn = (cmd, args) => spawn(cmd, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }), dir = dataDir()): HotspotState {
  if (holder.child && holder.state.status !== "off") return holder.state;
  const file = join(dir, "hotspot.ps1");
  const args = hotspotArgs(file, config, process.pid);
  mkdirSync(dir, { recursive: true });
  // BOM — щоб Windows PowerShell 5.1 прочитав файл як UTF-8; рядки — як у Windows.
  writeFileSync(file, "﻿" + hotspotScript().replace(/\n/g, "\r\n"));
  const child = run("powershell.exe", args);
  holder.child = child;
  holder.state = { status: "starting", ssid: config.ssid, password: config.password, ip: null, clients: 0, since: new Date().toISOString() };
  let buf = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    buf += chunk.toString("utf8");
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      // Попередження й збої з телефонами — у журнал («Зберегти журнали»).
      if (line && /"event":"(warning|client-failed|error)"/.test(line)) console.warn(`hotspot: ${line}`);
      if (line && holder.child === child) holder.state = applyHotspotLine(holder.state, line);
    }
  });
  child.on("error", (err) => {
    if (holder.child === child) holder.state = { status: "off", error: friendlyError(err.message) };
  });
  child.on("exit", () => {
    if (holder.child !== child) return;
    holder.child = undefined;
    if (holder.state.status !== "off") holder.state = { status: "off", error: holder.state.status === "starting" ? "Точка доступу не запустилась. Для класу потрібен роутер." : undefined };
  });
  return holder.state;
}

export function stopHotspot(): HotspotState {
  const child = holder.child;
  holder.child = undefined;
  holder.state = { status: "off" };
  child?.kill();
  return holder.state;
}
