import GLib from "gi://GLib"
import app from "ags/gtk4/app"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import { createState, For } from "ags"
import { createPoll } from "ags/time"
import { execAsync } from "ags/process"
import {
  CalendarResult,
  DeviceBattery,
  fetchCalendarEvents,
  fetchConnectedDevices,
  fetchGmailMessages,
  GmailResult,
  loadQuickNotes,
  saveQuickNotes,
  WidgetKey,
  WidgetSide,
  widgetsState,
} from "../lib/widgets"

interface DesktopWidgetsProps {
  gdkmonitor: Gdk.Monitor
}

export default function DesktopWidgets({ gdkmonitor }: DesktopWidgetsProps) {
  const timeStr = createPoll("", 1000, 'date "+%H:%M"')
  const dateStr = createPoll("", 60000, 'date "+%A, %d. %B %Y"')

  const [cal, setCal] = createState<CalendarResult>({ configured: false, events: [] })
  const [gmail, setGmail] = createState<GmailResult>({ configured: false, unreadCount: 0, messages: [] })
  const [devices, setDevices] = createState<DeviceBattery[]>([])
  const [notes, setNotes] = createState(loadQuickNotes())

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

  refreshCalendar()
  refreshGmail()
  refreshDevices()

  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 30, () => {
    refreshDevices()
    return GLib.SOURCE_CONTINUE
  })

  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 300, () => {
    refreshCalendar()
    refreshGmail()
    return GLib.SOURCE_CONTINUE
  })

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

      {/* 5. Quick-Notes Scratchpad */}
      <box
        orientation={Gtk.Orientation.VERTICAL}
        cssClasses={["desktop-widget-card"]}
        spacing={8}
        visible={isShownOn("notes", side)}
      >
        <label label="󱞁 Quick-Notizen" cssClasses={["card-title"]} halign={Gtk.Align.START} />
        <entry
          cssClasses={["search-box"]}
          placeholderText="Schnelle Notiz tippen…"
          text={notes}
          onNotifyText={(self) => {
            setNotes(self.text)
            saveQuickNotes(self.text)
          }}
        />
      </box>
    </box>
  )

  const { TOP, LEFT, RIGHT } = Astal.WindowAnchor

  // Zwei unabhängige Hintergrund-Spalten (Links & Rechts)
  const leftWin = (
    <window
      name="custom-os-desktop-widgets-left"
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
  )

  const rightWin = (
    <window
      name="custom-os-desktop-widgets-right"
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
  )

  void leftWin
  void rightWin
}
