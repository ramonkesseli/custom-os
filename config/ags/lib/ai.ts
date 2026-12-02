import { writeFile } from "ags/file"
import { subprocess } from "ags/process"
import { loadConfig } from "./config"

export type AiProvider = "gemini" | "ollama"

export interface ChatMessage {
  role: "user" | "assistant"
  content: string
  imageBase64?: string
  imageMimeType?: string
}

export interface MarkdownSegment {
  type: "text" | "code"
  content: string
  language?: string
}

/**
 * Zerlegt Markdown-Antworten in Text- und Code-Blöcke,
 * damit Code-Blöcke im Material-3-Overlay einen 1-Klick-Kopier-Button erhalten.
 */
export function parseMarkdownSegments(markdown: string): MarkdownSegment[] {
  const segments: MarkdownSegment[] = []
  const regex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = regex.exec(markdown)) !== null) {
    if (match.index > lastIndex) {
      const text = markdown.slice(lastIndex, match.index).trim()
      if (text) segments.push({ type: "text", content: text })
    }
    segments.push({
      type: "code",
      language: match[1] || "code",
      content: match[2].trimEnd(),
    })
    lastIndex = regex.lastIndex
  }

  const remaining = markdown.slice(lastIndex).trim()
  if (remaining) {
    segments.push({ type: "text", content: remaining })
  }

  return segments.length > 0 ? segments : [{ type: "text", content: markdown }]
}

/**
 * Konvertiert Markdown-Text sicher in GTK/Pango-Markup (Fett, Kursiv, Inline-Code, Listen, Überschriften),
 * damit keine rohen **Sterne** mehr im Chat erscheinen.
 */
export function markdownToPango(text: string): string {
  // 1. XML-Sonderzeichen escapen
  let out = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

  // 2. Überschriften (# / ## / ###)
  out = out.replace(/^#{1,3}\s+(.+)$/gm, "<b>$1</b>")

  // 3. Aufzählungspunkte (- oder * am Zeilenanfang) -> sauberer Bullet
  out = out.replace(/^[\t ]*[-*]\s+/gm, "• ")

  // 4. Inline-Code (`...`)
  out = out.replace(/`([^`\n]+)`/g, '<span font_family="JetBrainsMono Nerd Font" size="small">$1</span>')

  // 5. Fett (**...**)
  out = out.replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")

  // 6. Kursiv (*...*)
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<i>$2</i>")

  return out
}

export interface StreamHandle {
  cancel: () => void
}

/**
 * Streamt Antworten live von der Gemini API oder dem lokalen Ollama-Server (Proxmox).
 */
export function streamAiResponse(
  provider: AiProvider,
  history: ChatMessage[],
  onChunk: (delta: string) => void,
  onDone: () => void,
  onError: (msg: string) => void,
): StreamHandle {
  const cfg = loadConfig().ai

  if (provider === "gemini") {
    if (!cfg.geminiApiKey || cfg.geminiApiKey === "DEIN_GEMINI_API_KEY") {
      onError("Bitte trage deinen Gemini API Key in ~/.config/custom-os/config.json ein.")
      return { cancel: () => {} }
    }

    // Bevorzugt das günstige & schnelle gemini-3.5-flash-lite mit automatischem Fallback
    const legacyDefaults = new Set([
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
      "gemini-2.0-flash",
      "gemini-3.8-flash",
    ])
    const preferred =
      cfg.geminiModel && !legacyDefaults.has(cfg.geminiModel) ? cfg.geminiModel : "gemini-3.5-flash-lite"
    const fallbackModels = Array.from(
      new Set([preferred, "gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-2.5-flash"]),
    )

    const payloadPath = "/tmp/custom-os-ai-payload.json"
    const payload = JSON.stringify({
      system_instruction: {
        parts: [
          {
            text: "Du bist der integrierte Desktop-Assistent eines minimalistischen Arch-Linux-OS. Antworte präzise, hilfreich und auf Deutsch (ausser der Nutzer schreibt Englisch). Nutze kurze Markdown-Codeblöcke für Terminal-Befehle.",
          },
        ],
      },
      contents: history.map((m) => {
        const parts: any[] = []
        if (m.imageBase64) {
          parts.push({
            inline_data: {
              mime_type: m.imageMimeType || "image/png",
              data: m.imageBase64,
            },
          })
        }
        parts.push({ text: m.content })
        return {
          role: m.role === "assistant" ? "model" : "user",
          parts,
        }
      }),
    })
    writeFile(payloadPath, payload)

    let cancelled = false
    let activeProc: ReturnType<typeof subprocess> | null = null

    const shouldRetryWithFallback = (errText: string): boolean => {
      const low = errText.toLowerCase()
      return (
        low.includes("high demand") ||
        low.includes("overloaded") ||
        low.includes("unavailable") ||
        low.includes("no longer available") ||
        low.includes("deprecated") ||
        low.includes("not supported") ||
        low.includes("resource_exhausted") ||
        low.includes("quota") ||
        low.includes("rate limit") ||
        low.includes("429") ||
        low.includes("503") ||
        low.includes("not found")
      )
    }

    const tryModel = (idx: number) => {
      if (cancelled) return
      const model = fallbackModels[idx]
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${cfg.geminiApiKey}`

      let receivedAny = false
      let apiErrorMsg = ""
      const nonSseLines: string[] = []

      const proc = subprocess(
        ["curl", "-sS", "-N", "-X", "POST", "-H", "Content-Type: application/json", "-d", `@${payloadPath}`, url],
        (line) => {
          if (cancelled) return
          if (!line.startsWith("data:")) {
            if (line.trim()) nonSseLines.push(line)
            return
          }
          const jsonStr = line.slice(5).trim()
          if (!jsonStr || jsonStr === "[DONE]") return
          try {
            const data = JSON.parse(jsonStr)
            if (data?.error?.message) {
              apiErrorMsg = String(data.error.message)
              return
            }
            const parts = data?.candidates?.[0]?.content?.parts ?? []
            const text = parts.map((p: any) => p?.text ?? "").join("")
            if (text) {
              receivedAny = true
              onChunk(text)
            }
          } catch {
            // Teilzeile ignorieren
          }
        },
        (err) => {
          if (err.trim() && !apiErrorMsg) {
            apiErrorMsg = err.trim()
          }
        },
      )

      activeProc = proc

      proc.connect("exit", () => {
        if (cancelled) return
        if (receivedAny) {
          onDone()
          return
        }

        let msg = apiErrorMsg
        if (!msg) {
          const raw = nonSseLines.join("\n").trim()
          if (raw) {
            try {
              const parsed = JSON.parse(raw)
              msg = parsed?.error?.message ?? parsed?.[0]?.error?.message ?? raw.slice(0, 300)
            } catch {
              msg = raw.slice(0, 300)
            }
          }
        }

        if (idx + 1 < fallbackModels.length && (!msg || shouldRetryWithFallback(msg))) {
          tryModel(idx + 1)
          return
        }

        onError(msg ? `Gemini Fehler (${model}): ${msg}` : "Keine Antwort von Gemini erhalten (API-Key oder Modell prüfen).")
        onDone()
      })
    }

    tryModel(0)

    return {
      cancel: () => {
        cancelled = true
        activeProc?.kill()
      },
    }
  }

  // --- Ollama Streaming (über WireGuard/LAN zum Proxmox-Host) ---
  const ollamaUrl = `${cfg.ollamaUrl.replace(/\/$/, "")}/api/chat`
  const payload = JSON.stringify({
    model: cfg.ollamaModel,
    stream: true,
    messages: history.map((m) => ({ role: m.role, content: m.content })),
  })

  let receivedAny = false
  let hadError = false
  const rawLines: string[] = []

  const proc = subprocess(
    ["curl", "-sS", "-N", "-X", "POST", "-H", "Content-Type: application/json", "-d", payload, ollamaUrl],
    (line) => {
      if (!line.trim()) return
      rawLines.push(line)
      try {
        const data = JSON.parse(line)
        if (data?.error) {
          hadError = true
          onError(`Ollama Fehler: ${data.error}`)
          return
        }
        if (data?.message?.content) {
          receivedAny = true
          onChunk(data.message.content)
        }
        if (data?.done) onDone()
      } catch {
        // Teilzeile ignorieren
      }
    },
    (err) => {
      if (err.trim()) {
        hadError = true
        onError(`Ollama nicht erreichbar (${cfg.ollamaUrl}): ${err.trim()}`)
      }
    },
  )

  proc.connect("exit", () => {
    if (!receivedAny && !hadError) {
      onError(rawLines.join(" ").trim().slice(0, 300) || `Keine Antwort von Ollama (${cfg.ollamaUrl})`)
    }
    onDone()
  })
  return { cancel: () => proc.kill() }
}
