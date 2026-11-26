import { Gtk } from "astal/gtk4"
import { Variable, bind } from "astal"
import { execAsync } from "astal/process"
import { loadConfig } from "../lib/config"

interface ControlCenterProps {
  focusMode: Variable<boolean>
  onToggleFocus: () => void
}

export default function ControlCenter({ focusMode, onToggleFocus }: ControlCenterProps) {
  const volume = Variable("50%")
  const vpnActive = Variable(false)
  const battery = Variable("")

  const wgIface = loadConfig().wireguard.interface

  const refreshState = () => {
    execAsync(["pamixer", "--get-volume-human"])
      .then((v) => volume.set(v.trim()))
      .catch(() => {})

    execAsync(["bash", "-c", `ip link show ${wgIface} >/dev/null 2>&1 && echo up || echo down`])
      .then((s) => vpnActive.set(s.trim() === "up"))
      .catch(() => vpnActive.set(false))

    execAsync(["bash", "-c", "cat /sys/class/power_supply/BAT*/capacity 2>/dev/null | head -n 1 || true"])
      .then((b) => battery.set(b.trim() ? `${b.trim()}%` : ""))
      .catch(() => {})
  }

  refreshState()

  const toggleWireguard = () => {
    const cmd = vpnActive.get() ? `pkexec wg-quick down ${wgIface}` : `pkexec wg-quick up ${wgIface}`
    execAsync(["bash", "-c", cmd]).finally(() => setTimeout(refreshState, 600))
  }

  return (
    <menubutton cssClasses={["pill"]} onNotifyActive={(self) => self.active && refreshState()}>
      <box spacing={8}>
        <label label={bind(vpnActive).as((up) => (up ? "󰌾 WG" : "󰖩"))} />
        <label label={bind(volume).as((v) => `󰕾 ${v}`)} />
        <label visible={bind(battery).as((b) => b.length > 0)} label={bind(battery).as((b) => `󰁹 ${b}`)} />
      </box>

      <popover>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={10} widthRequest={280}>
          <label label="Kontrollzentrum" cssClasses={["card-title"]} halign={Gtk.Align.START} />

          <box spacing={8} homogeneous>
            <button
              cssClasses={bind(vpnActive).as((up) => ["pill", up ? "active" : ""])}
              onClicked={toggleWireguard}
            >
              <label label={bind(vpnActive).as((up) => (up ? "WireGuard: An" : "WireGuard: Aus"))} />
            </button>

            <button
              cssClasses={bind(focusMode).as((f) => ["pill", f ? "active" : ""])}
              onClicked={onToggleFocus}
            >
              <label label={bind(focusMode).as((f) => (f ? "Fokus: An" : "Fokus-Modus"))} />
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
