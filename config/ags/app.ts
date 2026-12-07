import GLib from "gi://GLib"
import app from "ags/gtk4/app"
import { Gdk, Gtk } from "ags/gtk4"
import { createState } from "ags"
import { execAsync } from "ags/process"
import style from "./styles/style.scss"
import Bar from "./widget/Bar"
import createLauncher, { LauncherController } from "./widget/Launcher"
import NotificationPopups from "./widget/Notifications"
import createOsd, { OsdController } from "./widget/Osd"
import createHelpOverlay, { HelpOverlayController } from "./widget/HelpOverlay"
import DesktopWidgets from "./widget/DesktopWidgets"
import createSettingsApp, { SettingsController } from "./widget/SettingsApp"

const [focusMode, setFocusMode] = createState(false)
let launcher: LauncherController | null = null
let osd: OsdController | null = null
let helpOverlay: HelpOverlayController | null = null
let settingsApp: SettingsController | null = null

const toggleFocus = () => {
  const next = !focusMode.get()
  setFocusMode(next)
  if (next) {
    execAsync(["bash", "-c", "pgrep -x hyprsunset >/dev/null || nohup hyprsunset -t 4800 >/dev/null 2>&1 &"]).catch(
      () => {},
    )
  } else {
    execAsync(["pkill", "-x", "hyprsunset"]).catch(() => {})
  }
}

app.start({
  css: style,
  requestHandler(request: string | string[], res: (response: any) => void) {
    const cmd = (Array.isArray(request) ? request.join(" ") : String(request)).trim()
    switch (cmd) {
      case "toggle-launcher":
        launcher?.toggle("default")
        res("ok")
        break
      case "toggle-launcher-clipboard":
        launcher?.toggle("clipboard")
        res("ok")
        break
      case "toggle-launcher-screenshot":
        launcher?.toggle("screenshot")
        res("ok")
        break
      case "open-chats":
        launcher?.toggle("chats")
        res("ok")
        break
      case "toggle-launcher-cliphist":
        launcher?.toggle("cliphist")
        res("ok")
        break
      case "toggle-focus":
        toggleFocus()
        res("ok")
        break
      case "toggle-help":
        helpOverlay?.toggle()
        res("ok")
        break
      case "toggle-settings":
        settingsApp?.toggle()
        res("ok")
        break
      case "toggle-settings-updates":
        settingsApp?.toggle("updates")
        res("ok")
        break
      case "open-agent-settings":
        settingsApp?.toggle("agent")
        res("ok")
        break
      case "osd-volume":
        osd?.showVolume()
        res("ok")
        break
      case "osd-brightness":
        osd?.showBrightness()
        res("ok")
        break
      case "reload-style": {
        const scssPath = `${GLib.get_home_dir()}/.config/ags/styles/style.scss`
        const cssOut = "/tmp/custom-os-style.css"
        execAsync(["sass", "--no-source-map", "--no-charset", scssPath, cssOut])
          .then(() => app.apply_css(cssOut, true))
          .catch(() => app.apply_css(style, true))
        res("reloaded")
        break
      }
      default:
        res(`unknown request: ${cmd}`)
    }
  },
  main() {
    launcher = createLauncher()
    osd = createOsd()
    helpOverlay = createHelpOverlay()
    settingsApp = createSettingsApp()
    NotificationPopups()

    // Statusleiste & Desktop-Widgets auf ALLEN angeschlossenen Monitoren starten
    // und bei Monitor-Hotplug (HDMI/USB-C/Standby) automatisch nachziehen
    const mounted = new Map<Gdk.Monitor, Gtk.Window[]>()

    const mountMonitor = (monitor: Gdk.Monitor) => {
      if (mounted.has(monitor)) return
      const wins: Gtk.Window[] = []
      try {
        const barWin = Bar({
          gdkmonitor: monitor,
          focusMode,
          onToggleFocus: toggleFocus,
          onOpenLauncher: () => launcher?.toggle("default"),
        }) as unknown as Gtk.Window
        if (barWin) wins.push(barWin)
      } catch {
        // ignorieren
      }
      try {
        const widgetWins = DesktopWidgets({ gdkmonitor: monitor })
        wins.push(...widgetWins)
      } catch {
        // ignorieren
      }
      mounted.set(monitor, wins)
    }

    const syncMonitors = () => {
      const current = new Set(app.get_monitors())
      for (const [mon, wins] of mounted.entries()) {
        if (!current.has(mon)) {
          for (const w of wins) {
            try {
              w.destroy()
            } catch {
              // ignorieren
            }
          }
          mounted.delete(mon)
        }
      }
      for (const mon of current) {
        mountMonitor(mon)
      }
    }

    syncMonitors()

    const display = Gdk.Display.get_default()
    const monitorList = display?.get_monitors()
    monitorList?.connect("items-changed", () => {
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
        syncMonitors()
        return GLib.SOURCE_REMOVE
      })
    })
  },
})
