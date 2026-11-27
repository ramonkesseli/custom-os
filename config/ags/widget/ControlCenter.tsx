import GLib from "gi://GLib"
import Gio from "gi://Gio"
import { Gtk } from "ags/gtk4"
import { Accessor, createState, For } from "ags"
import { execAsync } from "ags/process"
import { loadConfig } from "../lib/config"
import { toggleWidget, toggleWidgetSide, WidgetKey, widgetsState } from "../lib/widgets"

interface ControlCenterProps {
  focusMode: Accessor<boolean>
  onToggleFocus: () => void
}

interface WifiNetwork {
  ssid: string
  signal: string
  active: boolean
}

interface BtDevice {
  mac: string
  name: string
  connected: boolean
}

interface WallpaperItem {
  name: string
  path: string
}

const POWER_LABELS: Record<string, string> = {
  "power-saver": "Energiesparen",
  balanced: "Ausbalanciert",
  performance: "Leistung",
}

const WIDGET_TOGGLES: Array<{ key: WidgetKey; label: string }> = [
  { key: "clock", label: "󰥔 Desktop-Uhr" },
  { key: "devices", label: "󰁹 Geräte & Akkus" },
  { key: "calendar", label: "󰃭 Google Kalender" },
  { key: "gmail", label: "󰊫 Gmail Posteingang" },
  { key: "notes", label: "󱞁 Quick-Notizen" },
]

export default function ControlCenter({ focusMode, onToggleFocus }: ControlCenterProps) {
  const [volumeNum, setVolumeNum] = createState(50)
  const [muted, setMuted] = createState(false)
  const [brightnessNum, setBrightnessNum] = createState(80)
  const [hasBrightness, setHasBrightness] = createState(false)
  const [vpnActive, setVpnActive] = createState(false)
  const [battery, setBattery] = createState("")
  const [powerProfile, setPowerProfile] = createState("balanced")

  // Aufklappbare Sektionen im Kontrollzentrum
  const [activePanel, setActivePanel] = createState<"none" | "wifi" | "bt" | "wallpaper" | "widgets">("none")
  const [wifiList, setWifiList] = createState<WifiNetwork[]>([])
  const [btList, setBtList] = createState<BtDevice[]>([])
  const [wallpapers, setWallpapers] = createState<WallpaperItem[]>([])
  const [statusMsg, setStatusMsg] = createState("")

  const wgIface = loadConfig().wireguard.interface

  const refreshState = () => {
    execAsync(["pamixer", "--get-volume"])
      .then((v) => {
        const n = Number(v.trim())
        if (!Number.isNaN(n)) setVolumeNum(n)
      })
      .catch(() => {})

    execAsync(["pamixer", "--get-mute"])
      .then((m) => setMuted(m.trim() === "true"))
      .catch(() => {})

    execAsync(["bash", "-c", "brightnessctl -m 2>/dev/null | cut -d, -f4 | tr -d '%' || true"])
      .then((b) => {
        const n = Number(b.trim())
        if (b.trim() && !Number.isNaN(n)) {
          setHasBrightness(true)
          setBrightnessNum(n)
        } else {
          setHasBrightness(false)
        }
      })
      .catch(() => setHasBrightness(false))

    execAsync(["bash", "-c", `ip link show ${wgIface} >/dev/null 2>&1 && echo up || echo down`])
      .then((s) => setVpnActive(s.trim() === "up"))
      .catch(() => setVpnActive(false))

    execAsync([
      "bash",
      "-c",
      "bat=$(ls -d /sys/class/power_supply/BAT* 2>/dev/null | head -n 1); [ -n \"$bat\" ] && echo \"$(cat \"$bat/capacity\" 2>/dev/null):$(cat \"$bat/status\" 2>/dev/null)\" || true",
    ])
      .then((raw) => {
        const line = raw.trim()
        if (!line || !line.includes(":")) {
          setBattery("")
          return
        }
        const [capStr, stat] = line.split(":")
        const cap = Number(capStr)
        if (Number.isNaN(cap)) {
          setBattery("")
          return
        }
        const charging = stat === "Charging" || stat === "Full"
        const icon = charging
          ? "󰂄"
          : cap >= 90
            ? "󰁹"
            : cap >= 70
              ? "󰂀"
              : cap >= 50
                ? "󰁾"
                : cap >= 30
                  ? "󰁼"
                  : "󰁺"
        setBattery(`${icon} ${cap}%`)
      })
      .catch(() => {})

    execAsync(["bash", "-c", "powerprofilesctl get 2>/dev/null || echo balanced"])
      .then((p) => setPowerProfile(p.trim() || "balanced"))
      .catch(() => {})
  }

  const loadWifi = () => {
    setStatusMsg("Scanne WLAN…")
    execAsync(["bash", "-c", "nmcli -t -f ACTIVE,SIGNAL,SSID dev wifi list 2>/dev/null | head -n 12 || true"])
      .then((out) => {
        const seen = new Set<string>()
        const items: WifiNetwork[] = []
        for (const line of out.split("\n")) {
          const [active, signal, ...rest] = line.split(":")
          const ssid = rest.join(":").trim()
          if (!ssid || seen.has(ssid)) continue
          seen.add(ssid)
          items.push({ ssid, signal: signal || "0", active: active === "yes" })
        }
        setWifiList(items)
        setStatusMsg(items.length === 0 ? "Kein WLAN-Adapter gefunden (VM?)" : "")
      })
      .catch(() => setStatusMsg("nmcli nicht verfügbar"))
  }

  const loadBluetooth = () => {
    setStatusMsg("Lade Bluetooth-Geräte…")
    execAsync([
      "bash",
      "-c",
      "bluetoothctl devices 2>/dev/null | while read -r _ mac name; do conn=$(bluetoothctl info \"$mac\" 2>/dev/null | grep -q 'Connected: yes' && echo yes || echo no); echo \"$conn|$mac|$name\"; done",
    ])
      .then((out) => {
        const items: BtDevice[] = out
          .split("\n")
          .filter(Boolean)
          .map((line) => {
            const [conn, mac, ...rest] = line.split("|")
            return { mac: mac || "", name: rest.join("|").trim() || mac || "Gerät", connected: conn === "yes" }
          })
          .filter((d) => d.mac)
        setBtList(items)
        setStatusMsg(items.length === 0 ? "Keine gekoppelten Bluetooth-Geräte" : "")
      })
      .catch(() => setStatusMsg("Bluetooth nicht verfügbar"))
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
        setStatusMsg(items.length === 0 ? "Keine Bilder in ~/Pictures/Wallpapers" : "")
      })
      .catch(() => {})
  }

  const togglePanel = (panel: "wifi" | "bt" | "wallpaper" | "widgets") => {
    if (activePanel.get() === panel) {
      setActivePanel("none")
      setStatusMsg("")
      return
    }
    setActivePanel(panel)
    if (panel === "wifi") loadWifi()
    if (panel === "bt") loadBluetooth()
    if (panel === "wallpaper") loadWallpapers()
  }

  refreshState()
  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 30, () => {
    refreshState()
    return GLib.SOURCE_CONTINUE
  })

  const toggleWireguard = () => {
    const action = vpnActive.get() ? "down" : "up"
    setStatusMsg(`WireGuard (${wgIface}) wird ${action === "up" ? "gestartet" : "gestoppt"}…`)
    execAsync(["sudo", "-n", "/usr/bin/wg-quick", action, wgIface])
      .then(() => {
        setStatusMsg(`✓ WireGuard (${wgIface}): ${action === "up" ? "An" : "Aus"}`)
      })
      .catch((e) => {
        const msg = String(e?.message ?? e)
        if (msg.includes("password") || msg.includes("Passwort")) {
          setStatusMsg("⚠️ sudo-Regel für wg-quick fehlt (install.sh)")
        } else if (msg.includes("does not exist")) {
          setStatusMsg(`⚠️ /etc/wireguard/${wgIface}.conf fehlt`)
        } else {
          setStatusMsg(`⚠️ WireGuard-Fehler (${wgIface})`)
        }
      })
      .finally(() => {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => {
          refreshState()
          return GLib.SOURCE_REMOVE
        })
      })
  }

  const cyclePowerProfile = () => {
    const order = ["power-saver", "balanced", "performance"]
    const idx = order.indexOf(powerProfile.get())
    const next = order[(idx + 1) % order.length]
    execAsync(["powerprofilesctl", "set", next])
      .then(() => setPowerProfile(next))
      .catch(() => {})
  }

  return (
    <menubutton cssClasses={["pill"]} onNotifyActive={(self) => self.active && refreshState()}>
      <box spacing={8}>
        <label label={vpnActive((up) => (up ? "󰌾 WG" : "󰖩"))} />
        <label label={volumeNum((v) => `${muted.get() ? "󰝟" : "󰕾"} ${v}%`)} />
        <label visible={battery((b) => b.length > 0)} label={battery} />
      </box>

      <popover halign={Gtk.Align.END}>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={10} widthRequest={295}>
          <label label="Kontrollzentrum" cssClasses={["card-title"]} halign={Gtk.Align.START} />

          {/* Lautstärke-Slider */}
          <box spacing={8} cssClasses={["list-row"]}>
            <button
              cssClasses={["copy-btn"]}
              tooltipText="Stumm schalten"
              onClicked={() => execAsync(["pamixer", "-t"]).then(refreshState).catch(() => {})}
            >
              <label label={muted((m) => (m ? "󰝟" : "󰕾"))} />
            </button>
            <slider
              hexpand
              min={0}
              max={100}
              value={volumeNum}
              onChangeValue={(_self, _scroll, val) => {
                const clamped = Math.max(0, Math.min(100, Math.round(val)))
                setVolumeNum(clamped)
                execAsync(["pamixer", "--set-volume", String(clamped)]).catch(() => {})
                return false
              }}
            />
            <label label={volumeNum((v) => `${v}%`)} cssClasses={["card-subtitle"]} widthChars={4} />
          </box>

          {/* Helligkeits-Slider (automatisch sichtbar am Laptop) */}
          <box spacing={8} cssClasses={["list-row"]} visible={hasBrightness}>
            <label label="󰃠" />
            <slider
              hexpand
              min={5}
              max={100}
              value={brightnessNum}
              onChangeValue={(_self, _scroll, val) => {
                const clamped = Math.max(5, Math.min(100, Math.round(val)))
                setBrightnessNum(clamped)
                execAsync(["brightnessctl", "set", `${clamped}%`]).catch(() => {})
                return false
              }}
            />
            <label label={brightnessNum((b) => `${b}%`)} cssClasses={["card-subtitle"]} widthChars={4} />
          </box>

          {/* Schnell-Toggles */}
          <box spacing={8} homogeneous>
            <button
              cssClasses={vpnActive((up) => (up ? ["pill", "active"] : ["pill"]))}
              onClicked={toggleWireguard}
            >
              <label label={vpnActive((up) => (up ? "WireGuard: An" : "WireGuard: Aus"))} />
            </button>

            <button
              cssClasses={focusMode((f) => (f ? ["pill", "active"] : ["pill"]))}
              onClicked={onToggleFocus}
            >
              <label label={focusMode((f) => (f ? "Fokus: An" : "Fokus-Modus"))} />
            </button>
          </box>

          <box spacing={8} homogeneous>
            <button
              cssClasses={activePanel((p) => (p === "wifi" ? ["pill", "active"] : ["pill"]))}
              onClicked={() => togglePanel("wifi")}
            >
              <label label="󰖩 WLAN" />
            </button>
            <button
              cssClasses={activePanel((p) => (p === "bt" ? ["pill", "active"] : ["pill"]))}
              onClicked={() => togglePanel("bt")}
            >
              <label label="󰂯 Bluetooth" />
            </button>
          </box>

          <box spacing={8} homogeneous>
            <button
              cssClasses={activePanel((p) => (p === "wallpaper" ? ["pill", "active"] : ["pill"]))}
              onClicked={() => togglePanel("wallpaper")}
            >
              <label label="󰸉 Theme" />
            </button>
            <button
              cssClasses={activePanel((p) => (p === "widgets" ? ["pill", "active"] : ["pill"]))}
              onClicked={() => togglePanel("widgets")}
            >
              <label label="󰕮 Widgets" />
            </button>
          </box>

          {/* Power-Profil */}
          <button cssClasses={["pill"]} onClicked={cyclePowerProfile}>
            <label label={powerProfile((p) => `⚡ Energieprofil: ${POWER_LABELS[p] ?? p}`)} />
          </button>

          {/* Aufklappbare Desktop-Widget Einstellungen */}
          <box
            orientation={Gtk.Orientation.VERTICAL}
            spacing={6}
            visible={activePanel((p) => p === "widgets")}
          >
            <label label="Desktop-Widgets (An/Aus & Position)" cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
            {WIDGET_TOGGLES.map((item) => (
              <box spacing={6}>
                <button
                  hexpand
                  cssClasses={widgetsState((s) => (s[item.key] ? ["pill", "active"] : ["list-row"]))}
                  onClicked={() => toggleWidget(item.key)}
                >
                  <box hexpand spacing={6}>
                    <label label={item.label} hexpand halign={Gtk.Align.START} />
                    <label label={widgetsState((s) => (s[item.key] ? "An" : "Aus"))} cssClasses={["card-subtitle"]} />
                  </box>
                </button>
                <button
                  cssClasses={["copy-btn"]}
                  tooltipText="Zwischen linker und rechter Bildschirmseite wechseln"
                  onClicked={() => toggleWidgetSide(item.key)}
                >
                  <label label={widgetsState((s) => (s.sides[item.key] === "left" ? "◀ L" : "R ▶"))} />
                </button>
              </box>
            ))}
          </box>

          {/* Aufklappbares WLAN-Menü */}
          <box
            orientation={Gtk.Orientation.VERTICAL}
            spacing={6}
            visible={activePanel((p) => p === "wifi")}
          >
            <box hexpand>
              <label label="WLAN-Netzwerke" cssClasses={["card-subtitle"]} hexpand halign={Gtk.Align.START} />
              <button cssClasses={["copy-btn"]} onClicked={loadWifi}>
                <label label="↻" />
              </button>
            </box>
            <For each={wifiList}>
              {(net) => (
                <button
                  cssClasses={["list-row"]}
                  onClicked={() => {
                    setStatusMsg(`Verbinde mit ${net.ssid}…`)
                    execAsync(["nmcli", "dev", "wifi", "connect", net.ssid])
                      .then(() => {
                        setStatusMsg(`✓ Verbunden mit ${net.ssid}`)
                        loadWifi()
                      })
                      .catch(() => setStatusMsg(`⚠️ Passwort nötig – nutze nm-connection-editor`))
                  }}
                >
                  <box hexpand spacing={8}>
                    <label label={net.active ? `● ${net.ssid}` : net.ssid} hexpand halign={Gtk.Align.START} />
                    <label label={`${net.signal}%`} cssClasses={["card-subtitle"]} />
                  </box>
                </button>
              )}
            </For>
          </box>

          {/* Aufklappbares Bluetooth-Menü */}
          <box
            orientation={Gtk.Orientation.VERTICAL}
            spacing={6}
            visible={activePanel((p) => p === "bt")}
          >
            <box hexpand>
              <label label="Bluetooth-Geräte" cssClasses={["card-subtitle"]} hexpand halign={Gtk.Align.START} />
              <button cssClasses={["copy-btn"]} onClicked={loadBluetooth}>
                <label label="↻" />
              </button>
            </box>
            <For each={btList}>
              {(dev) => (
                <button
                  cssClasses={["list-row"]}
                  onClicked={() => {
                    const action = dev.connected ? "disconnect" : "connect"
                    setStatusMsg(`${dev.connected ? "Trenne" : "Verbinde"} ${dev.name}…`)
                    execAsync(["bluetoothctl", action, dev.mac])
                      .then(() => {
                        setStatusMsg("")
                        loadBluetooth()
                      })
                      .catch(() => setStatusMsg(`⚠️ Bluetooth-Aktion fehlgeschlagen`))
                  }}
                >
                  <box hexpand spacing={8}>
                    <label label={dev.connected ? `● ${dev.name}` : dev.name} hexpand halign={Gtk.Align.START} />
                    <label label={dev.connected ? "Trennen" : "Verbinden"} cssClasses={["card-subtitle"]} />
                  </box>
                </button>
              )}
            </For>
          </box>

          {/* Visueller Wallpaper- & Material-3-Theme-Picker */}
          <box
            orientation={Gtk.Orientation.VERTICAL}
            spacing={6}
            visible={activePanel((p) => p === "wallpaper")}
          >
            <box hexpand spacing={6}>
              <label label="Wallpaper & Material-3 Theme" cssClasses={["card-subtitle"]} hexpand halign={Gtk.Align.START} />
              <button
                cssClasses={["copy-btn"]}
                onClicked={() =>
                  execAsync([`${GLib.get_home_dir()}/.local/bin/custom-os-wallpaper`, "--random"]).catch(() => {})
                }
              >
                <label label="Zufall ↻" />
              </button>
            </box>
            <Gtk.ScrolledWindow
              maxContentHeight={220}
              maxContentWidth={295}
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
                      <box spacing={10} halign={Gtk.Align.START}>
                        <box
                          widthRequest={64}
                          heightRequest={36}
                          hexpand={false}
                          vexpand={false}
                          overflow={Gtk.Overflow.HIDDEN}
                          cssClasses={["wallpaper-thumb"]}
                        >
                          <Gtk.Picture
                            file={Gio.File.new_for_path(wp.path)}
                            canShrink
                            widthRequest={64}
                            heightRequest={36}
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

          <label
            visible={statusMsg((m) => m.length > 0)}
            label={statusMsg}
            cssClasses={["card-subtitle"]}
            halign={Gtk.Align.START}
            wrap
          />

          {/* System-Aktionen */}
          <box spacing={8} homogeneous>
            <button
              cssClasses={["pill"]}
              onClicked={() =>
                execAsync(["bash", "-c", "nohup hyprlock >/dev/null 2>&1 &"]).catch((e) =>
                  setStatusMsg(`⚠️ Sperren fehlgeschlagen: ${String(e?.message ?? e)}`),
                )
              }
            >
              <label label="Sperren" />
            </button>
            <button
              cssClasses={["pill"]}
              onClicked={() => {
                setStatusMsg("Starte neu…")
                execAsync([
                  "bash",
                  "-c",
                  "systemctl reboot -i 2>/dev/null || sudo -n /usr/bin/systemctl reboot -i",
                ]).catch(() => setStatusMsg("⚠️ Neustart blockiert (sudo-Regel ausführen)"))
              }}
            >
              <label label="Neustart" />
            </button>
            <button
              cssClasses={["pill"]}
              onClicked={() => {
                setStatusMsg("Fahre herunter…")
                execAsync([
                  "bash",
                  "-c",
                  "systemctl poweroff -i 2>/dev/null || sudo -n /usr/bin/systemctl poweroff -i",
                ]).catch(() => setStatusMsg("⚠️ Ausschalten blockiert (sudo-Regel ausführen)"))
              }}
            >
              <label label="Aus" />
            </button>
          </box>
        </box>
      </popover>
    </menubutton>
  )
}
