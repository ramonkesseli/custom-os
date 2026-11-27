import GLib from "gi://GLib"
import { Gtk } from "ags/gtk4"
import { createState, For } from "ags"
import {
  controlProxmoxGuest,
  fetchProxmoxStatus,
  openProxmoxGuestSsh,
  openProxmoxHostSsh,
  ProxmoxNodeStatus,
} from "../lib/proxmox"

export default function ProxmoxMenu() {
  const [status, setStatus] = createState<ProxmoxNodeStatus>({
    online: false,
    cpuPercent: 0,
    memPercent: 0,
    guests: [],
  })

  const refresh = () => {
    fetchProxmoxStatus().then((res) => setStatus(res))
  }

  refresh()
  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 15, () => {
    refresh()
    return GLib.SOURCE_CONTINUE
  })

  const guests = status((s) => s.guests)

  return (
    <menubutton
      cssClasses={status((s) => ["pill", s.online ? "status-online" : "status-offline"])}
      onNotifyActive={(self) => self.active && refresh()}
    >
      <box spacing={6}>
        <label label={status((s) => (s.online ? "● PVE" : "○ PVE"))} />
        <label label={status((s) => (s.online ? `${s.cpuPercent}%` : "Off"))} cssClasses={["card-subtitle"]} />
      </box>

      <popover>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={10} widthRequest={320}>
          <box hexpand spacing={6}>
            <label label="Proxmox Server" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
            <button cssClasses={["copy-btn"]} tooltipText="SSH auf Proxmox-Host" onClicked={openProxmoxHostSsh}>
              <label label=" Host" />
            </button>
            <button cssClasses={["copy-btn"]} onClicked={refresh}>
              <label label="↻" />
            </button>
          </box>

          <label
            halign={Gtk.Align.START}
            cssClasses={["card-subtitle"]}
            label={status((s) =>
              s.online
                ? `Online · CPU ${s.cpuPercent}% · RAM ${s.memPercent}%`
                : `Offline (${s.error ?? "WireGuard aktiv?"})`,
            )}
          />

          <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
            <For each={guests}>
              {(g) => (
                <box cssClasses={["list-row"]} spacing={8}>
                  <button
                    hexpand
                    cssClasses={["flat"]}
                    tooltipText="SSH-Terminal öffnen"
                    onClicked={() => openProxmoxGuestSsh(g)}
                  >
                    <box orientation={Gtk.Orientation.VERTICAL} halign={Gtk.Align.START}>
                      <label label={`${g.name} (${g.vmid})`} halign={Gtk.Align.START} />
                      <label
                        label={
                          g.status === "running"
                            ? `Aktiv · CPU ${g.cpuPercent}% · RAM ${g.memPercent}%`
                            : g.status === "stopped"
                              ? "Gestoppt"
                              : "Unbekannt"
                        }
                        cssClasses={["card-subtitle"]}
                        halign={Gtk.Align.START}
                      />
                    </box>
                  </button>
                  <button
                    cssClasses={["copy-btn"]}
                    tooltipText="SSH-Terminal öffnen"
                    onClicked={() => openProxmoxGuestSsh(g)}
                  >
                    <label label="" />
                  </button>
                  <button
                    cssClasses={["copy-btn"]}
                    onClicked={() => {
                      const action = g.status === "running" ? "shutdown" : "start"
                      controlProxmoxGuest(g.type, g.vmid, action)
                        .then(() => {
                          GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
                            refresh()
                            return GLib.SOURCE_REMOVE
                          })
                        })
                        .catch((e) =>
                          setStatus((prev) => ({
                            ...prev,
                            online: false,
                            error: String(e?.message ?? e),
                          })),
                        )
                    }}
                  >
                    <label label={g.status === "running" ? "Stop" : "Start"} />
                  </button>
                </box>
              )}
            </For>
          </box>
        </box>
      </popover>
    </menubutton>
  )
}
