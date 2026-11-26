import { execAsync } from "astal/process"
import { expandHome, loadConfig } from "./config"

export interface ProjectEntry {
  name: string
  path: string
  branch: string
}

/**
 * Scannt die konfigurierten Projekt-Ordner (z. B. ~/Projects) und liefert
 * die zuletzt bearbeiteten Projekte für den 1-Klick-Start in Antigravity.
 */
export async function listRecentProjects(): Promise<ProjectEntry[]> {
  const cfg = loadConfig().projects
  const results: ProjectEntry[] = []

  for (const rawRoot of cfg.roots) {
    const root = expandHome(rawRoot)
    try {
      // Prüfe ob root selbst ein Git-Repo ist
      const isDirectRepo = await execAsync(["bash", "-c", `test -d "${root}/.git" && echo yes || echo no`])
      if (isDirectRepo.trim() === "yes") {
        const branch = await execAsync(["git", "-C", root, "rev-parse", "--abbrev-ref", "HEAD"]).catch(() => "")
        results.push({
          name: root.split("/").pop() || root,
          path: root,
          branch: branch.trim(),
        })
        continue
      }

      // Sonst Unterordner nach letzter Änderung sortieren
      const out = await execAsync([
        "bash",
        "-c",
        `test -d "${root}" && ls -1dt "${root}"/*/ 2>/dev/null | head -n 10 || true`,
      ])
      const dirs = out
        .split("\n")
        .map((d) => d.replace(/\/$/, "").trim())
        .filter(Boolean)

      for (const dir of dirs) {
        const branch = await execAsync(["git", "-C", dir, "rev-parse", "--abbrev-ref", "HEAD"]).catch(() => "")
        results.push({
          name: dir.split("/").pop() || dir,
          path: dir,
          branch: branch.trim(),
        })
      }
    } catch {
      // Ordner existiert evtl. noch nicht
    }
  }

  return results.slice(0, 10)
}

export function openProjectInEditor(projectPath: string): void {
  const cfg = loadConfig().projects
  execAsync(["bash", "-c", `nohup ${cfg.editorCommand} "${projectPath}" >/dev/null 2>&1 &`]).catch(() => {})
}

export function openProjectInTerminal(projectPath: string): void {
  const cfg = loadConfig().projects
  execAsync(["bash", "-c", `nohup ${cfg.terminalCommand} --working-directory="${projectPath}" >/dev/null 2>&1 &`]).catch(
    () => {},
  )
}
