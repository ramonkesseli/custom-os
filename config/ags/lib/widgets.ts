import GLib from "gi://GLib"
import { createState } from "ags"
import { readFile, writeFile } from "ags/file"
import { execAsync } from "ags/process"
import { loadConfig } from "./config"

export type WidgetKey = "clock" | "calendar" | "gmail" | "devices" | "notes"
export type WidgetSide = "left" | "right"

export interface DesktopWidgetsState {
  clock: boolean
  calendar: boolean
  gmail: boolean
  devices: boolean
  notes: boolean
  sides: Record<WidgetKey, WidgetSide>
}

export interface CalendarEvent {
  title: string
  when: string
}

export interface GmailItem {
  subject: string
  from: string
  unread: boolean
}

export interface GmailResult {
  configured: boolean
  unreadCount: number
  messages: GmailItem[]
  error?: string
}

export interface CalendarResult {
  configured: boolean
  events: CalendarEvent[]
  error?: string
}

export interface DeviceBattery {
  name: string
  percent: number
  charging: boolean
  icon: string
}

export interface QuickNoteItem {
  id: string
  text: string
  done: boolean
}

const WIDGETS_FILE = `${GLib.get_home_dir()}/.config/custom-os/widgets.json`
const NOTES_FILE = `${GLib.get_home_dir()}/.config/custom-os/notes.txt`
const NOTES_JSON_FILE = `${GLib.get_home_dir()}/.config/custom-os/notes.json`
const CACHE_DIR = `${GLib.get_home_dir()}/.cache/custom-os`
const CAL_CACHE_FILE = `${CACHE_DIR}/calendar.json`
const GMAIL_CACHE_FILE = `${CACHE_DIR}/gmail.json`

const DEFAULT_SIDES: Record<WidgetKey, WidgetSide> = {
  clock: "left",
  devices: "left",
  notes: "left",
  calendar: "right",
  gmail: "right",
}

const DEFAULT_WIDGETS: DesktopWidgetsState = {
  clock: true,
  calendar: true,
  gmail: true,
  devices: true,
  notes: false,
  sides: { ...DEFAULT_SIDES },
}

function loadWidgetsState(): DesktopWidgetsState {
  try {
    const parsed = JSON.parse(readFile(WIDGETS_FILE))
    return {
      ...DEFAULT_WIDGETS,
      ...parsed,
      sides: { ...DEFAULT_SIDES, ...(parsed.sides ?? {}) },
    }
  } catch {
    return { ...DEFAULT_WIDGETS, sides: { ...DEFAULT_SIDES } }
  }
}

function persistWidgetsState(next: DesktopWidgetsState): void {
  try {
    GLib.mkdir_with_parents(`${GLib.get_home_dir()}/.config/custom-os`, 0o755)
    writeFile(WIDGETS_FILE, JSON.stringify(next, null, 2))
  } catch {
    // ignorieren
  }
}

export const [widgetsState, setWidgetsState] = createState<DesktopWidgetsState>(loadWidgetsState())

export function toggleWidget(key: WidgetKey): void {
  const cur = widgetsState.get()
  const next: DesktopWidgetsState = {
    ...cur,
    [key]: !cur[key],
  }
  setWidgetsState(next)
  persistWidgetsState(next)
}

export function toggleWidgetSide(key: WidgetKey): void {
  const cur = widgetsState.get()
  const nextSide: WidgetSide = cur.sides[key] === "left" ? "right" : "left"
  const next: DesktopWidgetsState = {
    ...cur,
    sides: { ...cur.sides, [key]: nextSide },
  }
  setWidgetsState(next)
  persistWidgetsState(next)
}

export function loadQuickNoteItems(): QuickNoteItem[] {
  try {
    const parsed = JSON.parse(readFile(NOTES_JSON_FILE))
    if (Array.isArray(parsed)) {
      return parsed.filter((x) => x && typeof x.text === "string").map((x, idx) => ({
        id: String(x.id ?? idx),
        text: String(x.text),
        done: Boolean(x.done),
      }))
    }
  } catch {
    // Fallback: alte notes.txt einmalig migrieren
    try {
      const legacy = readFile(NOTES_FILE).trim()
      if (legacy) {
        const items = legacy
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((text, idx) => ({ id: `${Date.now()}-${idx}`, text, done: false }))
        saveQuickNoteItems(items)
        return items
      }
    } catch {
      // ignorieren
    }
  }
  return []
}

export function saveQuickNoteItems(items: QuickNoteItem[]): void {
  try {
    GLib.mkdir_with_parents(`${GLib.get_home_dir()}/.config/custom-os`, 0o755)
    writeFile(NOTES_JSON_FILE, JSON.stringify(items, null, 2))
  } catch {
    // ignorieren
  }
}

export function loadCachedCalendar(): CalendarResult {
  const configured = Boolean(loadConfig().google.calendarIcalUrl.trim())
  if (!configured) return { configured: false, events: [] }
  try {
    const parsed = JSON.parse(readFile(CAL_CACHE_FILE))
    return { configured: true, events: Array.isArray(parsed.events) ? parsed.events : [] }
  } catch {
    return { configured: true, events: [] }
  }
}

function saveCachedCalendar(res: CalendarResult): void {
  try {
    GLib.mkdir_with_parents(CACHE_DIR, 0o755)
    writeFile(CAL_CACHE_FILE, JSON.stringify({ events: res.events }))
  } catch {
    // ignorieren
  }
}

export function loadCachedGmail(): GmailResult {
  const { gmailEmail, gmailAppPassword } = loadConfig().google
  const configured = Boolean(gmailEmail.trim() && gmailAppPassword.trim())
  if (!configured) return { configured: false, unreadCount: 0, messages: [] }
  try {
    const parsed = JSON.parse(readFile(GMAIL_CACHE_FILE))
    return {
      configured: true,
      unreadCount: Number(parsed.unreadCount ?? 0),
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    }
  } catch {
    return { configured: true, unreadCount: 0, messages: [] }
  }
}

function saveCachedGmail(res: GmailResult): void {
  try {
    GLib.mkdir_with_parents(CACHE_DIR, 0o755)
    writeFile(GMAIL_CACHE_FILE, JSON.stringify({ unreadCount: res.unreadCount, messages: res.messages }))
  } catch {
    // ignorieren
  }
}

/**
 * Lädt die nächsten Termine aus der privaten Google-Kalender-iCal-URL (basic.ics).
 */
export async function fetchCalendarEvents(): Promise<CalendarResult> {
  const url = loadConfig().google.calendarIcalUrl.trim()
  if (!url) {
    return { configured: false, events: [] }
  }

  const pyScript = `
import json, re, sys, urllib.request
from datetime import datetime, timedelta, timezone

url = sys.argv[1]
try:
    req = urllib.request.Request(url, headers={"User-Agent": "CustomOS/1.0"})
    raw = urllib.request.urlopen(req, timeout=8).read().decode("utf-8", errors="replace")
except Exception as e:
    print(json.dumps({"error": str(e), "events": []}))
    sys.exit(0)

# iCal Zeilenumbruch-Unfolding
raw = re.sub(r"\\r?\\n[ \\t]", "", raw)
now = datetime.now()
horizon = now + timedelta(days=14)
events = []

for block in raw.split("BEGIN:VEVENT")[1:]:
    body = block.split("END:VEVENT")[0]
    m_sum = re.search(r"^SUMMARY(?:;[^:]*)?:(.*)$", body, re.M)
    m_dt = re.search(r"^DTSTART(?:;[^:]*)?:(.*)$", body, re.M)
    if not m_sum or not m_dt:
        continue
    title = m_sum.group(1).strip().replace("\\\\,", ",").replace("\\\\n", " ")
    dt_val = m_dt.group(1).strip()
    dt = None
    all_day = False
    try:
        if len(dt_val) == 8:
            dt = datetime.strptime(dt_val, "%Y%m%d")
            all_day = True
        elif dt_val.endswith("Z"):
            dt = datetime.strptime(dt_val, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc).astimezone().replace(tzinfo=None)
        elif "T" in dt_val:
            dt = datetime.strptime(dt_val[:15], "%Y%m%dT%H%M%S")
    except Exception:
        continue
    if dt is None:
        continue
    if dt < now.replace(hour=0, minute=0, second=0, microsecond=0) or dt > horizon:
        continue
    if dt.date() == now.date():
        when = "Heute · Ganztägig" if all_day else f"Heute · {dt.strftime('%H:%M')}"
    elif dt.date() == (now + timedelta(days=1)).date():
        when = "Morgen · Ganztägig" if all_day else f"Morgen · {dt.strftime('%H:%M')}"
    else:
        when = dt.strftime("%a, %d.%m.") if all_day else dt.strftime("%a, %d.%m. · %H:%M")
    events.append((dt.timestamp(), {"title": title[:60], "when": when}))

events.sort(key=lambda x: x[0])
print(json.dumps({"events": [e[1] for e in events[:5]]}))
`

  try {
    const out = await execAsync(["python3", "-c", pyScript, url])
    const parsed = JSON.parse(out)
    if (!parsed.error) {
      const res: CalendarResult = { configured: true, events: parsed.events ?? [] }
      saveCachedCalendar(res)
      return res
    }
    const cached = loadCachedCalendar()
    if (cached.events.length > 0) return cached
    return { configured: true, events: [], error: parsed.error }
  } catch (e: any) {
    const cached = loadCachedCalendar()
    if (cached.events.length > 0) return cached
    return { configured: true, events: [], error: String(e?.message ?? e) }
  }
}

/**
 * Lädt die neuesten Gmail-Nachrichten & Ungelesen-Zähler via IMAP + Google App-Passwort.
 */
export async function fetchGmailMessages(): Promise<GmailResult> {
  const { gmailEmail, gmailAppPassword } = loadConfig().google
  if (!gmailEmail.trim() || !gmailAppPassword.trim()) {
    return { configured: false, unreadCount: 0, messages: [] }
  }

  const pyScript = `
import email, imaplib, json, os, sys
from email.header import decode_header

def dec(val):
    if not val:
        return ""
    parts = decode_header(val)
    out = []
    for txt, enc in parts:
        if isinstance(txt, bytes):
            out.append(txt.decode(enc or "utf-8", errors="replace"))
        else:
            out.append(str(txt))
    return "".join(out).strip()

cfg_path = os.path.expanduser("~/.config/custom-os/config.json")
try:
    cfg = json.load(open(cfg_path)).get("google", {})
    user = str(cfg.get("gmailEmail", "")).strip()
    pw = str(cfg.get("gmailAppPassword", "")).strip()
    M = imaplib.IMAP4_SSL("imap.gmail.com", 993, timeout=8)
    M.login(user, pw)
    M.select("INBOX", readonly=True)
    _, unseen_data = M.search(None, "UNSEEN")
    unseen_ids = set(unseen_data[0].split()) if unseen_data and unseen_data[0] else set()
    _, all_data = M.search(None, "ALL")
    ids = all_data[0].split()[-5:] if all_data and all_data[0] else []
    msgs = []
    for mid in reversed(ids):
        _, data = M.fetch(mid, "(BODY.PEEK[HEADER.FIELDS (FROM SUBJECT)])")
        if not data or not isinstance(data[0], tuple):
            continue
        msg = email.message_from_bytes(data[0][1])
        subj = dec(msg.get("Subject")) or "(Kein Betreff)"
        frm = dec(msg.get("From")).split("<")[0].strip().strip('"') or "Unbekannt"
        msgs.append({"subject": subj[:56], "from": frm[:32], "unread": mid in unseen_ids})
    M.logout()
    print(json.dumps({"unreadCount": len(unseen_ids), "messages": msgs}))
except Exception as e:
    print(json.dumps({"unreadCount": 0, "messages": [], "error": str(e)}))
`

  try {
    const out = await execAsync(["python3", "-c", pyScript])
    const parsed = JSON.parse(out)
    if (!parsed.error) {
      const res: GmailResult = {
        configured: true,
        unreadCount: parsed.unreadCount ?? 0,
        messages: parsed.messages ?? [],
      }
      saveCachedGmail(res)
      return res
    }
    const cached = loadCachedGmail()
    if (cached.messages.length > 0) return cached
    return { configured: true, unreadCount: 0, messages: [], error: parsed.error }
  } catch (e: any) {
    const cached = loadCachedGmail()
    if (cached.messages.length > 0) return cached
    return { configured: true, unreadCount: 0, messages: [], error: String(e?.message ?? e) }
  }
}

/**
 * Sammelt Akkustände aller verbundenen Geräte:
 * 1. Laptop-Akku (/sys/class/power_supply/BAT*)
 * 2. Bluetooth- & Funk-Geräte (Kopfhörer, Maus, Tastatur via upower)
 * 3. Verbundenes Handy (via ADB oder KDE Connect)
 */
export async function fetchConnectedDevices(): Promise<DeviceBattery[]> {
  const pyScript = `
import glob, json, os, re, subprocess

devices = []

# 1. Laptop-Akku
for bat in sorted(glob.glob("/sys/class/power_supply/BAT*")):
    try:
        cap = int(open(os.path.join(bat, "capacity")).read().strip())
        stat = open(os.path.join(bat, "status")).read().strip()
        devices.append({
            "name": "Laptop",
            "percent": cap,
            "charging": stat in ("Charging", "Full"),
            "icon": "󰌢"
        })
    except Exception:
        pass

# 2. UPower (Bluetooth-Kopfhörer, Maus, Tastatur, Gamepad)
try:
    paths = subprocess.check_output(["upower", "-e"], text=True, stderr=subprocess.DEVNULL).splitlines()
    for p in paths:
        if "DisplayDevice" in p or "line_power" in p or "battery_BAT" in p:
            continue
        info = subprocess.check_output(["upower", "-i", p], text=True, stderr=subprocess.DEVNULL)
        m_pct = re.search(r"percentage:\\s+(\\d+)%", info)
        if not m_pct:
            continue
        m_model = re.search(r"model:\\s+(.+)", info)
        m_state = re.search(r"state:\\s+(.+)", info)
        name = (m_model.group(1).strip() if m_model else os.path.basename(p))[:24]
        pct = int(m_pct.group(1))
        charging = bool(m_state and "charging" in m_state.group(1).lower() and "discharging" not in m_state.group(1).lower())
        low = (name + " " + p).lower()
        icon = "󰋋" if any(k in low for k in ("head", "bud", "pod", "audio", "airpod", "sony", "bose")) else (
               "󰍽" if "mouse" in low else (
               "󰌌" if "keyboard" in low else "󰂯"))
        devices.append({"name": name, "percent": pct, "charging": charging, "icon": icon})
except Exception:
    pass

# 3. Verbundenes Android-Handy (ADB)
phone_added = False
try:
    adb = subprocess.check_output(["adb", "shell", "dumpsys", "battery"], text=True, stderr=subprocess.DEVNULL, timeout=2)
    m_lvl = re.search(r"level:\\s*(\\d+)", adb)
    if m_lvl:
        m_stat = re.search(r"status:\\s*(\\d+)", adb)
        devices.append({
            "name": "Handy (ADB)",
            "percent": int(m_lvl.group(1)),
            "charging": bool(m_stat and m_stat.group(1) in ("2", "5")),
            "icon": "󰄜"
        })
        phone_added = True
except Exception:
    pass

# 4. Verbundenes Handy via KDE Connect (falls ADB nicht aktiv)
if not phone_added:
    try:
        dev_id = subprocess.check_output(["kdeconnect-cli", "-a", "--id-only"], text=True, stderr=subprocess.DEVNULL, timeout=2).strip().splitlines()
        if dev_id:
            did = dev_id[0].strip()
            name = subprocess.check_output(["kdeconnect-cli", "-a", "--name-only"], text=True, stderr=subprocess.DEVNULL, timeout=2).strip().splitlines()[0]
            charge = subprocess.check_output(
                ["gdbus", "call", "--session", "--dest", "org.kde.kdeconnect",
                 "--object-path", f"/modules/kdeconnect/devices/{did}/battery",
                 "--method", "org.freedesktop.DBus.Properties.Get",
                 "org.kde.kdeconnect.device.battery", "charge"],
                text=True, stderr=subprocess.DEVNULL, timeout=2
            )
            m_c = re.search(r"(\\d+)", charge)
            if m_c:
                devices.append({"name": name[:22], "percent": int(m_c.group(1)), "charging": False, "icon": "󰄜"})
    except Exception:
        pass

print(json.dumps(devices))
`

  try {
    const out = await execAsync(["python3", "-c", pyScript])
    return JSON.parse(out)
  } catch {
    return []
  }
}
