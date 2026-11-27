import GLib from "gi://GLib"
import app from "ags/gtk4/app"
import { Astal, Gtk } from "ags/gtk4"
import { createState } from "ags"
import { execAsync } from "ags/process"

export interface OsdController {
  showVolume: () => void
  showBrightness: () => void
}

export default function createOsd(): OsdController {
  const [visible, setVisible] = createState(false)
  const [icon, setIcon] = createState("󰕾")
  const [label, setLabel] = createState("50%")
  const [fraction, setFraction] = createState(0.5)
  let hideTimer = 0

  const scheduleHide = () => {
    if (hideTimer) {
      GLib.source_remove(hideTimer)
      hideTimer = 0
    }
    setVisible(true)
    hideTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1800, () => {
      setVisible(false)
      hideTimer = 0
      return GLib.SOURCE_REMOVE
    })
  }

  const showVolume = () => {
    Promise.all([
      execAsync(["pamixer", "--get-volume"]).catch(() => "0"),
      execAsync(["pamixer", "--get-mute"]).catch(() => "false"),
    ]).then(([volRaw, muteRaw]) => {
      const muted = muteRaw.trim() === "true"
      const vol = Math.max(0, Math.min(100, Number(volRaw.trim()) || 0))
      setIcon(muted ? "󰝟" : vol > 50 ? "󰕾" : vol > 0 ? "󰖀" : "󰕿")
      setLabel(muted ? "Stumm" : `${vol}%`)
      setFraction(muted ? 0 : vol / 100)
      scheduleHide()
    })
  }

  const showBrightness = () => {
    execAsync(["bash", "-c", "brightnessctl -m 2>/dev/null | cut -d, -f4 | tr -d '%' || echo 0"])
      .then((raw) => {
        const val = Math.max(0, Math.min(100, Number(raw.trim()) || 0))
        setIcon("󰃠")
        setLabel(`${val}%`)
        setFraction(val / 100)
        scheduleHide()
      })
      .catch(() => {})
  }

  const win = (
    <window
      name="custom-os-osd"
      cssClasses={["Osd"]}
      visible={visible}
      layer={Astal.Layer.OVERLAY}
      anchor={Astal.WindowAnchor.BOTTOM}
      marginBottom={48}
      application={app}
    >
      <box cssClasses={["osd-pill"]} spacing={12} widthRequest={240}>
        <label label={icon} cssClasses={["osd-icon"]} />
        <Gtk.ProgressBar hexpand valign={Gtk.Align.CENTER} fraction={fraction} cssClasses={["osd-bar"]} />
        <label label={label} cssClasses={["card-subtitle"]} widthChars={5} />
      </box>
    </window>
  )

  void win
  return { showVolume, showBrightness }
}
