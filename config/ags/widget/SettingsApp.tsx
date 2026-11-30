import GLib from "gi://GLib"
import Gio from "gi://Gio"
import app from "ags/gtk4/app"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import { createState, For } from "ags"
import { execAsync } from "ags/process"
import { toggleWidget, toggleWidgetSide, WidgetKey, widgetsState } from "../lib/widgets"

type SettingsTab = "appearance" | "widgets" | "network" | "display" | "system"

interface WallpaperItem {
  name: string
  path: string
}

export interface SettingsController {
  toggle: (tab?: SettingsTab) => void
}

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: "appearance", label: "󰸉 Design & Theme" },
  { id: "widgets", label: "󰕮 Desktop-Widgets" },
  { id: "network", label: "󰖩 Netzwerk & BT" },
  { id: "display", label: "󰍹 Anzeige & Akku" },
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
  const [sysInfo, setSysInfo] = createState("Lade Systeminfos…")
  const [statusMsg, setStatusMsg] = createState("")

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
    execAsync([
      "bash",
      "-c",
      `echo "OS: Custom OS (Arch Linux)"
echo "Kernel: $(uname -r)"
echo "Host: $(hostname)"
echo "CPU: $(lscpu 2>/dev/null | awk -F: '/Model name/{gsub(/^ +/,"",$2); print $2; exit}')"
echo "RAM: $(free -h | awk '/Mem:/{print $3 " / " $2}')"
echo "Disk: $(df -h / | awk 'NR==2{print $3 " / " $2 " (" $5 ")"}')"`,
    ])
      .then((out) => setSysInfo(out.trim()))
      .catch(() => setSysInfo("Systeminfo nicht verfügbar"))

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

              {/* TAB 5: System & Info */}
              <box orientation={Gtk.Orientation.VERTICAL} spacing={10} visible={tab((t) => t === "system")}>
                <label label="System & Custom-OS Dienste" cssClasses={["card-title"]} halign={Gtk.Align.START} />
                <box cssClasses={["list-row"]}>
                  <label label={sysInfo} cssClasses={["code-text"]} halign={Gtk.Align.START} selectable wrap />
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
                    <label label="󰒓 config.json bearbeiten" />
                  </button>
                  <button
                    cssClasses={["pill"]}
                    onClicked={() => {
                      setStatusMsg("Aktualisiere Custom OS (git pull)…")
                      execAsync(["bash", "-c", `cd "${GLib.get_home_dir()}/custom-os" && git pull && hyprctl reload`])
                        .then(() => setStatusMsg("✓ Custom OS ist auf dem neuesten Stand!"))
                        .catch(() => setStatusMsg("⚠️ Update fehlgeschlagen"))
                    }}
                  >
                    <label label="󰚰 Custom OS updaten" />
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
