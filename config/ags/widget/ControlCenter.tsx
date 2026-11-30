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
  signal: number
  active: boolean
  secured: boolean
  saved: boolean
}

interface BtDevice {
  mac: string
  name: string
  connected: boolean
  paired: boolean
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

  // Live-Status für WLAN & Bluetooth
  const [wifiEnabled, setWifiEnabled] = createState(true)
  const [activeWifi, setActiveWifi] = createState("")
  const [wifiPwTarget, setWifiPwTarget] = createState("")
  const [wifiPwInput, setWifiPwInput] = createState("")
  const [btPowered, setBtPowered] = createState(true)
  const [activeBt, setActiveBt] = createState("")
  const [btScanning, setBtScanning] = createState(false)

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

    execAsync(["bash", "-c", "nmcli radio wifi 2>/dev/null || echo enabled"])
      .then((r) => setWifiEnabled(r.trim() === "enabled"))
      .catch(() => {})

    execAsync([
      "bash",
      "-c",
      "nmcli -t -f ACTIVE,SSID dev wifi 2>/dev/null | awk -F: '$1==\"yes\"{print $2; exit}' || true",
    ])
      .then((s) => setActiveWifi(s.trim()))
      .catch(() => {})

    execAsync(["bash", "-c", "bluetoothctl show 2>/dev/null | grep -q 'Powered: yes' && echo yes || echo no"])
      .then((p) => setBtPowered(p.trim() === "yes"))
      .catch(() => {})

    execAsync([
      "bash",
      "-c",
      "bluetoothctl devices Connected 2>/dev/null | head -n 1 | cut -d' ' -f3- || true",
    ])
      .then((b) => setActiveBt(b.trim()))
      .catch(() => {})
  }

  const loadWifi = (rescan = false) => {
    setStatusMsg(rescan ? "Suche WLAN-Netzwerke…" : "Lade WLAN…")
    const cmd = rescan
      ? "nmcli dev wifi rescan 2>/dev/null || true; sleep 1; nmcli -t -f NAME connection show 2>/dev/null | sed 's/^/SAVED:/'; nmcli -t -f ACTIVE,SIGNAL,SECURITY,SSID dev wifi list 2>/dev/null | head -n 20"
      : "nmcli -t -f NAME connection show 2>/dev/null | sed 's/^/SAVED:/'; nmcli -t -f ACTIVE,SIGNAL,SECURITY,SSID dev wifi list 2>/dev/null | head -n 20"

    execAsync(["bash", "-c", cmd])
      .then((out) => {
        const savedSet = new Set<string>()
        const seen = new Set<string>()
        const items: WifiNetwork[] = []
        let current = ""

        for (const line of out.split("\n")) {
          if (line.startsWith("SAVED:")) {
            savedSet.add(line.slice(6).trim())
            continue
          }
          const parts = line.split(":")
          if (parts.length < 4) continue
          const active = parts[0] === "yes"
          const signal = Number(parts[1]) || 0
          const security = parts[2] || ""
          const ssid = parts.slice(3).join(":").trim()
          if (!ssid || seen.has(ssid)) continue
          seen.add(ssid)
          if (active) current = ssid
          items.push({
            ssid,
            signal,
            active,
            secured: security.length > 0 && security !== "--",
            saved: savedSet.has(ssid),
          })
        }

        items.sort((a, b) => Number(b.active) - Number(a.active) || Number(b.saved) - Number(a.saved) || b.signal - a.signal)
        setActiveWifi(current)
        setWifiList(items)
        setStatusMsg(items.length === 0 ? "Kein WLAN gefunden" : "")
      })
      .catch(() => setStatusMsg("nmcli nicht verfügbar"))
  }

  const connectWifiWithPassword = (ssid: string, password: string) => {
    if (!ssid) return
    setStatusMsg(`Verbinde mit ${ssid}…`)
    const args = password
      ? ["nmcli", "dev", "wifi", "connect", ssid, "password", password]
      : ["nmcli", "dev", "wifi", "connect", ssid]
    execAsync(args)
      .then(() => {
        setWifiPwTarget("")
        setWifiPwInput("")
        setStatusMsg(`✓ Verbunden mit ${ssid}`)
        refreshState()
        loadWifi(false)
      })
      .catch(() => {
        setStatusMsg(`⚠️ Verbindung fehlgeschlagen (Passwort prüfen)`)
      })
  }

  const disconnectWifi = () => {
    const cur = activeWifi.get()
    if (!cur) return
    setStatusMsg(`Trenne ${cur}…`)
    execAsync(["nmcli", "con", "down", cur])
      .then(() => {
        setStatusMsg(`Getrennt von ${cur}`)
        refreshState()
        loadWifi(false)
      })
      .catch(() => setStatusMsg("⚠️ Trennen fehlgeschlagen"))
  }

  const toggleWifiRadio = () => {
    const next = wifiEnabled.get() ? "off" : "on"
    execAsync(["nmcli", "radio", "wifi", next])
      .then(() => {
        setWifiEnabled(next === "on")
        if (next === "on") {
          GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => {
            loadWifi(true)
            return GLib.SOURCE_REMOVE
          })
        } else {
          setActiveWifi("")
          setWifiList([])
        }
      })
      .catch(() => {})
  }

  const loadBluetooth = () => {
    execAsync([
      "bash",
      "-c",
      "bluetoothctl devices 2>/dev/null | while read -r _ mac name; do info=$(bluetoothctl info \"$mac\" 2>/dev/null); conn=$(echo \"$info\" | grep -q 'Connected: yes' && echo yes || echo no); pair=$(echo \"$info\" | grep -q 'Paired: yes' && echo yes || echo no); echo \"$conn|$pair|$mac|$name\"; done",
    ])
      .then((out) => {
        const items: BtDevice[] = out
          .split("\n")
          .filter(Boolean)
          .map((line) => {
            const [conn, pair, mac, ...rest] = line.split("|")
            return {
              mac: mac || "",
              name: rest.join("|").trim() || mac || "Gerät",
              connected: conn === "yes",
              paired: pair === "yes",
            }
          })
          .filter((d) => d.mac)
          .sort((a, b) => Number(b.connected) - Number(a.connected) || Number(b.paired) - Number(a.paired))
        setBtList(items)
        const firstConn = items.find((d) => d.connected)
        setActiveBt(firstConn ? firstConn.name : "")
        if (items.length === 0) setStatusMsg("Keine Geräte – klicke auf 'Scannen'")
      })
      .catch(() => setStatusMsg("Bluetooth nicht verfügbar"))
  }

  const scanBluetooth = () => {
    if (btScanning.get()) return
    setBtScanning(true)
    setStatusMsg("Suche Bluetooth-Geräte (6 Sek.)…")
    execAsync(["bash", "-c", "bluetoothctl --timeout 6 scan on >/dev/null 2>&1 || true"])
      .finally(() => {
        setBtScanning(false)
        setStatusMsg("")
        loadBluetooth()
      })
  }

  const toggleBtPower = () => {
    const next = btPowered.get() ? "off" : "on"
    execAsync(["bluetoothctl", "power", next])
      .then(() => {
        setBtPowered(next === "on")
        if (next === "on") {
          GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
            loadBluetooth()
            return GLib.SOURCE_REMOVE
          })
        } else {
          setActiveBt("")
          setBtList([])
        }
      })
      .catch(() => {})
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
              <label
                maxWidthChars={14}
                label={activeWifi((ssid) =>
                  !wifiEnabled.get() ? "󰖪 WLAN: Aus" : ssid ? `󰖩 ${ssid.slice(0, 12)}` : "󰖩 WLAN",
                )}
              />
            </button>
            <button
              cssClasses={activePanel((p) => (p === "bt" ? ["pill", "active"] : ["pill"]))}
              onClicked={() => togglePanel("bt")}
            >
              <label
                maxWidthChars={14}
                label={activeBt((name) =>
                  !btPowered.get() ? "󰂲 BT: Aus" : name ? `󰂱 ${name.slice(0, 11)}` : "󰂯 Bluetooth",
                )}
              />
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
            spacing={8}
            visible={activePanel((p) => p === "wifi")}
          >
            <box hexpand spacing={6}>
              <label label="WLAN" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
              <button cssClasses={["copy-btn"]} onClicked={toggleWifiRadio}>
                <label label={wifiEnabled((en) => (en ? "Aus" : "An"))} />
              </button>
              <button cssClasses={["copy-btn"]} onClicked={() => loadWifi(true)} tooltipText="Neu scannen">
                <label label="↻" />
              </button>
            </box>

            {/* Aktuelle Verbindung klar hervorgehoben */}
            <box cssClasses={["pill", "active"]} spacing={8} visible={activeWifi((s) => s.length > 0)}>
              <label label={activeWifi((s) => `● ${s}`)} hexpand halign={Gtk.Align.START} />
              <button cssClasses={["copy-btn"]} onClicked={disconnectWifi}>
                <label label="Trennen" />
              </button>
            </box>

            {/* Inline Passwort-Eingabe für neue verschlüsselte WLANs */}
            <box
              orientation={Gtk.Orientation.VERTICAL}
              spacing={6}
              cssClasses={["list-row"]}
              visible={wifiPwTarget((t) => t.length > 0)}
            >
              <box hexpand spacing={6}>
                <label
                  label={wifiPwTarget((t) => `Passwort für „${t}“`)}
                  cssClasses={["card-subtitle"]}
                  hexpand
                  halign={Gtk.Align.START}
                />
                <button
                  cssClasses={["copy-btn"]}
                  onClicked={() => {
                    setWifiPwTarget("")
                    setWifiPwInput("")
                  }}
                >
                  <label label="✕" />
                </button>
              </box>
              <box cssClasses={["search-box"]} spacing={6}>
                <entry
                  hexpand
                  visibility={false}
                  cssClasses={["search-entry"]}
                  placeholderText="WLAN-Passwort eingeben…"
                  text={wifiPwInput}
                  onNotifyText={(self) => setWifiPwInput(self.text)}
                  onActivate={() => connectWifiWithPassword(wifiPwTarget.get(), wifiPwInput.get())}
                />
                <button
                  cssClasses={["copy-btn"]}
                  onClicked={() => connectWifiWithPassword(wifiPwTarget.get(), wifiPwInput.get())}
                >
                  <label label="OK" />
                </button>
              </box>
            </box>

            <Gtk.ScrolledWindow
              maxContentHeight={200}
              maxContentWidth={295}
              propagateNaturalHeight
              hscrollbarPolicy={Gtk.PolicyType.NEVER}
            >
              <box orientation={Gtk.Orientation.VERTICAL} spacing={5}>
                <For each={wifiList}>
                  {(net) => {
                    const sigIcon =
                      net.signal >= 75 ? "󰤨" : net.signal >= 50 ? "󰤥" : net.signal >= 25 ? "󰤢" : "󰤟"
                    return (
                      <button
                        cssClasses={net.active ? ["pill", "active"] : ["list-row"]}
                        onClicked={() => {
                          if (net.active) {
                            disconnectWifi()
                            return
                          }
                          if (net.saved || !net.secured) {
                            setWifiPwTarget("")
                            connectWifiWithPassword(net.ssid, "")
                          } else {
                            setWifiPwTarget(net.ssid)
                            setWifiPwInput("")
                            setStatusMsg("")
                          }
                        }}
                      >
                        <box hexpand spacing={8}>
                          <label label={sigIcon} />
                          <box orientation={Gtk.Orientation.VERTICAL} hexpand halign={Gtk.Align.START}>
                            <label label={net.ssid} halign={Gtk.Align.START} />
                            <label
                              label={
                                net.active
                                  ? "Verbunden · Klick zum Trennen"
                                  : net.saved
                                    ? "Gespeichert · 1-Klick-Verbindung"
                                    : net.secured
                                      ? "󰌾 Passwort erforderlich"
                                      : "Offenes Netzwerk"
                              }
                              cssClasses={["card-subtitle"]}
                              halign={Gtk.Align.START}
                            />
                          </box>
                          <label label={`${net.signal}%`} cssClasses={["card-subtitle"]} />
                        </box>
                      </button>
                    )
                  }}
                </For>
              </box>
            </Gtk.ScrolledWindow>
          </box>

          {/* Aufklappbares Bluetooth-Menü */}
          <box
            orientation={Gtk.Orientation.VERTICAL}
            spacing={8}
            visible={activePanel((p) => p === "bt")}
          >
            <box hexpand spacing={6}>
              <label label="Bluetooth" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
              <button cssClasses={["copy-btn"]} onClicked={toggleBtPower}>
                <label label={btPowered((on) => (on ? "Aus" : "An"))} />
              </button>
              <button cssClasses={["copy-btn"]} onClicked={scanBluetooth}>
                <label label={btScanning((s) => (s ? "Sucht…" : "Scannen"))} />
              </button>
              <button
                cssClasses={["copy-btn"]}
                tooltipText="Erweiterter Bluetooth-Manager (Blueman)"
                onClicked={() => execAsync(["bash", "-c", "nohup blueman-manager >/dev/null 2>&1 &"]).catch(() => {})}
              >
                <label label="⚙" />
              </button>
            </box>

            {/* Aktuelles Bluetooth-Gerät klar hervorgehoben */}
            <box cssClasses={["pill", "active"]} spacing={8} visible={activeBt((b) => b.length > 0)}>
              <label label={activeBt((b) => `● Verbunden: ${b}`)} hexpand halign={Gtk.Align.START} />
            </box>

            <Gtk.ScrolledWindow
              maxContentHeight={200}
              maxContentWidth={295}
              propagateNaturalHeight
              hscrollbarPolicy={Gtk.PolicyType.NEVER}
            >
              <box orientation={Gtk.Orientation.VERTICAL} spacing={5}>
                <For each={btList}>
                  {(dev) => (
                    <button
                      cssClasses={dev.connected ? ["pill", "active"] : ["list-row"]}
                      onClicked={() => {
                        if (dev.connected) {
                          setStatusMsg(`Trenne ${dev.name}…`)
                          execAsync(["bluetoothctl", "disconnect", dev.mac])
                            .then(() => {
                              setStatusMsg(`Getrennt: ${dev.name}`)
                              refreshState()
                              loadBluetooth()
                            })
                            .catch(() => setStatusMsg("⚠️ Trennen fehlgeschlagen"))
                        } else if (dev.paired) {
                          setStatusMsg(`Verbinde ${dev.name}…`)
                          execAsync(["bluetoothctl", "connect", dev.mac])
                            .then(() => {
                              setStatusMsg(`✓ Verbunden: ${dev.name}`)
                              refreshState()
                              loadBluetooth()
                            })
                            .catch(() => setStatusMsg("⚠️ Verbinden fehlgeschlagen (Gerät an?)"))
                        } else {
                          setStatusMsg(`Kopple ${dev.name}…`)
                          execAsync([
                            "bash",
                            "-c",
                            `bluetoothctl pair ${dev.mac} && bluetoothctl trust ${dev.mac} && bluetoothctl connect ${dev.mac}`,
                          ])
                            .then(() => {
                              setStatusMsg(`✓ Gekoppelt & verbunden: ${dev.name}`)
                              refreshState()
                              loadBluetooth()
                            })
                            .catch(() => setStatusMsg("⚠️ Koppeln fehlgeschlagen – probier ⚙ Blueman"))
                        }
                      }}
                    >
                      <box hexpand spacing={8}>
                        <label label={dev.connected ? "󰂱" : "󰂯"} />
                        <box orientation={Gtk.Orientation.VERTICAL} hexpand halign={Gtk.Align.START}>
                          <label label={dev.name} halign={Gtk.Align.START} />
                          <label
                            label={
                              dev.connected
                                ? "Verbunden · Klick zum Trennen"
                                : dev.paired
                                  ? "Gekoppelt · Klick zum Verbinden"
                                  : "Neu gefunden · Klick zum Koppeln"
                            }
                            cssClasses={["card-subtitle"]}
                            halign={Gtk.Align.START}
                          />
                        </box>
                      </box>
                    </button>
                  )}
                </For>
              </box>
            </Gtk.ScrolledWindow>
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
