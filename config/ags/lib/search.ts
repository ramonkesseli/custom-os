import GLib from "gi://GLib"
import { execAsync } from "ags/process"

export interface LocalResult {
  kind: "calc" | "app" | "file" | "clipboard"
  title: string
  subtitle: string
  icon: string
  onActivate: () => void
}

/**
 * Sicherer Taschenrechner für mathematische Ausdrücke (0 ms Latenz).
 */
export function evaluateMath(query: string): string | null {
  const cleaned = query.trim().replace(/,/g, ".")
  if (!/^[0-9+\-*/().%\s^]+$/.test(cleaned)) return null
  if (!/[+\-*/^%]/.test(cleaned)) return null
  try {
    const jsExpr = cleaned.replace(/\^/g, "**")
    const val = Function(`"use strict"; return (${jsExpr})`)()
    if (typeof val === "number" && Number.isFinite(val)) {
      return Number.isInteger(val) ? String(val) : val.toFixed(6).replace(/\.?0+$/, "")
    }
  } catch {
    return null
  }
  return null
}

/**
 * Blitzschnelle lokale Dateisuche über fd im Home-Verzeichnis.
 */
export async function searchLocalFiles(query: string): Promise<LocalResult[]> {
  if (query.trim().length < 2) return []
  const home = GLib.get_home_dir()
  try {
    const out = await execAsync([
      "fd",
      "--max-results",
      "5",
      "--max-depth",
      "5",
      "--ignore-case",
      query.trim(),
      home,
    ])
    return out
      .split("\n")
      .map((p) => p.trim())
      .filter(Boolean)
      .map((filePath) => ({
        kind: "file" as const,
        title: filePath.split("/").pop() || filePath,
        subtitle: filePath.replace(home, "~"),
        icon: "folder-symbolic",
        onActivate: () => {
          execAsync(["xdg-open", filePath]).catch(() => {})
        },
      }))
  } catch {
    return []
  }
}

/**
 * Clipboard-History über cliphist (für Präfix 'cb ' oder Super + V).
 */
export async function searchClipboardHistory(filter: string): Promise<LocalResult[]> {
  try {
    const out = await execAsync(["cliphist", "list"])
    const q = filter.trim().toLowerCase()
    return out
      .split("\n")
      .filter(Boolean)
      .filter((line) => !q || line.toLowerCase().includes(q))
      .slice(0, 8)
      .map((line) => {
        const preview = line.replace(/^\d+\t/, "").slice(0, 80)
        return {
          kind: "clipboard" as const,
          title: preview,
          subtitle: "Zwischenablage (Enter zum Kopieren)",
          icon: "edit-paste-symbolic",
          onActivate: () => {
            execAsync(["bash", "-c", `printf '%s' ${JSON.stringify(line)} | cliphist decode | wl-copy`]).catch(() => {})
          },
        }
      })
  } catch {
    return []
  }
}
