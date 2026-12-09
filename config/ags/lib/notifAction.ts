import { execAsync } from "ags/process"
import Notifd from "gi://AstalNotifd"

/**
 * Aktiviert eine Benachrichtigung beim Klick:
 * 1. Ruft (falls vorhanden) die Standard-Action ("default") der App auf (z. B. Teams-Chat / Chrome-Tab).
 * 2. Fokussiert das passende offene Hyprland-Fenster oder startet die App neu.
 */
export function openNotificationApp(id: number, appName: string, desktopEntry?: string): void {
  // 1. Standard-Action der Benachrichtigung auslösen (falls noch aktiv in AstalNotifd)
  try {
    const notifd = Notifd.get_default()
    const n = notifd.get_notification(id)
    if (n) {
      const actions = n.get_actions?.() ?? []
      const def = actions.find((a) => a.id === "default") ?? actions[0]
      if (def) {
        try {
          n.invoke(def.id)
        } catch {
          // ignorieren
        }
      }
    }
  } catch {
    // ignorieren
  }

  // 2. Sonderfall: Custom OS Update-Benachrichtigung -> direkt Updates-Tab öffnen
  const hint = (desktopEntry || appName || "").trim()
  if (!hint) return
  if (hint.toLowerCase().includes("custom os update")) {
    execAsync(["ags", "request", "toggle-settings-updates"]).catch(() => {})
    return
  }

  const pyScript = `
import json, os, shutil, subprocess, sys

hint = sys.argv[1].strip()
low = hint.lower()

# Bekannte Zuordnungen (Notification appName -> Hyprland class / Startbefehl)
KNOWN = [
    (["teams"], ["teams-for-linux", "teams"], ["/opt/teams-for-linux/teams-for-linux", "--enable-features=UseOzonePlatform", "--ozone-platform=wayland"]),
    (["whatsapp"], ["whatsapp", "web.whatsapp.com"], ["google-chrome-stable", "--ozone-platform=wayland", "--app=https://web.whatsapp.com"]),
    (["onenote"], ["onenote"], ["google-chrome-stable", "--ozone-platform=wayland", "--app=https://www.onenote.com/notebooks"]),
    (["chrome", "chromium", "google-chrome"], ["google-chrome", "chrome"], ["google-chrome-stable", "--ozone-platform=wayland"]),
    (["spotify"], ["spotify"], ["spotify", "--enable-features=UseOzonePlatform", "--ozone-platform=wayland"]),
    (["screenshot", "bildschirmfoto", "grim"], ["nautilus"], ["nautilus", os.path.expanduser("~/Pictures/Screenshots")]),
    (["antigravity"], ["antigravity"], ["antigravity"]),
    (["ghostty", "terminal"], ["ghostty"], ["ghostty"]),
    (["discord", "vesktop"], ["discord", "vesktop"], ["discord"]),
]

match_keys = [low]
launch_cmd = None
for keys, classes, cmd in KNOWN:
    if any(k in low for k in keys):
        match_keys = classes + keys
        launch_cmd = cmd
        break

# 1. Offenes Hyprland-Fenster suchen & fokussieren
try:
    clients = json.loads(subprocess.check_output(["hyprctl", "clients", "-j"], text=True, stderr=subprocess.DEVNULL))
    for c in clients:
        cls = (c.get("class") or "").lower()
        title = (c.get("title") or "").lower()
        if any(k in cls or k in title for k in match_keys):
            ws = c.get("workspace", {}).get("id")
            if ws:
                subprocess.run(["hyprctl", "dispatch", f"hl.dsp.focus({{ workspace = {int(ws)} }})"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            addr = c.get("address")
            if addr:
                subprocess.run(["hyprctl", "dispatch", "focuswindow", f"address:{addr}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            sys.exit(0)
except Exception:
    pass

# 2. Falls nicht offen (oder im Tray wie Teams): App starten / hervorholen
if launch_cmd and (os.path.exists(launch_cmd[0]) or shutil.which(launch_cmd[0])):
    subprocess.Popen(launch_cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
elif shutil.which("gtk-launch"):
    subprocess.Popen(["gtk-launch", hint], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
`

  execAsync(["python3", "-c", pyScript, hint]).catch(() => {})
}
