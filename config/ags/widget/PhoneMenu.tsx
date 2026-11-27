import GLib from "gi://GLib"
import { Gtk } from "ags/gtk4"
import { createState } from "ags"
import {
  autoReconnectLastPhone,
  connectPhoneWifi,
  fetchPhoneStatus,
  loadLastPhoneTarget,
  openKdeConnect,
  openPhoneStorage,
  PhoneStatus,
  switchUsbToWifi,
  togglePhoneScreen,
} from "../lib/phone"

export default function PhoneMenu() {
  const [status, setStatus] = createState<PhoneStatus>({
    connected: false,
    serial: "",
    model: "",
    transport: "none",
    screenRunning: false,
    kdeConnectId: "",
  })
  const [wifiInput, setWifiInput] = createState(loadLastPhoneTarget())
  const [feedback, setFeedback] = createState("")

  const refresh = () => {
    fetchPhoneStatus().then((res) => setStatus(res))
  }

  // Beim Start / nach Reboot automatisch letztes Handy (ADB WLAN & KDE Connect) verbinden
  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
    autoReconnectLastPhone().finally(refresh)
    return GLib.SOURCE_REMOVE
  })

  refresh()
  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 10, () => {
    refresh()
    return GLib.SOURCE_CONTINUE
  })

  const handleWifiConnect = () => {
    const addr = wifiInput.get().trim()
    if (!addr) return
    setFeedback("Verbinde…")
    connectPhoneWifi(addr)
      .then((out) => {
        setFeedback(out)
        refresh()
      })
      .catch((e) => setFeedback(`⚠️ ${String(e?.message ?? e)}`))
  }

  return (
    <menubutton
      cssClasses={status((s) => ["pill", s.connected ? "status-online" : ""])}
      onNotifyActive={(self) => self.active && refresh()}
    >
      <box spacing={6}>
        <label label={status((s) => (s.screenRunning ? "󰄜 Handy" : "󰏲 Handy"))} />
      </box>

      <popover>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={10} widthRequest={310}>
          <box hexpand spacing={6}>
            <label label="Android Handy" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
            <button cssClasses={["copy-btn"]} onClicked={refresh}>
              <label label="↻" />
            </button>
          </box>

          <label
            halign={Gtk.Align.START}
            cssClasses={["card-subtitle"]}
            wrap
            label={status((s) => {
              if (s.message) return `⚠️ ${s.message}`
              if (!s.connected) return "Nicht verbunden (USB anstecken oder WLAN-IP eingeben)"
              const mode = s.transport === "usb" ? "USB" : s.transport === "wifi" ? "WLAN (ADB)" : "KDE Connect"
              return `Verbunden: ${s.model} · ${mode}`
            })}
          />

          <box spacing={8} homogeneous>
            <button
              cssClasses={status((s) => ["pill", s.screenRunning ? "active" : ""])}
              onClicked={() => {
                togglePhoneScreen(status.get().serial || undefined)
                  .then(() => {
                    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 700, () => {
                      refresh()
                      return GLib.SOURCE_REMOVE
                    })
                  })
                  .catch((e) => setFeedback(`⚠️ ${String(e?.message ?? e)}`))
              }}
            >
              <label label={status((s) => (s.screenRunning ? "Screen beenden" : "Screen starten"))} />
            </button>

            <button
              cssClasses={["pill"]}
              onClicked={() => {
                openPhoneStorage(status.get().kdeConnectId || undefined).catch((e) =>
                  setFeedback(`⚠️ ${String(e?.message ?? e)}`),
                )
              }}
            >
              <label label="Speicher öffnen" />
            </button>
          </box>

          <box spacing={8} homogeneous>
            <button
              visible={status((s) => s.connected && s.transport === "usb")}
              cssClasses={["pill"]}
              tooltipText="Aktiviert kabelloses ADB (Port 5555) über das aktuelle USB-Kabel"
              onClicked={() => {
                setFeedback("Wechsle auf WLAN…")
                switchUsbToWifi(status.get().serial)
                  .then((msg) => {
                    setFeedback(`✓ ${msg} (Kabel kann ab)`)
                    refresh()
                  })
                  .catch((e) => setFeedback(`⚠️ ${String(e?.message ?? e)}`))
              }}
            >
              <label label="Auf WLAN umstellen" />
            </button>

            <button cssClasses={["pill"]} onClicked={openKdeConnect}>
              <label label="KDE Connect" />
            </button>
          </box>

          {/* Kabelloses ADB verbinden */}
          <box cssClasses={["search-box"]} spacing={6}>
            <entry
              hexpand
              cssClasses={["search-entry"]}
              placeholderText="WLAN ADB: IP:Port (z. B. 192.168.0.50:5555)"
              text={wifiInput}
              onNotifyText={(self) => setWifiInput(self.text)}
              onActivate={handleWifiConnect}
            />
            <button cssClasses={["copy-btn"]} onClicked={handleWifiConnect}>
              <label label="Verbinden" />
            </button>
          </box>

          <label
            visible={feedback((f) => f.length > 0)}
            label={feedback}
            cssClasses={["card-subtitle"]}
            halign={Gtk.Align.START}
            wrap
          />
        </box>
      </popover>
    </menubutton>
  )
}
