import GLib from "gi://GLib"
import app from "ags/gtk4/app"
import { Astal, Gtk } from "ags/gtk4"
import { createState, For } from "ags"
import Notifd from "gi://AstalNotifd"
import { openNotificationApp } from "../lib/notifAction"

interface ToastItem {
  id: number
  appName: string
  desktopEntry: string
  summary: string
  body: string
}

export default function NotificationPopups() {
  const [toasts, setToasts] = createState<ToastItem[]>([])

  const dismiss = (id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }

  try {
    const notifd = Notifd.get_default()
    notifd.connect("notified", (_self, id: number) => {
      const n = notifd.get_notification(id)
      if (!n) return
      const item: ToastItem = {
        id,
        appName: n.appName || "System",
        desktopEntry: (n as any).desktopEntry || "",
        summary: n.summary || "Benachrichtigung",
        body: (n.body || "").slice(0, 220),
      }
      setToasts((prev) => [item, ...prev.filter((t) => t.id !== id)].slice(0, 4))

      GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 5, () => {
        dismiss(id)
        return GLib.SOURCE_REMOVE
      })
    })

    notifd.connect("resolved", (_self, id: number) => dismiss(id))
  } catch {
    // AstalNotifd nicht verfügbar – stumm ignorieren
  }

  return (
    <window
      name="custom-os-notifications"
      cssClasses={["Notifications"]}
      visible={toasts((list) => list.length > 0)}
      layer={Astal.Layer.OVERLAY}
      anchor={Astal.WindowAnchor.TOP | Astal.WindowAnchor.RIGHT}
      marginTop={58}
      marginRight={14}
      application={app}
    >
      <box orientation={Gtk.Orientation.VERTICAL} spacing={8} widthRequest={330}>
        <For each={toasts}>
          {(toast) => (
            <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["notif-card"]} spacing={4}>
              <box hexpand spacing={8}>
                <label
                  label={toast.appName}
                  cssClasses={["card-subtitle"]}
                  hexpand
                  halign={Gtk.Align.START}
                />
                <button cssClasses={["copy-btn"]} onClicked={() => dismiss(toast.id)}>
                  <label label="✕" />
                </button>
              </box>
              <button
                cssClasses={["copy-btn"]}
                halign={Gtk.Align.FILL}
                tooltipText="Klicken zum Öffnen der App"
                onClicked={() => {
                  openNotificationApp(toast.id, toast.appName, toast.desktopEntry)
                  dismiss(toast.id)
                }}
              >
                <box orientation={Gtk.Orientation.VERTICAL} spacing={3} hexpand halign={Gtk.Align.START}>
                  <label label={toast.summary} cssClasses={["card-title"]} halign={Gtk.Align.START} wrap />
                  <label
                    visible={toast.body.length > 0}
                    label={toast.body}
                    cssClasses={["card-subtitle"]}
                    halign={Gtk.Align.START}
                    wrap
                  />
                </box>
              </button>
            </box>
          )}
        </For>
      </box>
    </window>
  )
}
