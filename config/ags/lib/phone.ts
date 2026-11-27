import GLib from "gi://GLib"
import { readFile, writeFile } from "ags/file"
import { execAsync } from "ags/process"

const LAST_PHONE_FILE = `${GLib.get_home_dir()}/.config/custom-os/last-phone.json`

export function loadLastPhoneTarget(): string {
  try {
    const parsed = JSON.parse(readFile(LAST_PHONE_FILE))
    return typeof parsed?.lastWifiTarget === "string" ? parsed.lastWifiTarget : ""
  } catch {
    return ""
  }
}

export function saveLastPhoneTarget(target: string): void {
  const clean = target.trim()
  if (!clean || !clean.includes(":")) return
  try {
    GLib.mkdir_with_parents(`${GLib.get_home_dir()}/.config/custom-os`, 0o755)
    writeFile(LAST_PHONE_FILE, JSON.stringify({ lastWifiTarget: clean }, null, 2))
  } catch {
    // ignorieren
  }
}

export async function autoReconnectLastPhone(): Promise<void> {
  // 1. KDE Connect Daemon im Hintergrund sicherstellen (verbindet gekoppelte Geräte automatisch)
  execAsync([
    "bash",
    "-c",
    "command -v kdeconnectd >/dev/null && (pgrep -x kdeconnectd >/dev/null || nohup kdeconnectd >/dev/null 2>&1 &); command -v kdeconnect-cli >/dev/null && kdeconnect-cli --refresh >/dev/null 2>&1 || true",
  ]).catch(() => {})

  // 2. Letztes bekanntes WLAN-ADB-Gerät automatisch wieder verbinden
  const lastTarget = loadLastPhoneTarget()
  if (lastTarget) {
    await execAsync(["timeout", "4", "adb", "connect", lastTarget]).catch(() => {})
  }
}

export interface PhoneStatus {
  connected: boolean
  serial: string
  model: string
  transport: "usb" | "wifi" | "kdeconnect" | "none"
  screenRunning: boolean
  kdeConnectId: string
  message?: string
}

export async function fetchPhoneStatus(): Promise<PhoneStatus> {
  const screenRunning = await execAsync(["bash", "-c", "pgrep -x scrcpy >/dev/null && echo yes || echo no"])
    .then((o) => o.trim() === "yes")
    .catch(() => false)

  const kdeConnectId = await execAsync([
    "bash",
    "-c",
    "command -v kdeconnect-cli >/dev/null && kdeconnect-cli -a --id-only 2>/dev/null | head -n 1 || true",
  ])
    .then((o) => o.trim())
    .catch(() => "")

  try {
    const adbOut = await execAsync(["adb", "devices", "-l"])
    const lines = adbOut
      .split("\n")
      .slice(1)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("*"))

    for (const line of lines) {
      const parts = line.split(/\s+/)
      const serial = parts[0]
      const state = parts[1]
      if (!serial) continue

      if (state === "unauthorized") {
        return {
          connected: false,
          serial,
          model: "Autorisierung auf Handy bestätigen",
          transport: serial.includes(":") ? "wifi" : "usb",
          screenRunning,
          kdeConnectId,
          message: "USB-Debugging-Dialog auf dem Handy erlauben",
        }
      }

      if (state === "device") {
        const modelMatch = line.match(/model:(\S+)/)
        const model = modelMatch ? modelMatch[1].replace(/_/g, " ") : serial
        const isWifi = serial.includes(":")
        if (isWifi) saveLastPhoneTarget(serial)
        return {
          connected: true,
          serial,
          model,
          transport: isWifi ? "wifi" : "usb",
          screenRunning,
          kdeConnectId,
        }
      }
    }
  } catch {
    // adb noch nicht installiert oder Server gestoppt
  }

  if (kdeConnectId) {
    const name = await execAsync([
      "bash",
      "-c",
      "kdeconnect-cli -a --name-only 2>/dev/null | head -n 1 || echo Android",
    ])
      .then((o) => o.trim())
      .catch(() => "Android")
    return {
      connected: true,
      serial: "",
      model: name || "Android",
      transport: "kdeconnect",
      screenRunning,
      kdeConnectId,
    }
  }

  return {
    connected: false,
    serial: "",
    model: "",
    transport: "none",
    screenRunning,
    kdeConnectId: "",
  }
}

export async function togglePhoneScreen(serial?: string): Promise<void> {
  const running = await execAsync(["bash", "-c", "pgrep -x scrcpy >/dev/null && echo yes || echo no"])
    .then((o) => o.trim() === "yes")
    .catch(() => false)

  if (running) {
    await execAsync(["pkill", "-x", "scrcpy"]).catch(() => {})
    return
  }

  const serialArg = serial ? `-s ${JSON.stringify(serial)}` : ""
  await execAsync([
    "bash",
    "-c",
    `nohup scrcpy ${serialArg} --stay-awake --window-title "Android Screen" >/dev/null 2>&1 &`,
  ])
}

export async function openPhoneStorage(kdeConnectId?: string): Promise<void> {
  // 1. Prüfen ob das Handy per USB-MTP in GVFS gemountet ist
  const mtpUri = await execAsync([
    "bash",
    "-c",
    "gio mount -l 2>/dev/null | grep -oE 'mtp://[^ ]+' | head -n 1 || true",
  ])
    .then((o) => o.trim())
    .catch(() => "")

  if (mtpUri) {
    await execAsync(["bash", "-c", `nohup nautilus ${JSON.stringify(mtpUri)} >/dev/null 2>&1 &`])
    return
  }

  // 2. Falls KDE Connect aktiv ist, kabellosen Speicher-Mount öffnen
  if (kdeConnectId) {
    const mountPath = await execAsync([
      "bash",
      "-c",
      `find /run/user/$(id -u) -maxdepth 3 -path "*${kdeConnectId}*" -type d 2>/dev/null | head -n 1 || true`,
    ])
      .then((o) => o.trim())
      .catch(() => "")

    if (mountPath) {
      await execAsync(["bash", "-c", `nohup nautilus ${JSON.stringify(mountPath)} >/dev/null 2>&1 &`])
      return
    }
  }

  // 3. Fallback: Nautilus-Geräteübersicht öffnen (zeigt MTP-Gerät in der Seitenleiste)
  await execAsync(["bash", "-c", "nohup nautilus computer:/// >/dev/null 2>&1 &"])
}

export async function connectPhoneWifi(address: string): Promise<string> {
  const target = address.trim()
  if (!target) throw new Error("Bitte IP:Port angeben (z. B. 192.168.0.50:5555)")
  const finalTarget = target.includes(":") ? target : `${target}:5555`
  const out = await execAsync(["adb", "connect", finalTarget])
  if (out.toLowerCase().includes("connected")) {
    saveLastPhoneTarget(finalTarget)
  }
  return out.trim()
}

export async function switchUsbToWifi(serial: string): Promise<string> {
  const ipOut = await execAsync([
    "bash",
    "-c",
    `adb -s ${JSON.stringify(serial)} shell ip route 2>/dev/null | awk '/wlan0/ {print $NF; exit}'`,
  ])
  const ip = ipOut.trim()
  if (!ip) {
    throw new Error("WLAN-IP des Handys nicht gefunden (WLAN auf dem Handy aktiv?)")
  }
  await execAsync(["adb", "-s", serial, "tcpip", "5555"])
  const target = `${ip}:5555`
  const res = await execAsync(["adb", "connect", target])
  if (res.toLowerCase().includes("connected")) {
    saveLastPhoneTarget(target)
  }
  return res.trim()
}

export function openKdeConnect(): void {
  execAsync(["bash", "-c", "nohup kdeconnect-app >/dev/null 2>&1 &"]).catch(() => {})
}
