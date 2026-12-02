import GLib from "gi://GLib"
import Pango from "gi://Pango"
import app from "ags/gtk4/app"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import { createState, For } from "ags"
import { execAsync } from "ags/process"
import Apps from "gi://AstalApps"
import { loadConfig } from "../lib/config"
import {
  AiProvider,
  ChatMessage,
  markdownToPango,
  parseMarkdownSegments,
  streamAiResponse,
  StreamHandle,
} from "../lib/ai"
import {
  evaluateMath,
  LocalResult,
  searchClipboardHistory,
  searchHomelabLinks,
  searchLocalFiles,
} from "../lib/search"

export interface LauncherController {
  toggle: (mode?: "default" | "clipboard" | "cliphist" | "screenshot") => void
}

export default function createLauncher(): LauncherController {
  const apps = new Apps.Apps()
  const [visible, setVisible] = createState(false)
  const [query, setQuery] = createState("")
  const [results, setResults] = createState<LocalResult[]>([])
  const [selectedIndex, setSelectedIndex] = createState(0)

  // AI-State
  const [aiOpen, setAiOpen] = createState(false)
  const [aiLoading, setAiLoading] = createState(false)
  const [aiProvider, setAiProvider] = createState<AiProvider>(loadConfig().ai.defaultProvider)
  const [aiAnswer, setAiAnswer] = createState("")
  const [aiHistory, setAiHistory] = createState<ChatMessage[]>([])
  const [followUpText, setFollowUpText] = createState("")
  let activeStream: StreamHandle | null = null
  let searchEntryRef: Gtk.Entry | null = null
  let cardRef: Gtk.Box | null = null
  let resultsScrollRef: Gtk.ScrolledWindow | null = null
  let resultsBoxRef: Gtk.Box | null = null

  const scrollSelectedIntoView = (idx: number) => {
    const scroll = resultsScrollRef
    const box = resultsBoxRef
    if (!scroll || !box) return
    const vadj = scroll.get_vadjustment()
    if (!vadj) return

    let child: Gtk.Widget | null = box.get_first_child()
    let i = 0
    while (child && i < idx) {
      child = child.get_next_sibling()
      i++
    }
    if (!child) return

    const [ok, rect] = child.compute_bounds(box)
    if (!ok) return

    const itemTop = rect.get_y()
    const itemBottom = itemTop + rect.get_height()
    const viewTop = vadj.get_value()
    const viewBottom = viewTop + vadj.get_page_size()

    if (itemBottom > viewBottom) {
      vadj.set_value(itemBottom - vadj.get_page_size() + 6)
    } else if (itemTop < viewTop) {
      vadj.set_value(Math.max(0, itemTop - 6))
    }
  }

  const copyToClipboard = (text: string) => {
    execAsync(["bash", "-c", `printf '%s' ${JSON.stringify(text)} | wl-copy`]).catch(() => {})
  }

  const [aiMessages, setAiMessages] = createState<ChatMessage[]>([])
  let aiScrollRef: Gtk.ScrolledWindow | null = null

  const scrollAiToBottom = () => {
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      if (aiScrollRef) {
        const vadj = aiScrollRef.get_vadjustment()
        vadj.set_value(Math.max(0, vadj.get_upper() - vadj.get_page_size()))
      }
      return GLib.SOURCE_REMOVE
    })
  }

  const resetAi = () => {
    activeStream?.cancel()
    activeStream = null
    setAiOpen(false)
    setAiLoading(false)
    setAiAnswer("")
    setAiHistory([])
    setAiMessages([])
    setFollowUpText("")
  }

  const closeLauncher = () => {
    activeStream?.cancel()
    activeStream = null
    setVisible(false)
  }

  const askAi = (promptText: string, appendToHistory = false, imageBase64?: string, displayLabel?: string) => {
    const cleanPrompt = promptText.replace(/^\?\s*/, "").trim()
    if (!cleanPrompt) return

    activeStream?.cancel()
    const userMsg: ChatMessage = {
      role: "user",
      content: cleanPrompt,
      ...(imageBase64 ? { imageBase64, imageMimeType: "image/png" } : {}),
    }
    const nextHistory: ChatMessage[] = appendToHistory ? [...aiHistory.get(), userMsg] : [userMsg]

    const displayUserMsg: ChatMessage = {
      role: "user",
      content: displayLabel || cleanPrompt,
    }
    const nextDisplay: ChatMessage[] = appendToHistory ? [...aiMessages.get(), displayUserMsg] : [displayUserMsg]

    setAiHistory(nextHistory)
    setAiMessages([...nextDisplay, { role: "assistant", content: "…" }])
    setAiOpen(true)
    setAiLoading(true)
    setAiAnswer("")
    scrollAiToBottom()

    let accumulated = ""
    activeStream = streamAiResponse(
      aiProvider.get(),
      nextHistory,
      (delta) => {
        accumulated += delta
        setAiAnswer(accumulated)
        setAiMessages([...nextDisplay, { role: "assistant", content: accumulated }])
        scrollAiToBottom()
      },
      () => {
        setAiLoading(false)
        if (accumulated) {
          setAiHistory([...nextHistory, { role: "assistant", content: accumulated }])
          setAiMessages([...nextDisplay, { role: "assistant", content: accumulated }])
          scrollAiToBottom()
        }
      },
      (err) => {
        setAiLoading(false)
        const errMsg = `⚠️ ${err}`
        setAiAnswer(errMsg)
        setAiMessages([...nextDisplay, { role: "assistant", content: errMsg }])
        scrollAiToBottom()
      },
    )
  }

  const getAllAppsResults = (): LocalResult[] => {
    const seen = new Set<string>()
    return apps
      .get_list()
      .filter((a) => {
        if (!a?.name || seen.has(a.name)) return false
        seen.add(a.name)
        return true
      })
      .sort((a, b) => a.name.localeCompare(b.name, "de"))
      .map((appItem) => ({
        kind: "app" as const,
        title: appItem.name,
        subtitle: appItem.description || "Anwendung öffnen",
        icon: appItem.iconName || "application-x-executable-symbolic",
        onActivate: () => {
          appItem.launch()
          closeLauncher()
        },
      }))
  }

  const updateLocalResults = async (raw: string) => {
    const q = raw.trim()
    setSelectedIndex(0)

    if (!q) {
      setResults(getAllAppsResults())
      return
    }

    if (q.toLowerCase().startsWith("cb ")) {
      const clipItems = await searchClipboardHistory(q.slice(3))
      setResults(clipItems)
      return
    }

    if (q.startsWith("?")) {
      setResults([])
      return
    }

    const items: LocalResult[] = []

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

    const homelabHits = searchHomelabLinks(q, closeLauncher)
    items.push(...homelabHits)

    const matchedApps = apps.fuzzy_query(q).slice(0, 8)
    for (const appItem of matchedApps) {
      items.push({
        kind: "app",
        title: appItem.name,
        subtitle: appItem.description || "Anwendung öffnen",
        icon: appItem.iconName || "application-x-executable-symbolic",
        onActivate: () => {
          appItem.launch()
          closeLauncher()
        },
      })
    }

    setResults(items)

    const files = await searchLocalFiles(q)
    if (query.get().trim() === q) {
      setResults([...items, ...files].slice(0, 12))
    }
  }

  const triggerPrimaryAction = (forceAi = false) => {
    const q = query.get().trim()
    const list = results.get()

    if (!q) {
      if (list.length > 0) {
        const idx = Math.min(selectedIndex.get(), list.length - 1)
        list[idx]?.onActivate()
      }
      return
    }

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

  const toggle = async (mode: "default" | "clipboard" | "cliphist" | "screenshot" = "default") => {
    if (visible.get() && mode === "default") {
      closeLauncher()
      return
    }

    resetAi()
    apps.reload()
    setQuery("")
    setSelectedIndex(0)
    setResults(mode === "default" ? getAllAppsResults() : [])
    setVisible(true)

    if (mode === "cliphist") {
      setQuery("cb ")
      const clipItems = await searchClipboardHistory("")
      setResults(clipItems)
    } else if (mode === "clipboard") {
      const clip = await execAsync(["wl-paste", "--no-newline"]).catch(() => "")
      if (clip.trim()) {
        const prompt = `Erkläre oder hilf mir bei diesem Inhalt aus meiner Zwischenablage:\n\n\`\`\`\n${clip.slice(0, 3000)}\n\`\`\``
        setQuery("? Zwischenablage analysieren")
        askAi(prompt, false)
      }
    } else if (mode === "screenshot") {
      setAiProvider("gemini")
      const b64 = (await execAsync(["base64", "-w", "0", "/tmp/custom-os-gemini-shot.png"]).catch(() => "")).trim()
      if (b64) {
        const prompt =
          "Analysiere diesen Screenshot. Wenn es eine Aufgabe, Frage oder ein Problem ist (z. B. Schule, Mathe, Informatik, Text), löse sie Schritt für Schritt klar, kurz und übersichtlich auf Deutsch. Wenn es Code oder ein Fehler ist, erkläre Ursache und Lösung."
        setQuery("? Screenshot analysieren")
        askAi(prompt, false, b64, "📸 Screenshot analysieren")
      }
    }

    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
      searchEntryRef?.grab_focus()
      return GLib.SOURCE_REMOVE
    })
  }

  const aiSegments = aiAnswer((ans) => parseMarkdownSegments(ans || "…"))

  const win = (
    <window
      name="custom-os-launcher"
      cssClasses={["Launcher"]}
      visible={visible}
      keymode={Astal.Keymode.EXCLUSIVE}
      layer={Astal.Layer.OVERLAY}
      anchor={Astal.WindowAnchor.TOP | Astal.WindowAnchor.BOTTOM | Astal.WindowAnchor.LEFT | Astal.WindowAnchor.RIGHT}
      application={app}
      $={(self) => {
        const ctrl = new Gtk.EventControllerKey()
        ctrl.connect("key-pressed", (_c, keyval, _keycode, state) => {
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
            const next = Math.min(max, selectedIndex.get() + 1)
            setSelectedIndex(next)
            scrollSelectedIntoView(next)
            return true
          }
          if (keyval === Gdk.KEY_Up) {
            const next = Math.max(0, selectedIndex.get() - 1)
            setSelectedIndex(next)
            scrollSelectedIntoView(next)
            return true
          }
          return false
        })
        self.add_controller(ctrl)

        const click = new Gtk.GestureClick()
        click.connect("pressed", (_g, _n, x, y) => {
          if (!cardRef) return
          const [ok, rect] = cardRef.compute_bounds(self)
          if (ok) {
            const inside =
              x >= rect.get_x() &&
              x <= rect.get_x() + rect.get_width() &&
              y >= rect.get_y() &&
              y <= rect.get_y() + rect.get_height()
            if (!inside) closeLauncher()
          }
        })
        self.add_controller(click)
      }}
    >
      <box valign={Gtk.Align.START} halign={Gtk.Align.CENTER} marginTop={72}>
        <box
          orientation={Gtk.Orientation.VERTICAL}
          cssClasses={["launcher-card"]}
          spacing={10}
          $={(self) => {
            cardRef = self
          }}
        >
          {/* Eingabeleiste */}
          <box cssClasses={["search-box"]} spacing={10}>
            <label label="✦" />
            <entry
              hexpand
              cssClasses={["search-entry"]}
              placeholderText="Apps, Dateien, Rechnen oder Gemini fragen (? ...)  ·  Shift+Enter = KI"
              text={query}
              $={(self) => {
                searchEntryRef = self
              }}
              onNotifyText={(self) => {
                setQuery(self.text)
                if (!aiOpen.get()) updateLocalResults(self.text)
              }}
              onActivate={() => triggerPrimaryAction(false)}
            />
            <button
              cssClasses={["provider-toggle"]}
              tooltipText="Wechseln zwischen Gemini (Cloud) und Ollama (Proxmox)"
              onClicked={() => setAiProvider(aiProvider.get() === "gemini" ? "ollama" : "gemini")}
            >
              <label label={aiProvider((p) => (p === "gemini" ? "Gemini" : "Ollama"))} />
            </button>
          </box>

          {/* Lokale Treffer (Alle Apps scrollbar) + automatisches Smart-Routing auf Gemini */}
          <box orientation={Gtk.Orientation.VERTICAL} spacing={6} visible={aiOpen((open) => !open)}>
            <label
              visible={query((q) => q.trim().length === 0)}
              label="Alle Apps"
              cssClasses={["card-subtitle"]}
              halign={Gtk.Align.START}
            />
            <Gtk.ScrolledWindow
              visible={results((list) => list.length > 0)}
              maxContentHeight={420}
              propagateNaturalHeight
              hscrollbarPolicy={Gtk.PolicyType.NEVER}
              $={(self) => {
                resultsScrollRef = self
              }}
            >
              <box
                orientation={Gtk.Orientation.VERTICAL}
                spacing={4}
                $={(self) => {
                  resultsBoxRef = self
                }}
              >
                <For each={results}>
                  {(item, idx) => (
                    <button
                      cssClasses={selectedIndex((sel) => ["result-item", sel === idx.get() ? "selected" : ""])}
                      onClicked={() => item.onActivate()}
                    >
                      <box spacing={10} halign={Gtk.Align.START}>
                        <image iconName={item.icon} pixelSize={22} />
                        <box orientation={Gtk.Orientation.VERTICAL}>
                          <label label={item.title} halign={Gtk.Align.START} />
                          <label label={item.subtitle} cssClasses={["card-subtitle"]} halign={Gtk.Align.START} />
                        </box>
                      </box>
                    </button>
                  )}
                </For>
              </box>
            </Gtk.ScrolledWindow>

            {/* Gemini-Fallback-Option */}
            <button
              visible={query((q) => q.trim().length > 0 && !q.toLowerCase().startsWith("cb "))}
              cssClasses={results((list) => ["result-item", list.length === 0 ? "ai-trigger" : ""])}
              onClicked={() => triggerPrimaryAction(true)}
            >
              <box spacing={10} halign={Gtk.Align.START}>
                <label label="✦" />
                <box orientation={Gtk.Orientation.VERTICAL}>
                  <label
                    halign={Gtk.Align.START}
                    label={aiProvider((p) =>
                      p === "gemini" ? "Gemini fragen" : "Lokales Ollama (Proxmox) fragen",
                    )}
                  />
                  <label
                    halign={Gtk.Align.START}
                    cssClasses={["card-subtitle"]}
                    label={query((q) => `„${q.replace(/^\?\s*/, "")}“ · Shift + Enter`)}
                  />
                </box>
              </box>
            </button>
          </box>

          {/* Ausklappbare Material-3 KI-Antwortkarte (mit komplettem Chat-Verlauf) */}
          <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["ai-response-card"]} spacing={10} visible={aiOpen}>
            <box hexpand spacing={6}>
              <label
                hexpand
                halign={Gtk.Align.START}
                cssClasses={["card-title"]}
                label={aiLoading((loading) =>
                  loading
                    ? `${aiProvider.get() === "gemini" ? "Gemini" : "Ollama"} antwortet…`
                    : `${aiProvider.get() === "gemini" ? "Gemini" : "Ollama"} Chat`,
                )}
              />
              <button cssClasses={["copy-btn"]} onClicked={resetAi} tooltipText="Neuen Chat starten">
                <label label="Neu" />
              </button>
              <button cssClasses={["copy-btn"]} onClicked={openInBrowser}>
                <label label="Im Browser öffnen ↗" />
              </button>
            </box>

            <Gtk.ScrolledWindow
              heightRequest={380}
              vexpand
              kineticScrolling
              hscrollbarPolicy={Gtk.PolicyType.NEVER}
              vscrollbarPolicy={Gtk.PolicyType.AUTOMATIC}
              $={(self) => {
                aiScrollRef = self
              }}
            >
              <box
                orientation={Gtk.Orientation.VERTICAL}
                valign={Gtk.Align.START}
                spacing={12}
                marginTop={6}
                marginBottom={10}
                marginEnd={10}
              >
                <For each={aiMessages}>
                  {(msg) =>
                    msg.role === "user" ? (
                      <box halign={Gtk.Align.END}>
                        <label
                          label={msg.content}
                          cssClasses={["chat-user-bubble"]}
                          halign={Gtk.Align.END}
                          xalign={0}
                          canFocus={false}
                          selectable
                          wrap
                          wrapMode={Pango.WrapMode.WORD_CHAR}
                        />
                      </box>
                    ) : (
                      <box orientation={Gtk.Orientation.VERTICAL} spacing={8}>
                        {parseMarkdownSegments(msg.content || "…").map((seg) =>
                          seg.type === "code" ? (
                            <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["code-block"]} spacing={6}>
                              <box hexpand>
                                <label
                                  label={seg.language || "code"}
                                  cssClasses={["card-subtitle"]}
                                  hexpand
                                  halign={Gtk.Align.START}
                                />
                                <button cssClasses={["copy-btn"]} onClicked={() => copyToClipboard(seg.content)}>
                                  <label label="Kopieren" />
                                </button>
                              </box>
                              <label
                                label={seg.content}
                                cssClasses={["code-text"]}
                                halign={Gtk.Align.START}
                                xalign={0}
                                canFocus={false}
                                selectable
                                wrap
                                wrapMode={Pango.WrapMode.WORD_CHAR}
                              />
                            </box>
                          ) : (
                            <label
                              label={markdownToPango(seg.content)}
                              useMarkup
                              cssClasses={["ai-prose"]}
                              halign={Gtk.Align.START}
                              valign={Gtk.Align.START}
                              xalign={0}
                              canFocus={false}
                              selectable
                              wrap
                              wrapMode={Pango.WrapMode.WORD_CHAR}
                            />
                          ),
                        )}
                      </box>
                    )
                  }
                </For>
              </box>
            </Gtk.ScrolledWindow>

            {/* Follow-up-Eingabefeld */}
            <box cssClasses={["search-box"]} spacing={8}>
              <entry
                hexpand
                cssClasses={["search-entry"]}
                placeholderText="Rückfrage stellen…"
                text={followUpText}
                onNotifyText={(self) => setFollowUpText(self.text)}
                onActivate={() => {
                  const q = followUpText.get().trim()
                  if (q) {
                    setFollowUpText("")
                    askAi(q, true)
                  }
                }}
              />
              <button
                cssClasses={["copy-btn"]}
                onClicked={() => {
                  const q = followUpText.get().trim()
                  if (q) {
                    setFollowUpText("")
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
