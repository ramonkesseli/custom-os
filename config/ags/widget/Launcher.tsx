import { App, Astal, Gdk, Gtk } from "astal/gtk4"
import { Variable, bind } from "astal"
import { execAsync } from "astal/process"
import Apps from "gi://AstalApps"
import { loadConfig } from "../lib/config"
import {
  AiProvider,
  ChatMessage,
  parseMarkdownSegments,
  streamAiResponse,
  StreamHandle,
} from "../lib/ai"
import {
  evaluateMath,
  LocalResult,
  searchClipboardHistory,
  searchLocalFiles,
} from "../lib/search"

export interface LauncherController {
  toggle: (mode?: "default" | "clipboard" | "cliphist") => void
}

export default function createLauncher(): LauncherController {
  const apps = new Apps.Apps()
  const visible = Variable(false)
  const query = Variable("")
  const results = Variable<LocalResult[]>([])
  const selectedIndex = Variable(0)

  // AI-State
  const aiOpen = Variable(false)
  const aiLoading = Variable(false)
  const aiProvider = Variable<AiProvider>(loadConfig().ai.defaultProvider)
  const aiAnswer = Variable("")
  const aiHistory = Variable<ChatMessage[]>([])
  const followUpText = Variable("")
  let activeStream: StreamHandle | null = null
  let searchEntryRef: Gtk.Entry | null = null

  const copyToClipboard = (text: string) => {
    execAsync(["bash", "-c", `printf '%s' ${JSON.stringify(text)} | wl-copy`]).catch(() => {})
  }

  const resetAi = () => {
    activeStream?.cancel()
    activeStream = null
    aiOpen.set(false)
    aiLoading.set(false)
    aiAnswer.set("")
    aiHistory.set([])
    followUpText.set("")
  }

  const closeLauncher = () => {
    activeStream?.cancel()
    activeStream = null
    visible.set(false)
  }

  const askAi = (promptText: string, appendToHistory = false) => {
    const cleanPrompt = promptText.replace(/^\?\s*/, "").trim()
    if (!cleanPrompt) return

    activeStream?.cancel()
    const nextHistory: ChatMessage[] = appendToHistory
      ? [...aiHistory.get(), { role: "user", content: cleanPrompt }]
      : [{ role: "user", content: cleanPrompt }]

    aiHistory.set(nextHistory)
    aiOpen.set(true)
    aiLoading.set(true)
    aiAnswer.set("")

    let accumulated = ""
    activeStream = streamAiResponse(
      aiProvider.get(),
      nextHistory,
      (delta) => {
        accumulated += delta
        aiAnswer.set(accumulated)
      },
      () => {
        aiLoading.set(false)
        if (accumulated) {
          aiHistory.set([...nextHistory, { role: "assistant", content: accumulated }])
        }
      },
      (err) => {
        aiLoading.set(false)
        aiAnswer.set(`⚠️ ${err}`)
      },
    )
  }

  const updateLocalResults = async (raw: string) => {
    const q = raw.trim()
    selectedIndex.set(0)

    if (!q) {
      results.set([])
      return
    }

    // Direktmodus für Zwischenablage: 'cb ...'
    if (q.toLowerCase().startsWith("cb ")) {
      const clipItems = await searchClipboardHistory(q.slice(3))
      results.set(clipItems)
      return
    }

    // Direktmodus für KI: '? ...'
    if (q.startsWith("?")) {
      results.set([])
      return
    }

    const items: LocalResult[] = []

    // 1. Taschenrechner (0 ms)
    const mathVal = evaluateMath(q)
    if (mathVal !== null) {
      items.push({
        kind: "calc",
        title: `= ${mathVal}`,
        subtitle: "Enter zum Kopieren in die Zwischenablage",
        icon: "accessories-calculator-symbolic",
        onActivate: () => {
          copyToClipboard(mathVal)
          closeLauncher()
        },
      })
    }

    // 2. Apps (0 ms)
    const matchedApps = apps.fuzzy_query(q).slice(0, 5)
    for (const app of matchedApps) {
      items.push({
        kind: "app",
        title: app.name,
        subtitle: app.description || "Anwendung öffnen",
        icon: app.iconName || "application-x-executable-symbolic",
        onActivate: () => {
          app.launch()
          closeLauncher()
        },
      })
    }

    results.set(items)

    // 3. Lokale Dateien asynchron via fd anhängen
    const files = await searchLocalFiles(q)
    if (query.get().trim() === q) {
      results.set([...items, ...files].slice(0, 8))
    }
  }

  const triggerPrimaryAction = (forceAi = false) => {
    const q = query.get().trim()
    if (!q) return
    const list = results.get()

    if (forceAi || q.startsWith("?") || list.length === 0) {
      askAi(q, false)
      return
    }

    const idx = Math.min(selectedIndex.get(), list.length - 1)
    list[idx]?.onActivate()
  }

  const openInBrowser = () => {
    const firstPrompt = aiHistory.get()[0]?.content || query.get().replace(/^\?\s*/, "")
    const encoded = encodeURIComponent(firstPrompt)
    execAsync(["google-chrome-stable", "--ozone-platform=wayland", `https://gemini.google.com/app?q=${encoded}`]).catch(
      () => {},
    )
    closeLauncher()
  }

  const toggle = async (mode: "default" | "clipboard" | "cliphist" = "default") => {
    if (visible.get() && mode === "default") {
      closeLauncher()
      return
    }

    resetAi()
    query.set("")
    results.set([])
    visible.set(true)

    if (mode === "cliphist") {
      query.set("cb ")
      const clipItems = await searchClipboardHistory("")
      results.set(clipItems)
    } else if (mode === "clipboard") {
      const clip = await execAsync(["wl-paste", "--no-newline"]).catch(() => "")
      if (clip.trim()) {
        const prompt = `Erkläre oder hilf mir bei diesem Inhalt aus meiner Zwischenablage:\n\n\`\`\`\n${clip.slice(0, 3000)}\n\`\`\``
        query.set("? Zwischenablage analysieren")
        askAi(prompt, false)
      }
    }

    setTimeout(() => searchEntryRef?.grab_focus(), 30)
  }

  // Layer-Shell Overlay-Fenster erstellen
  const win = (
    <window
      name="custom-os-launcher"
      cssClasses={["Launcher"]}
      visible={bind(visible)}
      keymode={Astal.Keymode.EXCLUSIVE}
      layer={Astal.Layer.OVERLAY}
      anchor={Astal.WindowAnchor.TOP | Astal.WindowAnchor.BOTTOM | Astal.WindowAnchor.LEFT | Astal.WindowAnchor.RIGHT}
      application={App}
      onKeyPressed={(_self, keyval, _keycode, state) => {
        if (keyval === Gdk.KEY_Escape) {
          closeLauncher()
          return true
        }
        if (keyval === Gdk.KEY_Return && (state & Gdk.ModifierType.SHIFT_MASK) !== 0) {
          triggerPrimaryAction(true)
          return true
        }
        if (keyval === Gdk.KEY_Down) {
          const max = Math.max(0, results.get().length - 1)
          selectedIndex.set(Math.min(max, selectedIndex.get() + 1))
          return true
        }
        if (keyval === Gdk.KEY_Up) {
          selectedIndex.set(Math.max(0, selectedIndex.get() - 1))
          return true
        }
        return false
      }}
    >
      <box valign={Gtk.Align.START} halign={Gtk.Align.CENTER} marginTop={110}>
        <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["launcher-card"]} spacing={10}>
          {/* Eingabeleiste */}
          <box cssClasses={["search-box"]} spacing={10}>
            <label label="✦" />
            <entry
              hexpand
              cssClasses={["search-entry"]}
              placeholderText="Apps, Dateien, Rechnen oder Gemini fragen (? ...)  ·  Shift+Enter = KI"
              text={bind(query)}
              setup={(self) => {
                searchEntryRef = self
              }}
              onNotifyText={(self) => {
                query.set(self.text)
                if (!aiOpen.get()) updateLocalResults(self.text)
              }}
              onActivate={() => triggerPrimaryAction(false)}
            />
            <button
              cssClasses={["provider-toggle"]}
              tooltipText="Wechseln zwischen Gemini (Cloud) und Ollama (Proxmox)"
              onClicked={() => aiProvider.set(aiProvider.get() === "gemini" ? "ollama" : "gemini")}
            >
              <label label={bind(aiProvider).as((p) => (p === "gemini" ? "Gemini" : "Ollama"))} />
            </button>
          </box>

          {/* Lokale Treffer + automatisches Smart-Routing auf Gemini */}
          <box orientation={Gtk.Orientation.VERTICAL} spacing={4} visible={bind(aiOpen).as((open) => !open)}>
            {bind(results).as((list) =>
              list.map((item, idx) => (
                <button
                  cssClasses={bind(selectedIndex).as((sel) => ["result-item", sel === idx ? "selected" : ""])}
                  onClicked={() => item.onActivate()}
                >
                  <box spacing={10} halign={Gtk.Align.START}>
                    <image iconName={item.icon} pixelSize={20} />
                    <box orientation={Gtk.Orientation.VERTICAL}>
                      <label label={item.title} halign={Gtk.Align.START} />
                      <label label={item.subtitle} cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                    </box>
                  </box>
                </button>
              )),
            )}

            {/* Gemini-Fallback-Option (wird hervorgehoben, wenn kein lokaler Treffer passt) */}
            <button
              visible={bind(query).as((q) => q.trim().length > 0 && !q.toLowerCase().startsWith("cb "))}
              cssClasses={bind(results).as((list) => [
                "result-item",
                list.length === 0 ? "ai-trigger" : "",
              ])}
              onClicked={() => triggerPrimaryAction(true)}
            >
              <box spacing={10} halign={Gtk.Align.START}>
                <label label="✦" />
                <box orientation={Gtk.Orientation.VERTICAL}>
                  <label
                    halign={Gtk.Align.START}
                    label={bind(aiProvider).as((p) =>
                      p === "gemini" ? "Gemini fragen" : "Lokales Ollama (Proxmox) fragen",
                    )}
                  />
                  <label
                    halign={Gtk.Align.START}
                    cssClasses={["card-subtitle"]}
                    label={bind(query).as((q) => `„${q.replace(/^\?\s*/, "")}“ · Shift + Enter`)}
                  />
                </box>
              </box>
            </button>
          </box>

          {/* Ausklappbare Material-3 KI-Antwortkarte */}
          <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["ai-response-card"]} spacing={10} visible={bind(aiOpen)}>
            <box hexpand>
              <label
                hexpand
                halign={Gtk.Align.START}
                cssClasses={["card-title"]}
                label={bind(aiLoading).as((loading) =>
                  loading
                    ? `${aiProvider.get() === "gemini" ? "Gemini" : "Ollama"} antwortet…`
                    : `${aiProvider.get() === "gemini" ? "Gemini" : "Ollama"} Antwort`,
                )}
              />
              <button cssClasses={["copy-btn"]} onClicked={openInBrowser}>
                <label label="Im Browser öffnen ↗" />
              </button>
            </box>

            <Gtk.ScrolledWindow maxContentHeight={360} propagateNaturalHeight>
              <box orientation={Gtk.Orientation.VERTICAL} spacing={8}>
                {bind(aiAnswer).as((ans) =>
                  parseMarkdownSegments(ans || "…").map((seg) =>
                    seg.type === "code" ? (
                      <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["code-block"]} spacing={6}>
                        <box hexpand>
                          <label label={seg.language || "code"} cssClasses={["card-subtitle"]} hexpand halign={Gtk.Align.START} />
                          <button cssClasses={["copy-btn"]} onClicked={() => copyToClipboard(seg.content)}>
                            <label label="Kopieren" />
                          </button>
                        </box>
                        <label
                          label={seg.content}
                          cssClasses={["code-text"]}
                          halign={Gtk.Align.START}
                          selectable
                          wrap
                        />
                      </box>
                    ) : (
                      <label label={seg.content} cssClasses={["ai-prose"]} halign={Gtk.Align.START} selectable wrap />
                    ),
                  ),
                )}
              </box>
            </Gtk.ScrolledWindow>

            {/* Follow-up-Eingabefeld */}
            <box cssClasses={["search-box"]} spacing={8}>
              <entry
                hexpand
                cssClasses={["search-entry"]}
                placeholderText="Rückfrage stellen…"
                text={bind(followUpText)}
                onNotifyText={(self) => followUpText.set(self.text)}
                onActivate={() => {
                  const q = followUpText.get().trim()
                  if (q) {
                    followUpText.set("")
                    askAi(q, true)
                  }
                }}
              />
              <button
                cssClasses={["copy-btn"]}
                onClicked={() => {
                  const q = followUpText.get().trim()
                  if (q) {
                    followUpText.set("")
                    askAi(q, true)
                  }
                }}
              >
                <label label="Senden" />
              </button>
            </box>
          </box>
        </box>
      </box>
    </window>
  )

  void win
  return { toggle }
}
