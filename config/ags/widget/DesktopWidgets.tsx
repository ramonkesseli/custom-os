import GLib from "gi://GLib"
import app from "ags/gtk4/app"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import { createState, For } from "ags"
import { execAsync } from "ags/process"
import {
  CalendarResult,
  DeviceBattery,
  fetchCalendarEvents,
  fetchConnectedDevices,
  fetchGmailMessages,
  GmailResult,
  loadCachedCalendar,
  loadCachedGmail,
  loadQuickNoteItems,
  QuickNoteItem,
  saveQuickNoteItems,
  WidgetKey,
  WidgetSide,
  widgetsState,
} from "../lib/widgets"

interface DesktopWidgetsProps {
  gdkmonitor: Gdk.Monitor
}

const formatClock = () => {
  const now = GLib.DateTime.new_now_local()
  return {
    time: now?.format("%H:%M") ?? "",
    date: now?.format("%A, %d. %B %Y") ?? "",
  }
}

const initClock = formatClock()
const [timeStr, setTimeStr] = createState(initClock.time)
const [dateStr, setDateStr] = createState(initClock.date)

// Gemeinsamer State für alle Monitore (verhindert doppelte API-Abfragen bei 2 Monitoren)
const [cal, setCal] = createState<CalendarResult>(loadCachedCalendar())
const [gmail, setGmail] = createState<GmailResult>(loadCachedGmail())
const [devices, setDevices] = createState<DeviceBattery[]>([])
const [noteItems, setNoteItems] = createState<QuickNoteItem[]>(loadQuickNoteItems())

let pollersStarted = false

const refreshCalendar = () => {
  if (!widgetsState.get().calendar) return
  fetchCalendarEvents().then((r) => setCal(r))
}

const refreshGmail = () => {
  if (!widgetsState.get().gmail) return
  fetchGmailMessages().then((r) => setGmail(r))
}

const refreshDevices = () => {
  if (!widgetsState.get().devices) return
  fetchConnectedDevices().then((d) => setDevices(d))
}

function ensurePollersStarted() {
  if (pollersStarted) return
  pollersStarted = true

  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
    const c = formatClock()
    if (c.time !== timeStr.get()) setTimeStr(c.time)
    if (c.date !== dateStr.get()) setDateStr(c.date)
    return GLib.SOURCE_CONTINUE
  })

  // Direkt beim Boot im Hintergrund vorladen (auch schon während hyprlock aktiv ist!)
  refreshCalendar()
  refreshGmail()
  refreshDevices()

  // Falls WLAN nach dem Boot erst nach ein paar Sekunden steht: automatisch nachladen
  for (const delay of [6, 15]) {
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, delay, () => {
      refreshCalendar()
      refreshGmail()
      return GLib.SOURCE_REMOVE
    })
  }

  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 30, () => {
    refreshDevices()
    return GLib.SOURCE_CONTINUE
  })

  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 300, () => {
    refreshCalendar()
    refreshGmail()
    return GLib.SOURCE_CONTINUE
  })
}

export default function DesktopWidgets({ gdkmonitor }: DesktopWidgetsProps): Gtk.Window[] {
  ensurePollersStarted()

  const addNoteItem = (entry: Gtk.Entry) => {
    const text = entry.text.trim()
    if (!text) return
    const next: QuickNoteItem[] = [
      ...noteItems.get(),
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, text, done: false },
    ]
    setNoteItems(next)
    saveQuickNoteItems(next)
    entry.text = ""
  }

  const toggleNoteItem = (id: string) => {
    const next = noteItems.get().map((n) => (n.id === id ? { ...n, done: !n.done } : n))
    setNoteItems(next)
    saveQuickNoteItems(next)
  }

  const deleteNoteItem = (id: string) => {
    const next = noteItems.get().filter((n) => n.id !== id)
    setNoteItems(next)
    saveQuickNoteItems(next)
  }

  const openUrl = (url: string) => {
    execAsync(["google-chrome-stable", "--ozone-platform=wayland", url]).catch(() => {})
  }

  const calEvents = cal((c) => c.events)
  const gmailMsgs = gmail((g) => g.messages)

  const isShownOn = (key: WidgetKey, side: WidgetSide) =>
    widgetsState((s) => s[key] && s.sides[key] === side)

  const anyOnSide = (side: WidgetSide) =>
    widgetsState(
      (s) =>
        (s.clock && s.sides.clock === side) ||
        (s.devices && s.sides.devices === side) ||
        (s.calendar && s.sides.calendar === side) ||
        (s.gmail && s.sides.gmail === side) ||
        (s.notes && s.sides.notes === side),
    )

  const renderColumn = (side: WidgetSide) => (
    <box
      orientation={Gtk.Orientation.VERTICAL}
      spacing={12}
      marginTop={66}
      marginStart={side === "left" ? 16 : 0}
      marginEnd={side === "right" ? 16 : 0}
      widthRequest={320}
    >
      {/* 1. Minimalistische Material-3 Desktop-Uhr */}
      <box
        orientation={Gtk.Orientation.VERTICAL}
        cssClasses={["desktop-widget-card"]}
        spacing={2}
        visible={isShownOn("clock", side)}
      >
        <label label={timeStr} cssClasses={["widget-clock-big"]} halign={Gtk.Align.START} />
        <label label={dateStr} cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
      </box>

      {/* 2. Connected Devices Akku-Widget */}
      <box
        orientation={Gtk.Orientation.VERTICAL}
        cssClasses={["desktop-widget-card"]}
        spacing={8}
        visible={isShownOn("devices", side)}
      >
        <box hexpand>
          <label label="󰁹 Geräte & Akkus" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
          <button cssClasses={["copy-btn"]} onClicked={refreshDevices} tooltipText="Aktualisieren">
            <label label="↻" />
          </button>
        </box>

        <label
          visible={devices((d) => d.length === 0)}
          label="Keine Akku-Geräte erkannt (Laptop, Bluetooth oder Handy verbinden)"
          cssClasses={["card-subtitle"]}
          halign={Gtk.Align.START}
          wrap
        />

        <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
          <For each={devices}>
            {(dev) => (
              <box orientation={Gtk.Orientation.VERTICAL} spacing={4} cssClasses={["list-row"]}>
                <box hexpand spacing={6}>
                  <label label={`${dev.icon} ${dev.name}`} hexpand halign={Gtk.Align.START} />
                  <label
                    label={dev.charging ? `󰂄 ${dev.percent}%` : `${dev.percent}%`}
                    cssClasses={["card-subtitle"]}
                  />
                </box>
                <levelbar minValue={0} maxValue={100} value={dev.percent} cssClasses={["device-bar"]} />
              </box>
            )}
          </For>
        </box>
      </box>

      {/* 3. Google Kalender Widget */}
      <box
        orientation={Gtk.Orientation.VERTICAL}
        cssClasses={["desktop-widget-card"]}
        spacing={8}
        visible={isShownOn("calendar", side)}
      >
        <box hexpand spacing={6}>
          <label label="󰃭 Google Kalender" cssClasses={["card-title"]} hexpand halign={Gtk.Align.START} />
          <button cssClasses={["copy-btn"]} onClicked={refreshCalendar} tooltipText="Aktualisieren">
            <label label="↻" />
          </button>
          <button
            cssClasses={["copy-btn"]}
            onClicked={() => openUrl("https://calendar.google.com")}
            tooltipText="In Chrome öffnen"
          >
            <label label="↗" />
          </button>
        </box>

        <label
          visible={cal((c) => !c.configured)}
          label="Trage google.calendarIcalUrl in ~/.config/custom-os/config.json ein."
          cssClasses={["card-subtitle"]}
          halign={Gtk.Align.START}
          wrap
        />

        <label
          visible={cal((c) => c.configured && Boolean(c.error))}
          label={cal((c) => `⚠️ ${c.error ?? ""}`)}
          cssClasses={["card-subtitle"]}
          halign={Gtk.Align.START}
          wrap
        />

        <label
          visible={cal((c) => c.configured && !c.error && c.events.length === 0)}
          label="Keine anstehenden Termine in den nächsten 14 Tagen."
          cssClasses={["card-subtitle"]}
          halign={Gtk.Align.START}
          wrap
        />

        <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
          <For each={calEvents}>
            {(ev) => (
              <box orientation={Gtk.Orientation.VERTICAL} spacing={2} cssClasses={["list-row"]}>
                <label label={ev.title} halign={Gtk.Align.START} wrap />
                <label label={ev.when} cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
              </box>
            )}
          </For>
        </box>
      </box>

      {/* 4. Gmail Posteingang Widget */}
      <box
        orientation={Gtk.Orientation.VERTICAL}
        cssClasses={["desktop-widget-card"]}
        spacing={8}
        visible={isShownOn("gmail", side)}
      >
        <box hexpand spacing={6}>
          <label
            label={gmail((g) => (g.unreadCount > 0 ? `󰊫 Gmail (${g.unreadCount})` : "󰊫 Gmail"))}
            cssClasses={["card-title"]}
            hexpand
            halign={Gtk.Align.START}
          />
          <button cssClasses={["copy-btn"]} onClicked={refreshGmail} tooltipText="Aktualisieren">
            <label label="↻" />
          </button>
          <button
            cssClasses={["copy-btn"]}
            onClicked={() => openUrl("https://mail.google.com")}
            tooltipText="In Chrome öffnen"
          >
            <label label="↗" />
          </button>
        </box>

        <label
          visible={gmail((g) => !g.configured)}
          label="Trage google.gmailEmail & google.gmailAppPassword in ~/.config/custom-os/config.json ein."
          cssClasses={["card-subtitle"]}
          halign={Gtk.Align.START}
          wrap
        />

        <label
          visible={gmail((g) => g.configured && Boolean(g.error))}
          label={gmail((g) => `⚠️ ${g.error ?? ""}`)}
          cssClasses={["card-subtitle"]}
          halign={Gtk.Align.START}
          wrap
        />

        <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
          <For each={gmailMsgs}>
            {(m) => (
              <button cssClasses={["list-row"]} onClicked={() => openUrl("https://mail.google.com")}>
                <box orientation={Gtk.Orientation.VERTICAL} spacing={2} halign={Gtk.Align.START}>
                  <label label={m.unread ? `● ${m.subject}` : m.subject} halign={Gtk.Align.START} wrap />
                  <label label={m.from} cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                </box>
              </button>
            )}
          </For>
        </box>
      </box>

      {/* 5. Quick-Notes Liste (Enter -> neuer Punkt, Klick -> abhaken, ✕ -> löschen) */}
      <box
        orientation={Gtk.Orientation.VERTICAL}
        cssClasses={["desktop-widget-card"]}
        spacing={8}
        visible={isShownOn("notes", side)}
      >
        <label label="󱞁 Quick-Notizen" cssClasses={["card-title"]} halign={Gtk.Align.START} />
        {(() => {
          let entryRef: Gtk.Entry | null = null
          return (
            <box spacing={6}>
              <entry
                cssClasses={["search-box"]}
                hexpand
                placeholderText="Notiz tippen + Enter…"
                onActivate={(self) => addNoteItem(self)}
                $={(self) => {
                  entryRef = self
                }}
              />
              <button
                cssClasses={["copy-btn"]}
                tooltipText="Notiz hinzufügen"
                onClicked={() => {
                  if (entryRef) addNoteItem(entryRef)
                }}
              >
                <label label="+" />
              </button>
            </box>
          )
        })()}

        <label
          visible={noteItems((items) => items.length === 0)}
          label="Noch keine Einträge — oben tippen & Enter drücken."
          cssClasses={["card-subtitle"]}
          halign={Gtk.Align.START}
          wrap
        />

        <box orientation={Gtk.Orientation.VERTICAL} spacing={4}>
          <For each={noteItems}>
            {(item) => (
              <box cssClasses={["list-row"]} spacing={6} hexpand>
                <button
                  cssClasses={["copy-btn"]}
                  hexpand
                  halign={Gtk.Align.FILL}
                  onClicked={() => toggleNoteItem(item.id)}
                  tooltipText={item.done ? "Als offen markieren" : "Als erledigt markieren"}
                >
                  <label
                    label={item.done ? `✓ ${item.text}` : `• ${item.text}`}
                    cssClasses={item.done ? ["card-subtitle"] : []}
                    halign={Gtk.Align.START}
                    hexpand
                    wrap
                  />
                </button>
                <button
                  cssClasses={["copy-btn"]}
                  onClicked={() => deleteNoteItem(item.id)}
                  tooltipText="Notiz löschen"
                >
                  <label label="✕" />
                </button>
              </box>
            )}
          </For>
        </box>
      </box>
    </box>
  )

  const { TOP, LEFT, RIGHT } = Astal.WindowAnchor
  const monKey = gdkmonitor.get_connector() || String(Math.random().toString(36).slice(2, 6))

  // Zwei unabhängige Hintergrund-Spalten (Links & Rechts)
  const leftWin = (
    <window
      name={`custom-os-desktop-widgets-left-${monKey}`}
      cssClasses={["DesktopWidgets"]}
      gdkmonitor={gdkmonitor}
      layer={Astal.Layer.BOTTOM}
      exclusivity={Astal.Exclusivity.IGNORE}
      keymode={Astal.Keymode.ON_DEMAND}
      anchor={TOP | LEFT}
      visible={anyOnSide("left")}
      application={app}
    >
      {renderColumn("left")}
    </window>
  ) as Gtk.Window

  const rightWin = (
    <window
      name={`custom-os-desktop-widgets-right-${monKey}`}
      cssClasses={["DesktopWidgets"]}
      gdkmonitor={gdkmonitor}
      layer={Astal.Layer.BOTTOM}
      exclusivity={Astal.Exclusivity.IGNORE}
      keymode={Astal.Keymode.ON_DEMAND}
      anchor={TOP | RIGHT}
      visible={anyOnSide("right")}
      application={app}
    >
      {renderColumn("right")}
    </window>
  ) as Gtk.Window

  return [leftWin, rightWin]
}
