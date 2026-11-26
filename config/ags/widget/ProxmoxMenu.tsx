import { Gtk } from "astal/gtk4"
import { Variable, bind } from "astal"
import { controlProxmoxGuest, fetchProxmoxStatus, ProxmoxNodeStatus } from "../lib/proxmox"

export default function ProxmoxMenu() {
  const status = Variable<ProxmoxNodeStatus>({
    online: false,
    cpuPercent: 0,
    memPercent: 0,
    guests: [],
  })

  const refresh = () => {
    fetchProxmoxStatus().then((res) => status.set(res))
  }

  refresh()
  // Alle 15 Sekunden aktualisieren
  status.poll(15000, () => {
    refresh()
    return status.get()
  })

  return (
    <menubutton
      cssClasses={bind(status).as((s) => ["pill", s.online ? "status-online" : "status-offline"])}
      onNotifyActive={(self) => self.active && refresh()}
    >
      <box spacing={6}>
        <label label={bind(status).as((s) => (s.online ? "● PVE" : "○ PVE"))} />
        <label label={bind(status).as((s) => (s.online ? `${s.cpuPercent}%` : "Off"))} cssClasses={["card-subtitle"]} />
      </box>

      <popover>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={10} widthRequest={320}>
          <box hexpand>
            <label label="Proxmox Server" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
            <button cssClasses={["copy-btn"]} onClicked={refresh}>
              <label label="↻" />
            </button>
          </box>

          <label
            halign={Gtk.Align.START}
            cssClasses={["card-subtitle"]}
            label={bind(status).as((s) =>
              s.online
                ? `Online · CPU ${s.cpuPercent}% · RAM ${s.memPercent}%`
                : `Offline (${s.error ?? "WireGuard aktiv?"})`,
            )}
          />

          <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
            {bind(status).as((s) =>
              s.guests.map((g) => (
                <box cssClasses={["list-row"]} spacing={8}>
                  <box orientation={Gtk.Orientation.VERTICAL} hexpand halign={Gtk.Align.START}>
                    <label label={`${g.name} (${g.vmid})`} halign={Gtk.Align.START} />
                    <label
                      label={g.status === "running" ? `Aktiv · CPU ${g.cpuPercent}% · RAM ${g.memPercent}%` : "Gestoppt"}
                      cssClasses={["card-subtitle"]}
                      halign={Gtk.Align.START}
                    />
                  </box>
                  <button
                    cssClasses={["copy-btn"]}
                    onClicked={() => {
                      const action = g.status === "running" ? "shutdown" : "start"
                      controlProxmoxGuest(g.type, g.vmid, action).then(() => setTimeout(refresh, 1500))
                    }}
                  >
                    <label label={g.status === "running" ? "Stop" : "Start"} />
                  </button>
                </box>
              )),
            )}
          </box>
        </box>
      </popover>
    </menubutton>
  )
}
