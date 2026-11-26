import { App, Astal, Gdk, Gtk } from "astal/gtk4"
import { Variable, bind } from "astal"
import Hyprland from "gi://AstalHyprland"
import ProjectsMenu from "./ProjectsMenu"
import ProxmoxMenu from "./ProxmoxMenu"
import ControlCenter from "./ControlCenter"

const WORKSPACE_LABELS: Record<number, string> = {
  1: "Coding",
  2: "Browser",
  3: "Server",
  4: "Medien",
}

interface BarProps {
  gdkmonitor: Gdk.Monitor
  focusMode: Variable<boolean>
  onToggleFocus: () => void
  onOpenLauncher: () => void
}

export default function Bar({ gdkmonitor, focusMode, onToggleFocus, onOpenLauncher }: BarProps) {
  const hypr = Hyprland.get_default()
  const clock = Variable("").poll(1000, 'date "+%a, %d. %b  %H:%M"')

  const { TOP, LEFT, RIGHT } = Astal.WindowAnchor

  return (
    <window
      visible
      name="custom-os-bar"
      cssClasses={["Bar"]}
      gdkmonitor={gdkmonitor}
      exclusivity={Astal.Exclusivity.EXCLUSIVE}
      anchor={TOP | LEFT | RIGHT}
      application={App}
    >
      <centerbox cssClasses={bind(focusMode).as((f) => ["bar-container", f ? "focus-mode" : ""])}>
        {/* Links: Workspace-Pillen + Schnell-Suche */}
        <box spacing={6} halign={Gtk.Align.START}>
          <button cssClasses={["pill", "accent"]} onClicked={onOpenLauncher} tooltipText="Suche & Gemini (Super + Space)">
            <label label="✦" />
          </button>
          {[1, 2, 3, 4].map((id) => (
            <button
              cssClasses={bind(hypr, "focusedWorkspace").as((fw) => [
                "ws-pill",
                fw?.id === id ? "active" : "",
              ])}
              onClicked={() => hypr.dispatch("workspace", String(id))}
            >
              <label label={WORKSPACE_LABELS[id]} />
            </button>
          ))}
        </box>

        {/* Mitte: Uhrzeit & Kalender-Popover */}
        <menubutton cssClasses={["pill"]}>
          <label label={bind(clock)} />
          <popover>
            <box orientation={Gtk.Orientation.VERTICAL} spacing={8}>
              <label label="Kalender" cssClasses={["card-title"]} halign={Gtk.Align.START} />
              <Gtk.Calendar />
            </box>
          </popover>
        </menubutton>

        {/* Rechts: Antigravity-Projekte, Proxmox-Control, System-Controls */}
        <box spacing={6} halign={Gtk.Align.END}>
          <box visible={bind(focusMode).as((f) => !f)} spacing={6}>
            <ProjectsMenu />
            <ProxmoxMenu />
          </box>
          <ControlCenter focusMode={focusMode} onToggleFocus={onToggleFocus} />
        </box>
      </centerbox>
    </window>
  )
}
