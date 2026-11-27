import GLib from "gi://GLib"
import { Gtk } from "ags/gtk4"
import { createState } from "ags"
import { execAsync } from "ags/process"

interface MediaState {
  active: boolean
  playing: boolean
  title: string
  artist: string
  player: string
}

export default function MediaPlayer() {
  const [media, setMedia] = createState<MediaState>({
    active: false,
    playing: false,
    title: "",
    artist: "",
    player: "",
  })

  const refresh = () => {
    execAsync([
      "bash",
      "-c",
      "playerctl metadata --format '{{status}}||{{title}}||{{artist}}||{{playerName}}' 2>/dev/null || true",
    ])
      .then((out) => {
        const line = out.trim()
        if (!line) {
          setMedia({ active: false, playing: false, title: "", artist: "", player: "" })
          return
        }
        const [status, title, artist, player] = line.split("||")
        if (!title || (status !== "Playing" && status !== "Paused")) {
          setMedia({ active: false, playing: false, title: "", artist: "", player: "" })
          return
        }
        setMedia({
          active: true,
          playing: status === "Playing",
          title: title.trim(),
          artist: (artist || "").trim(),
          player: (player || "").trim(),
        })
      })
      .catch(() => setMedia({ active: false, playing: false, title: "", artist: "", player: "" }))
  }

  refresh()
  GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
    refresh()
    return GLib.SOURCE_CONTINUE
  })

  const runPlayerCtl = (cmd: string) => {
    execAsync(["playerctl", cmd])
      .then(() => {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
          refresh()
          return GLib.SOURCE_REMOVE
        })
      })
      .catch(() => {})
  }

  return (
    <menubutton visible={media((m) => m.active)} cssClasses={["pill", "media-pill"]}>
      <box spacing={6}>
        <label label={media((m) => (m.playing ? "󰎈" : "󰏤"))} />
        <label
          label={media((m) => (m.title.length > 22 ? `${m.title.slice(0, 22)}…` : m.title))}
          cssClasses={["card-subtitle"]}
        />
      </box>

      <popover>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={10} widthRequest={280}>
          <label
            label={media((m) => m.player ? m.player.toUpperCase() : "MEDIEN")}
            cssClasses={["card-subtitle"]}
            halign={Gtk.Align.START}
          />
          <label
            label={media((m) => m.title)}
            cssClasses={["card-title"]}
            halign={Gtk.Align.START}
            wrap
          />
          <label
            visible={media((m) => m.artist.length > 0)}
            label={media((m) => m.artist)}
            cssClasses={["card-subtitle"]}
            halign={Gtk.Align.START}
            wrap
          />

          <box spacing={8} homogeneous>
            <button cssClasses={["pill"]} onClicked={() => runPlayerCtl("previous")}>
              <label label="󰒮" />
            </button>
            <button cssClasses={["pill", "active"]} onClicked={() => runPlayerCtl("play-pause")}>
              <label label={media((m) => (m.playing ? "󰏤 Pause" : "󰐊 Play"))} />
            </button>
            <button cssClasses={["pill"]} onClicked={() => runPlayerCtl("next")}>
              <label label="󰒭" />
            </button>
          </box>
        </box>
      </popover>
    </menubutton>
  )
}
