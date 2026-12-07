import GLib from "gi://GLib"
import app from "ags/gtk4/app"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import { Accessor, createBinding } from "ags"
import { execAsync } from "ags/process"
import { createPoll } from "ags/time"
import Hyprland from "gi://AstalHyprland"
import ProjectsMenu from "./ProjectsMenu"
import ProxmoxMenu from "./ProxmoxMenu"
import PhoneMenu from "./PhoneMenu"
import MediaPlayer from "./MediaPlayer"
import ControlCenter from "./ControlCenter"
import NotificationCenter from "./NotificationCenter"

const WORKSPACE_LABELS: Record<number, string> = {
  1: "Coding",
  2: "Browser",
  3: "Server",
  4: "Medien",
}

interface BarProps {
  gdkmonitor: Gdk.Monitor
  focusMode: Accessor<boolean>
  onToggleFocus: () => void
  onOpenLauncher: () => void
}

export default function Bar({ gdkmonitor, focusMode, onToggleFocus, onOpenLauncher }: BarProps) {
  const hypr = Hyprland.get_default()
  const focusedWs = hypr ? createBinding(hypr, "focusedWorkspace") : null
  const clock = createPoll("", 1000, 'date "+%a, %d. %b  %H:%M"')

  const { TOP, LEFT, RIGHT } = Astal.WindowAnchor
  const monKey = gdkmonitor.get_connector() || String(Math.random().toString(36).slice(2, 6))

  return (
    <window
      visible
      name={`custom-os-bar-${monKey}`}
      cssClasses={["Bar"]}
      gdkmonitor={gdkmonitor}
      exclusivity={Astal.Exclusivity.EXCLUSIVE}
      anchor={TOP | LEFT | RIGHT}
      application={app}
    >
      <centerbox cssClasses={focusMode((f) => ["bar-container", f ? "focus-mode" : ""])}>
        {/* Links: Workspace-Pillen + Schnell-Suche */}
        <box $type="start" spacing={6} halign={Gtk.Align.START}>
          <button
            cssClasses={["pill", "accent"]}
            tooltipText="Suche & Gemini (Super + Space)"
            $={(self) => {
              const click = new Gtk.GestureClick()
              click.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
              click.set_button(Gdk.BUTTON_PRIMARY)
              click.connect("pressed", () => onOpenLauncher())
              self.add_controller(click)
            }}
          >
            <image
              file={`${GLib.get_home_dir()}/.config/ags/assets/sparkle.svg`}
              pixelSize={22}
              halign={Gtk.Align.CENTER}
              valign={Gtk.Align.CENTER}
            />
          </button>
          {[1, 2, 3, 4].map((id) => (
            <button
              cssClasses={
                focusedWs
                  ? focusedWs((fw) => (fw?.id === id ? ["ws-pill", "active"] : ["ws-pill"]))
                  : ["ws-pill"]
              }
              $={(self) => {
                const click = new Gtk.GestureClick()
                click.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
                click.set_button(Gdk.BUTTON_PRIMARY)
                click.connect("pressed", () => {
                  execAsync(["hyprctl", "dispatch", `hl.dsp.focus({ workspace = ${id} })`]).catch(() =>
                    hypr?.dispatch("workspace", String(id)),
                  )
                })
                self.add_controller(click)
              }}
            >
              <label label={WORKSPACE_LABELS[id]} />
            </button>
          ))}
        </box>

        {/* Mitte: Benachrichtigungs-Center + Uhrzeit & Kalender-Popover */}
        <box $type="center" spacing={6}>
          <NotificationCenter />
          <menubutton cssClasses={["pill"]}>
            <label label={clock} />
            <popover>
              <box orientation={Gtk.Orientation.VERTICAL} spacing={8}>
                <label label="Kalender" cssClasses={["card-title"]} halign={Gtk.Align.START} />
                <Gtk.Calendar />
              </box>
            </popover>
          </menubutton>
        </box>

        {/* Rechts: Antigravity-Projekte, Proxmox-Control, System-Controls */}
        <box $type="end" spacing={6} halign={Gtk.Align.END}>
          <box visible={focusMode((f) => !f)} spacing={6}>
            <MediaPlayer />
            <ProjectsMenu />
            <PhoneMenu />
            <ProxmoxMenu />
          </box>
          <ControlCenter focusMode={focusMode} onToggleFocus={onToggleFocus} />
        </box>
      </centerbox>
    </window>
  )
}
