import GLib from "gi://GLib"
import { Gtk } from "ags/gtk4"
import { Accessor, createState } from "ags"
import { execAsync } from "ags/process"
import { loadConfig } from "../lib/config"

interface ControlCenterProps {
  focusMode: Accessor<boolean>
  onToggleFocus: () => void
}

export default function ControlCenter({ focusMode, onToggleFocus }: ControlCenterProps) {
  const [volume, setVolume] = createState("50%")
  const [vpnActive, setVpnActive] = createState(false)
  const [battery, setBattery] = createState("")

  const wgIface = loadConfig().wireguard.interface

  const refreshState = () => {
    execAsync(["pamixer", "--get-volume-human"])
      .then((v) => setVolume(v.trim()))
      .catch(() => {})

    execAsync(["bash", "-c", `ip link show ${wgIface} >/dev/null 2>&1 && echo up || echo down`])
      .then((s) => setVpnActive(s.trim() === "up"))
      .catch(() => setVpnActive(false))

    execAsync(["bash", "-c", "cat /sys/class/power_supply/BAT*/capacity 2>/dev/null | head -n 1 || true"])
      .then((b) => setBattery(b.trim() ? `${b.trim()}%` : ""))
      .catch(() => {})
  }

  refreshState()

  const toggleWireguard = () => {
    const cmd = vpnActive.get() ? `pkexec wg-quick down ${wgIface}` : `pkexec wg-quick up ${wgIface}`
    execAsync(["bash", "-c", cmd]).finally(() => {
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
        refreshState()
        return GLib.SOURCE_REMOVE
      })
    })
  }

  return (
    <menubutton cssClasses={["pill"]} onNotifyActive={(self) => self.active && refreshState()}>
      <box spacing={8}>
        <label label={vpnActive((up) => (up ? "󰌾 WG" : "󰖩"))} />
        <label label={volume((v) => `󰕾 ${v}`)} />
        <label visible={battery((b) => b.length > 0)} label={battery((b) => `󰁹 ${b}`)} />
      </box>

      <popover>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={10} widthRequest={280}>
          <label label="Kontrollzentrum" cssClasses={["card-title"]} halign={Gtk.Align.START} />

          <box spacing={8} homogeneous>
            <button
              cssClasses={vpnActive((up) => ["pill", up ? "active" : ""])}
              onClicked={toggleWireguard}
            >
              <label label={vpnActive((up) => (up ? "WireGuard: An" : "WireGuard: Aus"))} />
            </button>

            <button
              cssClasses={focusMode((f) => ["pill", f ? "active" : ""])}
              onClicked={onToggleFocus}
            >
              <label label={focusMode((f) => (f ? "Fokus: An" : "Fokus-Modus"))} />
            </button>
          </box>

          <box spacing={8} homogeneous>
            <button
              cssClasses={["pill"]}
              onClicked={() => execAsync(["pamixer", "-t"]).then(refreshState).catch(() => {})}
            >
              <label label="Audio Mute" />
            </button>
            <button
              cssClasses={["pill"]}
              onClicked={() => execAsync(["custom-os-wallpaper", "--random"]).catch(() => {})}
            >
              <label label="Wallpaper ↻" />
            </button>
          </box>

          <box spacing={8} homogeneous>
            <button
              cssClasses={["pill"]}
              onClicked={() => execAsync(["hyprlock"]).catch(() => {})}
            >
              <label label="Sperren" />
            </button>
            <button
              cssClasses={["pill"]}
              onClicked={() => execAsync(["systemctl", "poweroff"]).catch(() => {})}
            >
              <label label="Ausschalten" />
            </button>
          </box>
        </box>
      </popover>
    </menubutton>
  )
}
