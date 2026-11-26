import { App } from "astal/gtk4"
import { Variable } from "astal"
import { execAsync } from "astal/process"
import style from "./styles/style.scss"
import Bar from "./widget/Bar"
import createLauncher from "./widget/Launcher"

App.start({
  css: style,
  main() {
    const focusMode = Variable(false)
    const launcher = createLauncher()

    const toggleFocus = () => {
      const next = !focusMode.get()
      focusMode.set(next)
      // Optionaler leichter Blaulichtfilter im Fokus-Modus via hyprsunset
      if (next) {
        execAsync(["bash", "-c", "pgrep -x hyprsunset >/dev/null || nohup hyprsunset -t 4800 >/dev/null 2>&1 &"]).catch(
          () => {},
        )
      } else {
        execAsync(["pkill", "-x", "hyprsunset"]).catch(() => {})
      }
    }

    // Statusleiste automatisch auf allen angeschlossenen Monitoren (1 oder 2) starten
    App.get_monitors().map((monitor) =>
      Bar({
        gdkmonitor: monitor,
        focusMode,
        onToggleFocus: toggleFocus,
        onOpenLauncher: () => launcher.toggle("default"),
      }),
    )

    // IPC-Requests von Hyprland-Keybinds (ags request ...)
    App.connect("request", (_app, request: string, respond: (res: string) => void) => {
      switch (request) {
        case "toggle-launcher":
          launcher.toggle("default")
          respond("ok")
          break
        case "toggle-launcher-clipboard":
          launcher.toggle("clipboard")
          respond("ok")
          break
        case "toggle-launcher-cliphist":
          launcher.toggle("cliphist")
          respond("ok")
          break
        case "toggle-focus":
          toggleFocus()
          respond("ok")
          break
        case "reload-style":
          App.apply_css(style, true)
          respond("reloaded")
          break
        default:
          respond(`unknown request: ${request}`)
      }
    })
  },
})
