import GLib from "gi://GLib"
import Gio from "gi://Gio"
import app from "ags/gtk4/app"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import { createState, For } from "ags"
import { readFile, writeFile } from "ags/file"
import { execAsync } from "ags/process"
import { toggleWidget, toggleWidgetSide, WidgetKey, widgetsState } from "../lib/widgets"

type SettingsTab = "appearance" | "widgets" | "network" | "display" | "agent" | "apps" | "updates" | "system"

interface AppEntry {
  name: string
  pkg: string
  category: string
  installed: boolean
  version: string
  latest: string
  hasUpdate: boolean
  action: string
}

interface OtherUpdateEntry {
  name: string
  pkg: string
  version: string
  latest: string
  source: string
}

interface AppsStatus {
  loading: boolean
  totalUpdates: number
  featured: AppEntry[]
  otherUpdates: OtherUpdateEntry[]
  error?: string
}

interface WallpaperItem {
  name: string
  path: string
}

interface UpdateEntry {
  hash: string
  subject: string
}

interface UpdateInfo {
  ok: boolean
  current: string
  currentDate: string
  currentSubject: string
  behind: number
  updates: UpdateEntry[]
  bootChanged: boolean
  error?: string
}

interface SnapshotItem {
  id: string
  created: string
  reason: string
  commit: string
  subject: string
}

interface SysInfoData {
  os: string
  kernel: string
  host: string
  device: string
  cpu: string
  gpu: string
  ramText: string
  ramPct: number
  diskText: string
  diskPct: number
  uptime: string
}

interface AgentConfig {
  profile: "general" | "packettracer"
  mode: "fullscreen" | "region"
  model: string
  thinkingLevel: "LOW" | "MEDIUM"
  maxSteps: number
  stepDelayMs: number
  autoSubmit: boolean
  customPrompt: string
  taskFile: string
}

const DEFAULT_AGENT_CFG: AgentConfig = {
  profile: "general",
  mode: "fullscreen",
  model: "gemini-3.5-flash",
  thinkingLevel: "MEDIUM",
  maxSteps: 25,
  stepDelayMs: 800,
  autoSubmit: false,
  customPrompt: "",
  taskFile: "",
}

export interface SettingsController {
  toggle: (tab?: SettingsTab) => void
}

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: "appearance", label: "󰸉 Design & Theme" },
  { id: "widgets", label: "󰕮 Desktop-Widgets" },
  { id: "network", label: "󰖩 Netzwerk & BT" },
  { id: "display", label: "󰍹 Anzeige & Akku" },
  { id: "agent", label: "󰚩 Auto-Agent" },
  { id: "apps", label: "󰀻 Apps & Versionen" },
  { id: "updates", label: "󰚰 Updates & Snapshots" },
  { id: "system", label: "󰒓 System & Info" },
]

const WIDGET_TOGGLES: Array<{ key: WidgetKey; label: string; desc: string }> = [
  { key: "clock", label: "󰥔 Desktop-Uhr", desc: "Große Material-3 Uhrzeit & Datum" },
  { key: "devices", label: "󰁹 Geräte & Akkus", desc: "Laptop, Bluetooth & Android-Handy" },
  { key: "calendar", label: "󰃭 Google Kalender", desc: "Nächste Termine via iCal" },
  { key: "gmail", label: "󰊫 Gmail Posteingang", desc: "Ungelesene & neueste Mails" },
  { key: "notes", label: "󱞁 Quick-Notizen", desc: "Schneller Notizzettel auf dem Desktop" },
]

const POWER_LABELS: Record<string, string> = {
  "power-saver": "Energiesparen",
  balanced: "Ausbalanciert",
  performance: "Leistung",
}

export default function createSettingsApp(): SettingsController {
  const [visible, setVisible] = createState(false)
  const [tab, setTab] = createState<SettingsTab>("appearance")
  const [wallpapers, setWallpapers] = createState<WallpaperItem[]>([])
  const [powerProfile, setPowerProfile] = createState("balanced")
  const [nightLight, setNightLight] = createState(false)
  const [sysInfo, setSysInfo] = createState<SysInfoData>({
    os: "Custom OS (Arch Linux)",
    kernel: "…",
    host: "…",
    device: "…",
    cpu: "…",
    gpu: "…",
    ramText: "…",
    ramPct: 0,
    diskText: "…",
    diskPct: 0,
    uptime: "…",
  })
  const [statusMsg, setStatusMsg] = createState("")
  const [updateBusy, setUpdateBusy] = createState(false)
  const [updateInfo, setUpdateInfo] = createState<UpdateInfo>({
    ok: false,
    current: "…",
    currentDate: "",
    currentSubject: "Prüfe aktuellen Stand…",
    behind: 0,
    updates: [],
    bootChanged: false,
  })
  const [snapshots, setSnapshots] = createState<SnapshotItem[]>([])
  const [bootPending, setBootPending] = createState(false)
  const [agentCfg, setAgentCfg] = createState<AgentConfig>(DEFAULT_AGENT_CFG)
  const [agentToolsReady, setAgentToolsReady] = createState(true)
  const [ptInstalled, setPtInstalled] = createState(false)
  const [appsStatus, setAppsStatus] = createState<AppsStatus>({
    loading: false,
    totalUpdates: 0,
    featured: [],
    otherUpdates: [],
  })
  let promptBufferRef: Gtk.TextBuffer | null = null
  let syncingPrompt = false

  const updateBin = `${GLib.get_home_dir()}/custom-os/scripts/update-manager.sh`
  const appsBin = `${GLib.get_home_dir()}/custom-os/scripts/apps-manager.sh`
  const bootPendingFile = `${GLib.get_home_dir()}/.cache/custom-os/boot-pending`
  const agentCfgFile = `${GLib.get_home_dir()}/.config/custom-os/agent.json`

  const loadAppsVersions = (showNotice = false) => {
    setAppsStatus((prev) => ({ ...prev, loading: true, error: undefined }))
    if (showNotice) setStatusMsg("Prüfe installierte Apps & AUR-Updates…")
    execAsync(["bash", appsBin, "list"])
      .then((out) => {
        const parsed = JSON.parse(out)
        const total = Number(parsed?.totalUpdates ?? 0)
        setAppsStatus({
          loading: false,
          totalUpdates: total,
          featured: Array.isArray(parsed?.featured) ? parsed.featured : [],
          otherUpdates: Array.isArray(parsed?.otherUpdates) ? parsed.otherUpdates : [],
        })
        if (showNotice) {
          setStatusMsg(total > 0 ? `● ${total} App-/Paket-Update(s) verfügbar!` : "✓ Alle Apps sind auf dem neuesten Stand.")
        }
      })
      .catch(() => {
        setAppsStatus((prev) => ({ ...prev, loading: false, error: "Versionen konnten nicht geladen werden." }))
        if (showNotice) setStatusMsg("⚠️ App-Prüfung fehlgeschlagen")
      })
  }

  const launchAppAction = (target: string) => {
    setVisible(false)
    const safeTarget = target.replace(/[^a-zA-Z0-9._+-]/g, "")
    if (!safeTarget) return
    execAsync([
      "bash",
      "-c",
      `nohup ghostty -e bash -c 'bash "$HOME/custom-os/scripts/apps-manager.sh" update "${safeTarget}"; echo ""; read -p "Enter zum Schliessen..."' >/dev/null 2>&1 &`,
    ]).catch(() => {})
  }

  const syncPromptBuffer = (text: string) => {
    if (!promptBufferRef) return
    syncingPrompt = true
    promptBufferRef.set_text(text, -1)
    syncingPrompt = false
  }

  const loadAgentConfig = () => {
    try {
      const parsed = JSON.parse(readFile(agentCfgFile))
      const merged = { ...DEFAULT_AGENT_CFG, ...parsed }
      setAgentCfg(merged)
      syncPromptBuffer(merged.customPrompt || "")
    } catch {
      setAgentCfg(DEFAULT_AGENT_CFG)
      syncPromptBuffer("")
    }
    execAsync(["bash", "-c", "command -v ydotool >/dev/null && command -v wtype >/dev/null && echo ok || echo missing"])
      .then((out) => setAgentToolsReady(out.trim() === "ok"))
      .catch(() => {})
    execAsync(["bash", "-c", "(command -v packettracer >/dev/null || [ -d /opt/pt ]) && echo ok || echo missing"])
      .then((out) => setPtInstalled(out.trim() === "ok"))
      .catch(() => {})
  }

  const updateAgentConfig = (patch: Partial<AgentConfig>) => {
    const next = { ...agentCfg.get(), ...patch }
    setAgentCfg(next)
    try {
      GLib.mkdir_with_parents(`${GLib.get_home_dir()}/.config/custom-os`, 0o755)
      writeFile(agentCfgFile, JSON.stringify(next, null, 2))
    } catch {
      // ignorieren
    }
  }

  const syncBootPending = () => {
    setBootPending(GLib.file_test(bootPendingFile, GLib.FileTest.EXISTS))
  }

  const loadSnapshots = () => {
    execAsync(["bash", updateBin, "list"])
      .then((out) => {
        const parsed = JSON.parse(out)
        if (Array.isArray(parsed)) setSnapshots(parsed)
      })
      .catch(() => {})
  }

  const checkUpdates = (showNotice = false) => {
    if (showNotice) setStatusMsg("Suche auf GitHub nach Updates…")
    execAsync(["bash", updateBin, "check"])
      .then((out) => {
        const parsed = JSON.parse(out) as UpdateInfo
        setUpdateInfo(parsed)
        if (showNotice) {
          if (!parsed.ok) {
            setStatusMsg(`⚠️ Update-Prüfung fehlgeschlagen: ${parsed.error ?? ""}`)
          } else if (parsed.behind > 0) {
            setStatusMsg(`● ${parsed.behind} neue(s) Update(s) verfügbar!`)
          } else {
            setStatusMsg("✓ Dein Custom OS ist auf dem neuesten Stand.")
          }
        }
      })
      .catch(() => {
        if (showNotice) setStatusMsg("⚠️ Update-Prüfung fehlgeschlagen")
      })
  }

  const createManualSnapshot = () => {
    if (updateBusy.get()) return
    setUpdateBusy(true)
    setStatusMsg("Erstelle Snapshot…")
    execAsync(["bash", updateBin, "snapshot", "Manueller Snapshot"])
      .then(() => {
        loadSnapshots()
        setStatusMsg("✓ Snapshot erfolgreich gespeichert!")
      })
      .catch(() => setStatusMsg("⚠️ Snapshot konnte nicht erstellt werden"))
      .finally(() => setUpdateBusy(false))
  }

  const runSystemUpdate = () => {
    if (updateBusy.get()) return
    setUpdateBusy(true)
    setStatusMsg("Erstelle automatischen Snapshot & installiere Update…")
    execAsync(["bash", updateBin, "apply"])
      .then((out) => {
        const res = JSON.parse(out)
        loadSnapshots()
        checkUpdates(false)
        syncBootPending()
        if (res.ok) {
          if (res.bootChanged) setBootPending(true)
          setStatusMsg(
            res.bootChanged
              ? `✓ Update (${res.newCommit}) installiert! Bitte Bootscreen einmal neu bauen.`
              : `✓ Update (${res.newCommit}) installiert & Snapshot gesichert! Oberfläche startet neu…`,
          )
        } else {
          setStatusMsg(`⚠️ Update fehlgeschlagen: ${res.error ?? ""}`)
        }
      })
      .catch(() => setStatusMsg("⚠️ Update fehlgeschlagen — dein Snapshot bleibt erhalten"))
      .finally(() => setUpdateBusy(false))
  }

  const rollbackSnapshot = (snap: SnapshotItem) => {
    if (updateBusy.get()) return
    setUpdateBusy(true)
    setStatusMsg(`Springe zurück auf Snapshot ${snap.created} (${snap.commit})…`)
    execAsync(["bash", updateBin, "rollback", snap.id])
      .then((out) => {
        const res = JSON.parse(out)
        if (res.ok) {
          checkUpdates(false)
          setStatusMsg(`✓ Wiederhergestellt auf ${res.restoredCommit}! Oberfläche startet neu…`)
        } else {
          setStatusMsg(`⚠️ Rollback fehlgeschlagen: ${res.error ?? ""}`)
        }
      })
      .catch(() => setStatusMsg("⚠️ Rollback fehlgeschlagen"))
      .finally(() => setUpdateBusy(false))
  }

  const loadWallpapers = () => {
    const dir = `${GLib.get_home_dir()}/Pictures/Wallpapers`
    execAsync([
      "bash",
      "-c",
      `find ${JSON.stringify(dir)} -maxdepth 1 -type f \\( -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.webp' \\) 2>/dev/null | sort`,
    ])
      .then((out) => {
        const items = out
          .split("\n")
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => ({
            path: p,
            name: (p.split("/").pop() || p).replace(/\.[^.]+$/, "").replace(/^\d+-/, "").replace(/-/g, " "),
          }))
        setWallpapers(items)
      })
      .catch(() => {})
  }

  const loadSystemInfo = () => {
    const pyScript = `
import json, os, platform, re, shutil, subprocess

u = platform.uname()
host = u.node or "archlinux"

# Laptop-Modell aus DMI
device = ""
for p in ("/sys/devices/virtual/dmi/id/product_name", "/sys/devices/virtual/dmi/id/board_name"):
    try:
        v = open(p).read().strip()
        if v and v.lower() not in ("default string", "to be filled by o.e.m.", "none"):
            device = v
            break
    except Exception:
        pass
device_label = f"{device} ({host})" if device else host

# CPU direkt aus /proc/cpuinfo (sprachunabhängig!)
cpu = "Unbekannt"
threads = os.cpu_count() or 1
try:
    for line in open("/proc/cpuinfo"):
        if line.startswith("model name"):
            raw = line.split(":", 1)[1].strip()
            raw = re.sub(r"\\((R|TM)\\)", "", raw)
            raw = re.sub(r"\\s+", " ", raw).replace(" CPU", "")
            cpu = f"{raw} ({threads} Threads)"
            break
except Exception:
    pass

# GPU via lspci
gpu = "Integrierte Grafik"
try:
    out = subprocess.check_output(["lspci"], text=True, stderr=subprocess.DEVNULL)
    for line in out.splitlines():
        if any(k in line for k in ("VGA compatible controller", "3D controller", "Display controller")):
            g = line.split(": ", 1)[1].strip()
            g = re.sub(r"\\s*\\(rev [^)]+\\)", "", g)
            g = g.replace("Intel Corporation ", "Intel ").replace("Corporation ", "")
            gpu = g[:52]
            break
except Exception:
    pass

# RAM direkt aus /proc/meminfo (sprachunabhängig!)
ram_text, ram_pct = "–", 0
try:
    mem = {}
    for line in open("/proc/meminfo"):
        parts = line.split()
        if len(parts) >= 2:
            mem[parts[0].rstrip(":")] = int(parts[1])
    total = mem.get("MemTotal", 0)
    avail = mem.get("MemAvailable", mem.get("MemFree", 0))
    used = max(0, total - avail)
    if total > 0:
        ram_pct = round(used * 100 / total)
        ram_text = f"{used / 1048576:.1f} GB / {total / 1048576:.1f} GB ({ram_pct}%)"
except Exception:
    pass

# Disk via shutil.disk_usage (kombiniert / und separate /home-Partition!)
disk_text, disk_pct = "–", 0
try:
    du_root = shutil.disk_usage("/")
    total = du_root.total
    used = du_root.used
    if os.path.isdir("/home") and os.stat("/home").st_dev != os.stat("/").st_dev:
        du_home = shutil.disk_usage("/home")
        total += du_home.total
        used += du_home.used
    disk_pct = round(used * 100 / total) if total else 0
    disk_text = f"{used / (1024**3):.1f} GB / {total / (1024**3):.1f} GB ({disk_pct}%)"
except Exception:
    pass

# Uptime aus /proc/uptime
uptime_str = "–"
try:
    secs = int(float(open("/proc/uptime").read().split()[0]))
    h, rem = divmod(secs, 3600)
    m = rem // 60
    uptime_str = f"{h} Std. {m} Min." if h > 0 else f"{m} Min."
except Exception:
    pass

print(json.dumps({
    "os": "Custom OS · Arch Linux",
    "kernel": u.release,
    "host": host,
    "device": device_label,
    "cpu": cpu,
    "gpu": gpu,
    "ramText": ram_text,
    "ramPct": ram_pct,
    "diskText": disk_text,
    "diskPct": disk_pct,
    "uptime": uptime_str,
}, ensure_ascii=False))
`
    execAsync(["python3", "-c", pyScript])
      .then((out) => setSysInfo(JSON.parse(out)))
      .catch(() => {})

    execAsync(["bash", "-c", "powerprofilesctl get 2>/dev/null || echo balanced"])
      .then((p) => setPowerProfile(p.trim() || "balanced"))
      .catch(() => {})

    execAsync(["bash", "-c", "pgrep -x hyprsunset >/dev/null && echo yes || echo no"])
      .then((n) => setNightLight(n.trim() === "yes"))
      .catch(() => {})
  }

  const toggle = (initialTab?: SettingsTab) => {
    if (visible.get() && !initialTab) {
      setVisible(false)
      return
    }
    if (initialTab) setTab(initialTab)
    setStatusMsg("")
    loadWallpapers()
    loadSystemInfo()
    loadSnapshots()
    checkUpdates(false)
    syncBootPending()
    loadAgentConfig()
    if (initialTab === "apps" || tab.get() === "apps") {
      loadAppsVersions(false)
    }
    setVisible(true)
  }

  const applyScale = (scale: string) => {
    setStatusMsg(`Setze Display-Skalierung auf ${Math.round(Number(scale) * 100)}%…`)
    execAsync([
      "bash",
      "-c",
      `hyprctl eval 'hl.monitor({ output = "", mode = "preferred", position = "auto", scale = ${scale} })'`,
    ])
      .then(() => setStatusMsg(`✓ Skalierung auf ${Math.round(Number(scale) * 100)}% gesetzt`))
      .catch(() => setStatusMsg("⚠️ Skalierung konnte nicht geändert werden"))
  }

  const setPower = (profile: string) => {
    execAsync(["powerprofilesctl", "set", profile])
      .then(() => {
        setPowerProfile(profile)
        setStatusMsg(`✓ Energieprofil: ${POWER_LABELS[profile] ?? profile}`)
      })
      .catch(() => setStatusMsg("⚠️ Energieprofil nicht verfügbar"))
  }

  const toggleNightLight = () => {
    if (nightLight.get()) {
      execAsync(["pkill", "-x", "hyprsunset"])
        .finally(() => {
          setNightLight(false)
          setStatusMsg("Nachtmodus deaktiviert")
        })
    } else {
      execAsync(["bash", "-c", "nohup hyprsunset -t 4500 >/dev/null 2>&1 &"])
        .finally(() => {
          setNightLight(true)
          setStatusMsg("✓ Nachtmodus (4500K) aktiv")
        })
    }
  }

  let settingsCardRef: Gtk.Box | null = null

  const win = (
    <window
      name="custom-os-settings"
      cssClasses={["Launcher"]}
      visible={visible}
      keymode={Astal.Keymode.EXCLUSIVE}
      layer={Astal.Layer.OVERLAY}
      anchor={Astal.WindowAnchor.TOP | Astal.WindowAnchor.BOTTOM | Astal.WindowAnchor.LEFT | Astal.WindowAnchor.RIGHT}
      application={app}
      $={(self) => {
        const ctrl = new Gtk.EventControllerKey()
        ctrl.connect("key-pressed", (_c, keyval) => {
          if (keyval === Gdk.KEY_Escape) {
            setVisible(false)
            return true
          }
          return false
        })
        self.add_controller(ctrl)

        const click = new Gtk.GestureClick()
        click.connect("pressed", (_g, _n, x, y) => {
          if (!settingsCardRef) return
          const [ok, rect] = settingsCardRef.compute_bounds(self)
          if (ok) {
            const inside =
              x >= rect.get_x() &&
              x <= rect.get_x() + rect.get_width() &&
              y >= rect.get_y() &&
              y <= rect.get_y() + rect.get_height()
            if (!inside) setVisible(false)
          }
        })
        self.add_controller(click)
      }}
    >
      <box valign={Gtk.Align.CENTER} halign={Gtk.Align.CENTER}>
        <box
          orientation={Gtk.Orientation.VERTICAL}
          cssClasses={["settings-window"]}
          spacing={12}
          $={(self) => {
            settingsCardRef = self
          }}
        >
          {/* Header */}
          <box hexpand spacing={10}>
            <label label="⚙ Custom OS Einstellungen" cssClasses={["settings-title"]} hexpand halign={Gtk.Align.START} />
            <button cssClasses={["copy-btn"]} onClicked={() => setVisible(false)}>
              <label label="✕ Schließen" />
            </button>
          </box>

          {/* 2-Spalten Layout: Sidebar + Content */}
          <box spacing={16} vexpand>
            {/* Linke Sidebar */}
            <box orientation={Gtk.Orientation.VERTICAL} spacing={6} widthRequest={195} cssClasses={["settings-sidebar"]}>
              {TABS.map((t) => (
                <button
                  cssClasses={tab((cur) => (cur === t.id ? ["pill", "active"] : ["list-row"]))}
                  onClicked={() => {
                    setTab(t.id)
                    setStatusMsg("")
                    if (t.id === "apps" && !appsStatus.get().loading) {
                      loadAppsVersions(false)
                    }
                  }}
                >
                  <label label={t.label} halign={Gtk.Align.START} />
                </button>
              ))}
            </box>

            {/* Rechter Content-Bereich */}
            <box orientation={Gtk.Orientation.VERTICAL} spacing={10} hexpand widthRequest={480}>
              {/* TAB 1: Design & Wallpaper */}
              <box orientation={Gtk.Orientation.VERTICAL} spacing={10} visible={tab((t) => t === "appearance")}>
                <box hexpand spacing={8}>
                  <label label="Material-3 Wallpaper & Farbschema" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
                  <button
                    cssClasses={["copy-btn"]}
                    onClicked={() => {
                      setStatusMsg("Wechsle auf zufälliges Theme…")
                      execAsync([`${GLib.get_home_dir()}/.local/bin/custom-os-wallpaper`, "--random"])
                        .then(() => setStatusMsg("✓ Neues Material-3 Theme aktiv"))
                        .catch(() => {})
                    }}
                  >
                    <label label="Zufall ↻" />
                  </button>
                  <button
                    cssClasses={["copy-btn"]}
                    onClicked={() =>
                      execAsync(["bash", "-c", `nohup nautilus "${GLib.get_home_dir()}/Pictures/Wallpapers" >/dev/null 2>&1 &`]).catch(
                        () => {},
                      )
                    }
                  >
                    <label label="Ordner ↗" />
                  </button>
                </box>

                <Gtk.ScrolledWindow
                  maxContentHeight={340}
                  propagateNaturalHeight
                  hscrollbarPolicy={Gtk.PolicyType.NEVER}
                >
                  <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
                    <For each={wallpapers}>
                      {(wp) => (
                        <button
                          cssClasses={["list-row"]}
                          onClicked={() => {
                            setStatusMsg(`Lade Theme: ${wp.name}…`)
                            execAsync([`${GLib.get_home_dir()}/.local/bin/custom-os-wallpaper`, wp.path])
                              .then(() => setStatusMsg(`✓ Aktiv: ${wp.name}`))
                              .catch((e) => setStatusMsg(`⚠️ ${String(e?.message ?? e)}`))
                          }}
                        >
                          <box spacing={12} halign={Gtk.Align.START}>
                            <box
                              widthRequest={80}
                              heightRequest={45}
                              hexpand={false}
                              vexpand={false}
                              overflow={Gtk.Overflow.HIDDEN}
                              cssClasses={["wallpaper-thumb"]}
                            >
                              <Gtk.Picture
                                file={Gio.File.new_for_path(wp.path)}
                                canShrink
                                widthRequest={80}
                                heightRequest={45}
                                contentFit={Gtk.ContentFit.COVER}
                              />
                            </box>
                            <label label={wp.name} halign={Gtk.Align.START} valign={Gtk.Align.CENTER} />
                          </box>
                        </button>
                      )}
                    </For>
                  </box>
                </Gtk.ScrolledWindow>
              </box>

              {/* TAB 2: Desktop-Widgets */}
              <box orientation={Gtk.Orientation.VERTICAL} spacing={10} visible={tab((t) => t === "widgets")}>
                <label label="Desktop-Widgets verwalten" cssClasses={["card-title"]} halign={Gtk.Align.START} />
                <label
                  label="Schalte Widgets live ein/aus und wähle links oder rechts auf dem Desktop."
                  cssClasses={["card-subtitle"]}
                  halign={Gtk.Align.START}
                  wrap
                />
                {WIDGET_TOGGLES.map((item) => (
                  <box spacing={8}>
                    <button
                      hexpand
                      cssClasses={widgetsState((s) => (s[item.key] ? ["pill", "active"] : ["list-row"]))}
                      onClicked={() => toggleWidget(item.key)}
                    >
                      <box hexpand spacing={8}>
                        <box orientation={Gtk.Orientation.VERTICAL} hexpand halign={Gtk.Align.START}>
                          <label label={item.label} halign={Gtk.Align.START} />
                          <label label={item.desc} cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                        </box>
                        <label
                          label={widgetsState((s) => (s[item.key] ? "An" : "Aus"))}
                          valign={Gtk.Align.CENTER}
                          cssClasses={["card-subtitle"]}
                        />
                      </box>
                    </button>
                    <button
                      cssClasses={["copy-btn"]}
                      tooltipText="Linke oder rechte Bildschirmseite wählen"
                      onClicked={() => toggleWidgetSide(item.key)}
                    >
                      <label label={widgetsState((s) => (s.sides[item.key] === "left" ? "◀ Links" : "Rechts ▶"))} />
                    </button>
                  </box>
                ))}
              </box>

              {/* TAB 3: Netzwerk & Bluetooth */}
              <box orientation={Gtk.Orientation.VERTICAL} spacing={10} visible={tab((t) => t === "network")}>
                <label label="Netzwerk, VPN & Bluetooth" cssClasses={["card-title"]} halign={Gtk.Align.START} />
                <label
                  label="Schnelles Verbinden findest du direkt im Kontrollzentrum oben rechts. Hier hast du die erweiterten Manager:"
                  cssClasses={["card-subtitle"]}
                  halign={Gtk.Align.START}
                  wrap
                />
                <button
                  cssClasses={["list-row"]}
                  onClicked={() => {
                    setVisible(false)
                    execAsync(["bash", "-c", "nohup nm-connection-editor >/dev/null 2>&1 &"]).catch(() => {})
                  }}
                >
                  <box orientation={Gtk.Orientation.VERTICAL} halign={Gtk.Align.START}>
                    <label label="󰖩 Erweiterte WLAN- & VPN-Verbindungen" halign={Gtk.Align.START} />
                    <label
                      label="Enterprise-WLAN (Schule/Firma), gespeicherte Passwörter & WireGuard"
                      cssClasses={["card-subtitle"]}
                      halign={Gtk.Align.START}
                    />
                  </box>
                </button>
                <button
                  cssClasses={["list-row"]}
                  onClicked={() => {
                    setVisible(false)
                    execAsync(["bash", "-c", "nohup blueman-manager >/dev/null 2>&1 &"]).catch(() => {})
                  }}
                >
                  <box orientation={Gtk.Orientation.VERTICAL} halign={Gtk.Align.START}>
                    <label label="󰂯 Bluetooth-Manager (Blueman)" halign={Gtk.Align.START} />
                    <label
                      label="Geräte koppeln, Audio-Profile wechseln & vertrauen"
                      cssClasses={["card-subtitle"]}
                      halign={Gtk.Align.START}
                    />
                  </box>
                </button>
              </box>

              {/* TAB 4: Anzeige & Akku */}
              <box orientation={Gtk.Orientation.VERTICAL} spacing={10} visible={tab((t) => t === "display")}>
                <label label="Anzeige, Nachtmodus & Energie" cssClasses={["card-title"]} halign={Gtk.Align.START} />

                <label label="Display-Skalierung (Laptop-Bildschirm)" cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                <box spacing={8} homogeneous>
                  <button cssClasses={["pill"]} onClicked={() => applyScale("1")}>
                    <label label="100%" />
                  </button>
                  <button cssClasses={["pill"]} onClicked={() => applyScale("1.25")}>
                    <label label="125%" />
                  </button>
                  <button cssClasses={["pill"]} onClicked={() => applyScale("1.5")}>
                    <label label="150%" />
                  </button>
                </box>

                <label label="Energieprofil" cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                <box spacing={8} homogeneous>
                  {["power-saver", "balanced", "performance"].map((prof) => (
                    <button
                      cssClasses={powerProfile((p) => (p === prof ? ["pill", "active"] : ["pill"]))}
                      onClicked={() => setPower(prof)}
                    >
                      <label label={POWER_LABELS[prof]} />
                    </button>
                  ))}
                </box>

                <label label="Augenschutz" cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                <button
                  cssClasses={nightLight((n) => (n ? ["pill", "active"] : ["list-row"]))}
                  onClicked={toggleNightLight}
                >
                  <box hexpand>
                    <label label="󰖔 Nachtmodus / Blaulichtfilter (4500K)" hexpand halign={Gtk.Align.START} />
                    <label label={nightLight((n) => (n ? "An" : "Aus"))} cssClasses={["card-subtitle"]} />
                  </box>
                </button>
              </box>

              {/* TAB 5: Auto-Agent (Super + Shift + G) */}
              <Gtk.ScrolledWindow
                visible={tab((t) => t === "agent")}
                hscrollbarPolicy={Gtk.PolicyType.NEVER}
                vscrollbarPolicy={Gtk.PolicyType.AUTOMATIC}
                maxContentHeight={450}
                propagateNaturalHeight
              >
                <box orientation={Gtk.Orientation.VERTICAL} spacing={10} marginEnd={6}>
                  <box hexpand>
                    <label label="Auto-Agent" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
                    <label label="Super + Shift + G" cssClasses={["card-subtitle"]} valign={Gtk.Align.CENTER} />
                  </box>

                  {/* 1-Klick Setup falls ydotool / wtype noch fehlen */}
                  <button
                    visible={agentToolsReady((r) => !r)}
                    cssClasses={["pill", "active"]}
                    onClicked={() => {
                      setVisible(false)
                      execAsync([
                        "bash",
                        "-c",
                        `nohup ghostty -e bash -c 'cd "$HOME/custom-os" && ./scripts/setup-auto-agent.sh; echo ""; read -p "Enter zum Schliessen..."' >/dev/null 2>&1 &`,
                      ]).catch(() => {})
                    }}
                  >
                    <label label="󰐊 Tools installieren (ydotool & wtype — 1x nötig)" />
                  </button>

                  {/* Profil: Allgemein / Quiz vs. Cisco Packet Tracer */}
                  <label label="Modus / Profil" cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                  <box spacing={8} homogeneous>
                    <button
                      cssClasses={agentCfg((c) => (c.profile === "general" ? ["pill", "active"] : ["pill"]))}
                      onClicked={() => updateAgentConfig({ profile: "general" })}
                    >
                      <label label="Allgemein / Quiz" />
                    </button>
                    <button
                      cssClasses={agentCfg((c) => (c.profile === "packettracer" ? ["pill", "active"] : ["pill"]))}
                      onClicked={() => updateAgentConfig({ profile: "packettracer", maxSteps: 50 })}
                    >
                      <label label="󰛳 Cisco Packet Tracer" />
                    </button>
                  </box>

                  {/* Cisco Packet Tracer 1-Klick Install / Start */}
                  <box spacing={8} visible={agentCfg((c) => c.profile === "packettracer")}>
                    <button
                      hexpand
                      visible={ptInstalled((ok) => !ok)}
                      cssClasses={["pill", "active"]}
                      onClicked={() => {
                        setVisible(false)
                        execAsync([
                          "bash",
                          "-c",
                          `nohup ghostty -e bash -c 'cd "$HOME/custom-os" && ./scripts/install-packet-tracer.sh; echo ""; read -p "Enter zum Schliessen..."' >/dev/null 2>&1 &`,
                        ]).catch(() => {})
                      }}
                    >
                      <label label="⬇ Cisco Packet Tracer installieren" />
                    </button>
                    <button
                      hexpand
                      visible={ptInstalled}
                      cssClasses={["list-row"]}
                      onClicked={() => {
                        setVisible(false)
                        execAsync(["bash", "-c", "nohup packettracer >/dev/null 2>&1 &"]).catch(() => {})
                      }}
                    >
                      <label label="󰛳 Cisco Packet Tracer starten" />
                    </button>
                  </box>

                  {/* Aufgaben-Dokument (.docx / .pdf / .png) direkt anhängen */}
                  <box hexpand spacing={6}>
                    <button
                      hexpand
                      cssClasses={agentCfg((c) => (c.taskFile ? ["pill", "active"] : ["list-row"]))}
                      tooltipText="Word (.docx), PDF oder Topologie-Bild anhängen (Agent liest Text & Bilder automatisch aus)"
                      onClicked={() => {
                        const dialog = new Gtk.FileDialog({ title: "Aufgaben-Dokument oder Bild wählen" })
                        const filter = new Gtk.FileFilter()
                        filter.set_name("Dokumente & Bilder (.docx, .pdf, .png, .jpg)")
                        filter.add_pattern("*.docx")
                        filter.add_pattern("*.pdf")
                        filter.add_pattern("*.png")
                        filter.add_pattern("*.jpg")
                        filter.add_pattern("*.jpeg")
                        filter.add_pattern("*.webp")
                        filter.add_pattern("*.txt")
                        const filters = new Gio.ListStore({ item_type: Gtk.FileFilter.$gtype })
                        filters.append(filter)
                        dialog.set_filters(filters)
                        const dlDir = Gio.File.new_for_path(`${GLib.get_home_dir()}/Downloads`)
                        if (dlDir.query_exists(null)) dialog.set_initial_folder(dlDir)
                        dialog.open(null, null, (_d, res) => {
                          try {
                            const file = dialog.open_finish(res)
                            const path = file?.get_path()
                            if (path) {
                              updateAgentConfig({ taskFile: path })
                              setStatusMsg(`✓ Dokument angehängt: ${path.split("/").pop()}`)
                            }
                          } catch {
                            // abgebrochen
                          }
                        })
                      }}
                    >
                      <label
                        label={agentCfg((c) =>
                          c.taskFile
                            ? `📎 ${c.taskFile.split("/").pop()}`
                            : "📎 Aufgaben-Dokument / Bild anhängen (.docx, .pdf, .png)",
                        )}
                        halign={Gtk.Align.START}
                      />
                    </button>
                    <button
                      visible={agentCfg((c) => Boolean(c.taskFile))}
                      cssClasses={["copy-btn"]}
                      tooltipText="Dokument entfernen"
                      onClicked={() => {
                        updateAgentConfig({ taskFile: "" })
                        setStatusMsg("Dokument entfernt")
                      }}
                    >
                      <label label="✕" />
                    </button>
                  </box>

                  {/* Aufgabenstellung / Prompt für den Agent */}
                  <box hexpand spacing={6}>
                    <label
                      label="Zusatz-Notiz / Aufgabe (optional)"
                      cssClasses={["card-subtitle"]}
                      hexpand
                      halign={Gtk.Align.START}
                    />
                    <button
                      cssClasses={["copy-btn"]}
                      tooltipText="Aufgabe aus der Zwischenablage einfügen"
                      onClicked={() => {
                        execAsync(["wl-paste", "--no-newline"])
                          .then((clip) => {
                            const text = clip.trim()
                            if (text) {
                              updateAgentConfig({ customPrompt: text })
                              syncPromptBuffer(text)
                              setStatusMsg("✓ Aufgabe aus Zwischenablage übernommen!")
                            }
                          })
                          .catch(() => {})
                      }}
                    >
                      <label label="📋 Einfügen" />
                    </button>
                    <button
                      cssClasses={["copy-btn"]}
                      tooltipText="Aufgabe leeren"
                      onClicked={() => {
                        updateAgentConfig({ customPrompt: "" })
                        syncPromptBuffer("")
                        setStatusMsg("Aufgabe geleert")
                      }}
                    >
                      <label label="✕" />
                    </button>
                  </box>

                  <Gtk.ScrolledWindow
                    cssClasses={["list-row"]}
                    heightRequest={92}
                    hscrollbarPolicy={Gtk.PolicyType.NEVER}
                    vscrollbarPolicy={Gtk.PolicyType.AUTOMATIC}
                  >
                    <Gtk.TextView
                      wrapMode={Gtk.WrapMode.WORD_CHAR}
                      $={(self) => {
                        const buf = self.get_buffer()
                        promptBufferRef = buf
                        buf.set_text(agentCfg.get().customPrompt || "", -1)
                        buf.connect("changed", () => {
                          if (syncingPrompt) return
                          const [start, end] = buf.get_bounds()
                          const txt = buf.get_text(start, end, false)
                          updateAgentConfig({ customPrompt: txt })
                        })
                      }}
                    />
                  </Gtk.ScrolledWindow>

                  {/* Aufnahme-Modus */}
                  <label label="Aufnahme-Modus" cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                  <box spacing={8} homogeneous>
                    <button
                      cssClasses={agentCfg((c) => (c.mode === "fullscreen" ? ["pill", "active"] : ["pill"]))}
                      onClicked={() => updateAgentConfig({ mode: "fullscreen" })}
                    >
                      <label label="Ganzer Bildschirm" />
                    </button>
                    <button
                      cssClasses={agentCfg((c) => (c.mode === "region" ? ["pill", "active"] : ["pill"]))}
                      onClicked={() => updateAgentConfig({ mode: "region" })}
                    >
                      <label label="Eigener Bereich" />
                    </button>
                  </box>

                  {/* Modell */}
                  <label label="KI-Modell" cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                  <box spacing={8} homogeneous>
                    <button
                      cssClasses={agentCfg((c) => (c.model === "gemini-3.5-flash-lite" ? ["pill", "active"] : ["pill"]))}
                      onClicked={() => updateAgentConfig({ model: "gemini-3.5-flash-lite" })}
                    >
                      <label label="Flash-Lite (günstig)" />
                    </button>
                    <button
                      cssClasses={agentCfg((c) => (c.model === "gemini-3.5-flash" ? ["pill", "active"] : ["pill"]))}
                      onClicked={() => updateAgentConfig({ model: "gemini-3.5-flash" })}
                    >
                      <label label="3.5 Flash" />
                    </button>
                    <button
                      cssClasses={agentCfg((c) => (c.model === "gemini-4-hydrogen" ? ["pill", "active"] : ["pill"]))}
                      onClicked={() => updateAgentConfig({ model: "gemini-4-hydrogen" })}
                    >
                      <label label="4 Hydrogen (neu)" />
                    </button>
                  </box>

                  {/* Hydrogen Thinking-Level (nur sichtbar bei Gemini 4 Hydrogen) */}
                  <box
                    orientation={Gtk.Orientation.VERTICAL}
                    spacing={6}
                    visible={agentCfg((c) => c.model === "gemini-4-hydrogen")}
                  >
                    <label label="Hydrogen Thinking-Level" cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                    <box spacing={8} homogeneous>
                      <button
                        cssClasses={agentCfg((c) => (c.thinkingLevel === "LOW" ? ["pill", "active"] : ["pill"]))}
                        onClicked={() => updateAgentConfig({ thinkingLevel: "LOW" })}
                      >
                        <label label="Low (schnell & günstig)" />
                      </button>
                      <button
                        cssClasses={agentCfg((c) => (c.thinkingLevel !== "LOW" ? ["pill", "active"] : ["pill"]))}
                        onClicked={() => updateAgentConfig({ thinkingLevel: "MEDIUM" })}
                      >
                        <label label="Medium (genauer)" />
                      </button>
                    </box>
                  </box>

                  {/* Max. Schritte */}
                  <label label="Maximale Schritte pro Start" cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                  <box spacing={8} homogeneous>
                    {[10, 25, 50].map((n) => (
                      <button
                        cssClasses={agentCfg((c) => (c.maxSteps === n ? ["pill", "active"] : ["pill"]))}
                        onClicked={() => updateAgentConfig({ maxSteps: n })}
                      >
                        <label label={`${n} Schritte`} />
                      </button>
                    ))}
                  </box>

                  {/* Tempo */}
                  <label label="Pause zwischen Schritten" cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                  <box spacing={8} homogeneous>
                    {[
                      { ms: 400, label: "Schnell (0.4s)" },
                      { ms: 800, label: "Normal (0.8s)" },
                      { ms: 1500, label: "Langsam (1.5s)" },
                    ].map((opt) => (
                      <button
                        cssClasses={agentCfg((c) => (c.stepDelayMs === opt.ms ? ["pill", "active"] : ["pill"]))}
                        onClicked={() => updateAgentConfig({ stepDelayMs: opt.ms })}
                      >
                        <label label={opt.label} />
                      </button>
                    ))}
                  </box>

                  {/* Automatisch absenden */}
                  <button
                    visible={agentCfg((c) => c.profile === "general")}
                    cssClasses={agentCfg((c) => (c.autoSubmit ? ["pill", "active"] : ["list-row"]))}
                    onClicked={() => updateAgentConfig({ autoSubmit: !agentCfg.get().autoSubmit })}
                  >
                    <box hexpand>
                      <label label="Am Ende automatisch auf Absenden klicken" hexpand halign={Gtk.Align.START} />
                      <label label={agentCfg((c) => (c.autoSubmit ? "An" : "Aus"))} cssClasses={["card-subtitle"]} />
                    </box>
                  </button>
                </box>
              </Gtk.ScrolledWindow>

              {/* TAB 6: Apps & Versionen */}
              <box orientation={Gtk.Orientation.VERTICAL} spacing={10} visible={tab((t) => t === "apps")}>
                <box hexpand spacing={8}>
                  <label label="Apps & Versionen" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
                  <label
                    label={appsStatus((s) =>
                      s.loading
                        ? "Prüfe…"
                        : s.totalUpdates > 0
                          ? `● ${s.totalUpdates} Update(s)`
                          : "✓ Alles aktuell",
                    )}
                    cssClasses={["card-subtitle"]}
                    valign={Gtk.Align.CENTER}
                  />
                </box>

                <box spacing={8} homogeneous>
                  <button cssClasses={["pill"]} onClicked={() => loadAppsVersions(true)}>
                    <label label={appsStatus((s) => (s.loading ? "Prüfe…" : "↻ Prüfen"))} />
                  </button>
                  <button
                    cssClasses={appsStatus((s) => (s.totalUpdates > 0 ? ["pill", "active"] : ["pill"]))}
                    onClicked={() => launchAppAction("all")}
                  >
                    <label
                      label={appsStatus((s) =>
                        s.totalUpdates > 0 ? `⬇ Alle updaten (${s.totalUpdates})` : "⬇ System & AUR updaten",
                      )}
                    />
                  </button>
                </box>

                <Gtk.ScrolledWindow
                  hscrollbarPolicy={Gtk.PolicyType.NEVER}
                  vscrollbarPolicy={Gtk.PolicyType.AUTOMATIC}
                  heightRequest={345}
                  vexpand
                >
                  <box orientation={Gtk.Orientation.VERTICAL} spacing={6} marginEnd={6}>
                    <For each={appsStatus((s) => s.featured)}>
                      {(item) => (
                        <box cssClasses={["list-row"]} spacing={8} hexpand>
                          <box orientation={Gtk.Orientation.VERTICAL} hexpand halign={Gtk.Align.START} spacing={1}>
                            <label label={item.name} halign={Gtk.Align.START} />
                            <label
                              label={
                                !item.installed
                                  ? `${item.category} · Nicht installiert`
                                  : item.hasUpdate
                                    ? `● ${item.version}  →  ${item.latest}`
                                    : `✓ ${item.version}`
                              }
                              cssClasses={["card-subtitle"]}
                              halign={Gtk.Align.START}
                              wrap
                            />
                          </box>
                          <button
                            visible={item.hasUpdate || !item.installed}
                            cssClasses={item.hasUpdate ? ["pill", "active"] : ["copy-btn"]}
                            valign={Gtk.Align.CENTER}
                            tooltipText={item.hasUpdate ? `${item.name} aktualisieren` : `${item.name} installieren`}
                            onClicked={() => launchAppAction(item.action)}
                          >
                            <label label={item.hasUpdate ? "⬇ Update" : "⬇ Install"} />
                          </button>
                        </box>
                      )}
                    </For>

                    {/* Weitere Arch-/AUR-Pakete mit Update */}
                    <box
                      orientation={Gtk.Orientation.VERTICAL}
                      spacing={6}
                      marginTop={6}
                      visible={appsStatus((s) => s.otherUpdates.length > 0)}
                    >
                      <label
                        label={appsStatus((s) => `Weitere Paket-Updates (${s.otherUpdates.length})`)}
                        cssClasses={["card-subtitle"]}
                        halign={Gtk.Align.START}
                      />
                      <For each={appsStatus((s) => s.otherUpdates)}>
                        {(upd) => (
                          <box cssClasses={["list-row"]} spacing={8} hexpand>
                            <box orientation={Gtk.Orientation.VERTICAL} hexpand halign={Gtk.Align.START}>
                              <label label={upd.name} halign={Gtk.Align.START} />
                              <label
                                label={`${upd.version}  →  ${upd.latest}  (${upd.source.toUpperCase()})`}
                                cssClasses={["card-subtitle"]}
                                halign={Gtk.Align.START}
                              />
                            </box>
                            <button
                              cssClasses={["copy-btn"]}
                              valign={Gtk.Align.CENTER}
                              onClicked={() => launchAppAction(upd.pkg)}
                            >
                              <label label="⬇ Update" />
                            </button>
                          </box>
                        )}
                      </For>
                    </box>
                  </box>
                </Gtk.ScrolledWindow>
              </box>

              {/* TAB 7: Updates & Snapshots */}
              <box orientation={Gtk.Orientation.VERTICAL} spacing={14} visible={tab((t) => t === "updates")}>
                {/* Sektion 1: System-Update */}
                <box orientation={Gtk.Orientation.VERTICAL} spacing={8}>
                  <box hexpand>
                    <label label="System-Update" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
                    <label
                      label={updateInfo((u) => (u.behind > 0 ? `● ${u.behind} neu` : `✓ ${u.current}`))}
                      cssClasses={["card-subtitle"]}
                      valign={Gtk.Align.CENTER}
                    />
                  </box>

                  <box spacing={8} homogeneous>
                    <button cssClasses={["pill"]} onClicked={() => checkUpdates(true)}>
                      <label label="↻ Prüfen" />
                    </button>
                    <button
                      cssClasses={updateInfo((u) => (u.behind > 0 ? ["pill", "active"] : ["pill"]))}
                      onClicked={runSystemUpdate}
                    >
                      <label label={updateBusy((b) => (b ? "Läuft…" : "⬇ Update starten"))} />
                    </button>
                  </box>

                  {/* Neue Commits nur anzeigen, wenn wirklich Updates da sind */}
                  <box
                    orientation={Gtk.Orientation.VERTICAL}
                    spacing={4}
                    visible={updateInfo((u) => u.updates.length > 0)}
                  >
                    <For each={updateInfo((u) => u.updates.slice(0, 3))}>
                      {(upd) => (
                        <box cssClasses={["list-row"]} spacing={6}>
                          <label label={`• ${upd.subject}`} halign={Gtk.Align.START} hexpand wrap />
                        </box>
                      )}
                    </For>
                  </box>

                  {/* Bootscreen-Button nur anzeigen, wenn ein Boot-Update ansteht */}
                  <button
                    visible={bootPending}
                    cssClasses={["pill", "active"]}
                    halign={Gtk.Align.START}
                    tooltipText="Bootscreen & Login-Image neu bauen (benötigt Passwort)"
                    onClicked={() => {
                      setBootPending(false)
                      setVisible(false)
                      execAsync([
                        "bash",
                        "-c",
                        `nohup ghostty -e bash -c 'cd "$HOME/custom-os" && ./scripts/setup-boot-and-login.sh; echo ""; read -p "Enter zum Schliessen..."' >/dev/null 2>&1 &`,
                      ]).catch(() => {})
                    }}
                  >
                    <label label="󰑓 Bootscreen neu bauen" />
                  </button>
                </box>

                {/* Sektion 2: Snapshots (Wiederherstellung) */}
                <box orientation={Gtk.Orientation.VERTICAL} spacing={8}>
                  <box hexpand>
                    <label label="Snapshots" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
                    <button
                      cssClasses={["copy-btn"]}
                      onClicked={createManualSnapshot}
                      tooltipText="Jetzt einen Sicherungspunkt erstellen"
                    >
                      <label label="+ Neu" />
                    </button>
                  </box>

                  <label
                    visible={snapshots((s) => s.length === 0)}
                    label="Noch keine Snapshots — werden vor jedem Update automatisch erstellt."
                    cssClasses={["card-subtitle"]}
                    halign={Gtk.Align.START}
                    wrap
                  />

                  <Gtk.ScrolledWindow
                    hscrollbarPolicy={Gtk.PolicyType.NEVER}
                    vscrollbarPolicy={Gtk.PolicyType.AUTOMATIC}
                    maxContentHeight={190}
                    propagateNaturalHeight
                    visible={snapshots((s) => s.length > 0)}
                  >
                    <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
                      <For each={snapshots}>
                        {(snap) => (
                          <box cssClasses={["list-row"]} spacing={8} hexpand>
                            <label
                              label={`${snap.created}  ·  ${snap.reason}`}
                              hexpand
                              halign={Gtk.Align.START}
                              tooltipText={`${snap.commit}: ${snap.subject}`}
                            />
                            <button
                              cssClasses={["copy-btn"]}
                              valign={Gtk.Align.CENTER}
                              tooltipText={`Zurückspringen auf ${snap.commit}`}
                              onClicked={() => rollbackSnapshot(snap)}
                            >
                              <label label="↺ Zurück" />
                            </button>
                          </box>
                        )}
                      </For>
                    </box>
                  </Gtk.ScrolledWindow>
                </box>
              </box>

              {/* TAB 6: System & Info */}
              <box orientation={Gtk.Orientation.VERTICAL} spacing={12} visible={tab((t) => t === "system")}>
                {/* Hero-Header */}
                <box cssClasses={["list-row"]} spacing={12} hexpand>
                  <box
                    cssClasses={["pill", "accent"]}
                    widthRequest={36}
                    heightRequest={36}
                    hexpand={false}
                    vexpand={false}
                    halign={Gtk.Align.START}
                    valign={Gtk.Align.CENTER}
                  >
                    <image
                      file={`${GLib.get_home_dir()}/.config/ags/assets/sparkle.svg`}
                      pixelSize={24}
                      hexpand
                      vexpand
                      halign={Gtk.Align.CENTER}
                      valign={Gtk.Align.CENTER}
                    />
                  </box>
                  <box orientation={Gtk.Orientation.VERTICAL} hexpand halign={Gtk.Align.START} spacing={2}>
                    <label label={sysInfo((s) => s.os)} cssClasses={["card-title"]} halign={Gtk.Align.START} />
                    <label
                      label={sysInfo((s) => `Kernel ${s.kernel}  ·  Laufzeit ${s.uptime}`)}
                      cssClasses={["card-subtitle"]}
                      halign={Gtk.Align.START}
                    />
                  </box>
                </box>

                {/* Hardware-Details */}
                <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
                  <box cssClasses={["list-row"]} spacing={8} hexpand>
                    <label label="󰌢 Gerät" cssClasses={["card-subtitle"]} />
                    <label label={sysInfo((s) => s.device)} hexpand halign={Gtk.Align.END} wrap />
                  </box>
                  <box cssClasses={["list-row"]} spacing={8} hexpand>
                    <label label="󰻠 Prozessor" cssClasses={["card-subtitle"]} />
                    <label label={sysInfo((s) => s.cpu)} hexpand halign={Gtk.Align.END} wrap />
                  </box>
                  <box cssClasses={["list-row"]} spacing={8} hexpand>
                    <label label="󰢮 Grafik" cssClasses={["card-subtitle"]} />
                    <label label={sysInfo((s) => s.gpu)} hexpand halign={Gtk.Align.END} wrap />
                  </box>

                  {/* RAM mit Balken */}
                  <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["list-row"]} spacing={5}>
                    <box hexpand>
                      <label label="󰍛 Arbeitsspeicher" cssClasses={["card-subtitle"]} hexpand halign={Gtk.Align.START} />
                      <label label={sysInfo((s) => s.ramText)} />
                    </box>
                    <levelbar minValue={0} maxValue={100} value={sysInfo((s) => s.ramPct)} cssClasses={["device-bar"]} />
                  </box>

                  {/* Speicherplatz mit Balken */}
                  <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["list-row"]} spacing={5}>
                    <box hexpand>
                      <label label="󰋊 Speicherplatz" cssClasses={["card-subtitle"]} hexpand halign={Gtk.Align.START} />
                      <label label={sysInfo((s) => s.diskText)} />
                    </box>
                    <levelbar minValue={0} maxValue={100} value={sysInfo((s) => s.diskPct)} cssClasses={["device-bar"]} />
                  </box>
                </box>

                <box spacing={8} homogeneous>
                  <button
                    cssClasses={["pill"]}
                    onClicked={() => {
                      setVisible(false)
                      execAsync([
                        "bash",
                        "-c",
                        `nohup ghostty -e nano "${GLib.get_home_dir()}/.config/custom-os/config.json" >/dev/null 2>&1 &`,
                      ]).catch(() => {})
                    }}
                  >
                    <label label="󰒓 config.json" />
                  </button>
                  <button cssClasses={["pill"]} onClicked={() => setTab("updates")}>
                    <label label="󰚰 Updates & Snapshots" />
                  </button>
                </box>

                <button
                  cssClasses={["list-row"]}
                  onClicked={() => {
                    setVisible(false)
                    execAsync(["ags", "request", "toggle-help"]).catch(() => {})
                  }}
                >
                  <label label="󰌌 Alle Tastenkürzel anzeigen (Super + H)" halign={Gtk.Align.START} />
                </button>
              </box>

              {/* Status-Zeile */}
              <label
                visible={statusMsg((m) => m.length > 0)}
                label={statusMsg}
                cssClasses={["card-subtitle"]}
                halign={Gtk.Align.START}
                wrap
              />
            </box>
          </box>
        </box>
      </box>
    </window>
  )

  void win
  return { toggle }
}
