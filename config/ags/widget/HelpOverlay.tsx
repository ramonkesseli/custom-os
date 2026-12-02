import app from "ags/gtk4/app"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import { createState } from "ags"

export interface HelpOverlayController {
  toggle: () => void
}

const SECTIONS: { title: string; items: [string, string][] }[] = [
  {
    title: "Suche, KI & Homelab",
    items: [
      ["Super + Space", "Spotlight, Homelab & Gemini/Ollama"],
      ["Super + Shift + Space", "Zwischenablage mit KI analysieren"],
      ["Super + V", "Clipboard-Verlauf (cliphist)"],
      ["Super + H", "Diese Shortcut-Übersicht"],
    ],
  },
  {
    title: "Apps & Geräte",
    items: [
      ["Super + Return", "Terminal (Ghostty)"],
      ["Super + A", "Antigravity öffnen"],
      ["Super + B", "Google Chrome"],
      ["Super + E", "Dateimanager (Nautilus)"],
      ["Super + P", "Android Screen (scrcpy) an/aus"],
    ],
  },
  {
    title: "Fenster & Workspaces",
    items: [
      ["Super + Q", "Aktives Fenster schließen"],
      ["Super + F / Super + T", "Vollbild / Schwebend (Floating)"],
      ["Super + 1–4", "Workspace wechseln (Coding/Browser/Server/Medien)"],
      ["Super + Shift + 1–4", "Fenster auf Workspace verschieben"],
      ["Super + Pfeiltasten", "Fensterfokus bewegen"],
    ],
  },
  {
    title: "Capture, Design & System",
    items: [
      ["Super + Shift + S", "Screenshot (direkt in Zwischenablage)"],
      ["Super + Shift + A", "Screenshot direkt an Gemini senden"],
      ["Super + Shift + G", "Auto-Agent starten / stoppen"],
      ["Super + Shift + R", "Bildschirmaufnahme starten / stoppen"],
      ["Super + W", "Zufälliges Wallpaper + Material-3 Theme"],
      ["Super + D", "Fokus- / Deep-Work-Modus"],
      ["Super + L", "Sperrbildschirm (hyprlock)"],
    ],
  },
]

export default function createHelpOverlay(): HelpOverlayController {
  const [visible, setVisible] = createState(false)

  const toggle = () => setVisible(!visible.get())

  const win = (
    <window
      name="custom-os-help"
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
      }}
    >
      <box valign={Gtk.Align.CENTER} halign={Gtk.Align.CENTER}>
        <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["launcher-card"]} spacing={14} widthRequest={660}>
          <box hexpand>
            <label label="Custom OS — Tastenkürzel" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
            <button cssClasses={["copy-btn"]} onClicked={() => setVisible(false)}>
              <label label="Esc ✕" />
            </button>
          </box>

          <box orientation={Gtk.Orientation.VERTICAL} spacing={10}>
            {SECTIONS.map((sec) => (
              <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["list-row"]} spacing={6}>
                <label label={sec.title} cssClasses={["card-title"]} halign={Gtk.Align.START} />
                {sec.items.map(([keys, desc]) => (
                  <box hexpand spacing={12}>
                    <label label={keys} cssClasses={["kbd-badge"]} halign={Gtk.Align.START} />
                    <label label={desc} cssClasses={["card-subtitle"]} hexpand halign={Gtk.Align.END} />
                  </box>
                ))}
              </box>
            ))}
          </box>
        </box>
      </box>
    </window>
  )

  void win
  return { toggle }
}
