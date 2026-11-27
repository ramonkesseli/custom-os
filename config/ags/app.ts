import app from "ags/gtk4/app"
import { createState } from "ags"
import { execAsync } from "ags/process"
import style from "./styles/style.scss"
import Bar from "./widget/Bar"
import createLauncher, { LauncherController } from "./widget/Launcher"

const [focusMode, setFocusMode] = createState(false)
let launcher: LauncherController | null = null

const toggleFocus = () => {
  const next = !focusMode.get()
  setFocusMode(next)
  if (next) {
    execAsync(["bash", "-c", "pgrep -x hyprsunset >/dev/null || nohup hyprsunset -t 4800 >/dev/null 2>&1 &"]).catch(
      () => {},
    )
  } else {
    execAsync(["pkill", "-x", "hyprsunset"]).catch(() => {})
  }
}

app.start({
  css: style,
  requestHandler(request: string, res: (response: any) => void) {
    switch (request) {
      case "toggle-launcher":
        launcher?.toggle("default")
        res("ok")
        break
      case "toggle-launcher-clipboard":
        launcher?.toggle("clipboard")
        res("ok")
        break
      case "toggle-launcher-cliphist":
        launcher?.toggle("cliphist")
        res("ok")
        break
      case "toggle-focus":
        toggleFocus()
        res("ok")
        break
      case "reload-style":
        app.apply_css(style, true)
        res("reloaded")
        break
      default:
        res(`unknown request: ${request}`)
    }
  },
  main() {
    launcher = createLauncher()

    // Statusleiste automatisch auf allen angeschlossenen Monitoren (1 oder 2) starten
    app.get_monitors().map((monitor) =>
      Bar({
        gdkmonitor: monitor,
        focusMode,
        onToggleFocus: toggleFocus,
        onOpenLauncher: () => launcher?.toggle("default"),
      }),
    )
  },
})
