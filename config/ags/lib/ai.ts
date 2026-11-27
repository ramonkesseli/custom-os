import { subprocess } from "ags/process"
import { loadConfig } from "./config"

export type AiProvider = "gemini" | "ollama"

export interface ChatMessage {
  role: "user" | "assistant"
  content: string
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

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiModel}:streamGenerateContent?alt=sse&key=${cfg.geminiApiKey}`
    const payload = JSON.stringify({
      system_instruction: {
        parts: [
          {
            text: "Du bist der integrierte Desktop-Assistent eines minimalistischen Arch-Linux-OS. Antworte präzise, hilfreich und auf Deutsch (ausser der Nutzer schreibt Englisch). Nutze kurze Markdown-Codeblöcke für Terminal-Befehle.",
          },
        ],
      },
      contents: history.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
    })

    let receivedAny = false
    let hadError = false
    const nonSseLines: string[] = []

    const proc = subprocess(
      ["curl", "-sS", "-N", "-X", "POST", "-H", "Content-Type: application/json", "-d", payload, url],
      (line) => {
        if (!line.startsWith("data:")) {
          if (line.trim()) nonSseLines.push(line)
          return
        }
        const jsonStr = line.slice(5).trim()
        if (!jsonStr || jsonStr === "[DONE]") return
        try {
          const data = JSON.parse(jsonStr)
          if (data?.error?.message) {
            hadError = true
            onError(`Gemini Fehler: ${data.error.message}`)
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
        if (err.trim()) {
          hadError = true
          onError(err.trim())
        }
      },
    )

    proc.connect("exit", () => {
      if (!receivedAny && !hadError) {
        const raw = nonSseLines.join("\n").trim()
        let msg = "Keine Antwort von Gemini erhalten (API-Key oder Modell prüfen)."
        if (raw) {
          try {
            const parsed = JSON.parse(raw)
            const apiMsg = parsed?.error?.message ?? parsed?.[0]?.error?.message
            if (apiMsg) msg = `Gemini Fehler: ${apiMsg}`
            else msg = raw.slice(0, 300)
          } catch {
            msg = raw.slice(0, 300)
          }
        }
        onError(msg)
      }
      onDone()
    })
    return { cancel: () => proc.kill() }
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
