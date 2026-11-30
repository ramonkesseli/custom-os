import GLib from "gi://GLib"
import { Gtk } from "ags/gtk4"
import { createState, For } from "ags"
import { execAsync } from "ags/process"
import Notifd from "gi://AstalNotifd"
import { openNotificationApp } from "../lib/notifAction"

interface HistoryItem {
  id: number
  appName: string
  desktopEntry: string
  summary: string
  body: string
  time: string
}

export default function NotificationCenter() {
  const [history, setHistory] = createState<HistoryItem[]>([])
  const [unread, setUnread] = createState(0)
  const [updateCount, setUpdateCount] = createState(0)

  const updateBin = `${GLib.get_home_dir()}/custom-os/scripts/update-manager.sh`

  const checkUpdatesQuiet = () => {
    execAsync(["bash", updateBin, "check"])
      .then((out) => {
        const parsed = JSON.parse(out)
        if (parsed?.ok) {
          const prev = updateCount.get()
          const next = Number(parsed.behind ?? 0)
          setUpdateCount(next)
          if (next > prev && next > 0) {
            execAsync([
              "notify-send",
              "-a",
              "Custom OS Update",
              `Custom OS Update verfügbar (${next})`,
              "Klicke hier zum Öffnen der Update-Einstellungen",
            ]).catch(() => {})
          }
        }
      })
      .catch(() => {})
  }

  // Direkt 8s nach Start & dann alle 3 Minuten leise nach Updates suchen
  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 8, () => {
    checkUpdatesQuiet()
    return GLib.SOURCE_REMOVE
  })
  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 180, () => {
    checkUpdatesQuiet()
    return GLib.SOURCE_CONTINUE
  })

  try {
    const notifd = Notifd.get_default()
    notifd.connect("notified", (_self, id: number) => {
      const n = notifd.get_notification(id)
      if (!n) return
      const now = GLib.DateTime.new_now_local()
      const time = now ? now.format("%H:%M") ?? "" : ""
      const item: HistoryItem = {
        id,
        appName: n.appName || "System",
        desktopEntry: (n as any).desktopEntry || "",
        summary: n.summary || "Benachrichtigung",
        body: (n.body || "").slice(0, 160),
        time,
      }
      setHistory((prev) => [item, ...prev.filter((x) => x.id !== id)].slice(0, 20))
      setUnread((c) => c + 1)
    })
  } catch {
    // AstalNotifd nicht verfügbar
  }

  const removeItem = (id: number) => {
    setHistory((prev) => prev.filter((x) => x.id !== id))
  }

  const clearAll = () => {
    setHistory([])
    setUnread(0)
  }

  const openUpdatesSettings = () => {
    execAsync(["ags", "request", "toggle-settings-updates"]).catch(() => {})
  }

  let popoverRef: Gtk.Popover | null = null

  const pillLabel = createState("󰂚")
  const [labelText, setLabelText] = pillLabel

  const syncPillLabel = () => {
    const upd = updateCount.get()
    const u = unread.get()
    if (upd > 0 && u > 0) {
      setLabelText(`󰚰 ${upd}  ·  󰂚 ${u}`)
    } else if (upd > 0) {
      setLabelText(`󰚰 ${upd} Update`)
    } else if (u > 0) {
      setLabelText(`󰂚 ${u}`)
    } else {
      setLabelText("󰂚")
    }
  }

  unread.subscribe(syncPillLabel)
  updateCount.subscribe(syncPillLabel)

  const hasAlert = createState(false)
  const [alertActive, setAlertActive] = hasAlert
  const syncAlert = () => setAlertActive(updateCount.get() > 0 || unread.get() > 0)
  unread.subscribe(syncAlert)
  updateCount.subscribe(syncAlert)

  return (
    <menubutton
      cssClasses={alertActive((a) => (a ? ["pill", "active"] : ["pill"]))}
      tooltipText="Benachrichtigungen & Updates"
    >
      <label label={labelText} />
      <popover
        $={(self) => {
          popoverRef = self
          self.connect("show", () => {
            setUnread(0)
            checkUpdatesQuiet()
          })
        }}
      >
        <box orientation={Gtk.Orientation.VERTICAL} spacing={10} widthRequest={320}>
          {/* Header */}
          <box hexpand spacing={8}>
            <label label="Benachrichtigungen" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
            <button
              cssClasses={["copy-btn"]}
              visible={history((h) => h.length > 0)}
              onClicked={clearAll}
              tooltipText="Alle löschen"
            >
              <label label="Leeren" />
            </button>
          </box>

          {/* Update-Banner (nur sichtbar wenn neue Updates auf GitHub liegen) */}
          <box
            cssClasses={["list-row"]}
            spacing={8}
            hexpand
            visible={updateCount((c) => c > 0)}
          >
            <box orientation={Gtk.Orientation.VERTICAL} hexpand halign={Gtk.Align.START}>
              <label
                label={updateCount((c) => `󰚰 ${c} neue(s) Custom-OS Update(s)`)}
                halign={Gtk.Align.START}
              />
              <label
                label="In Einstellungen mit 1 Klick installieren"
                cssClasses={["card-subtitle"]}
                halign={Gtk.Align.START}
              />
            </box>
            <button
              cssClasses={["pill", "active"]}
              valign={Gtk.Align.CENTER}
              onClicked={() => {
                popoverRef?.popdown()
                openUpdatesSettings()
              }}
            >
              <label label="Öffnen" />
            </button>
          </box>

          {/* Leerzustand */}
          <label
            visible={history((h) => h.length === 0)}
            label="Alles ruhig — keine neuen Nachrichten."
            cssClasses={["card-subtitle"]}
            halign={Gtk.Align.START}
            wrap
          />

          {/* Scrollbare Nachrichten-Liste */}
          <Gtk.ScrolledWindow
            hscrollbarPolicy={Gtk.PolicyType.NEVER}
            vscrollbarPolicy={Gtk.PolicyType.AUTOMATIC}
            maxContentHeight={280}
            propagateNaturalHeight
            visible={history((h) => h.length > 0)}
          >
            <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
              <For each={history}>
                {(item) => (
                  <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["list-row"]} spacing={3}>
                    <box hexpand spacing={6}>
                      <label
                        label={`${item.appName}  ·  ${item.time}`}
                        cssClasses={["card-subtitle"]}
                        hexpand
                        halign={Gtk.Align.START}
                      />
                      <button
                        cssClasses={["copy-btn"]}
                        onClicked={() => removeItem(item.id)}
                        tooltipText="Entfernen"
                      >
                        <label label="✕" />
                      </button>
                    </box>
                    <button
                      cssClasses={["copy-btn"]}
                      halign={Gtk.Align.FILL}
                      tooltipText="Klicken zum Öffnen der App"
                      onClicked={() => {
                        popoverRef?.popdown()
                        openNotificationApp(item.id, item.appName, item.desktopEntry)
                        removeItem(item.id)
                      }}
                    >
                      <box orientation={Gtk.Orientation.VERTICAL} spacing={2} hexpand halign={Gtk.Align.START}>
                        <label label={item.summary} halign={Gtk.Align.START} wrap />
                        <label
                          visible={item.body.length > 0}
                          label={item.body}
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
          </Gtk.ScrolledWindow>
        </box>
      </popover>
    </menubutton>
  )
}
