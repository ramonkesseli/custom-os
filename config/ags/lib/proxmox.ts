import { execAsync } from "ags/process"
import { loadConfig } from "./config"

export interface ProxmoxGuestStatus {
  vmid: number
  type: "qemu" | "lxc"
  name: string
  status: "running" | "stopped" | "unknown"
  cpuPercent: number
  memPercent: number
}

export interface ProxmoxNodeStatus {
  online: boolean
  cpuPercent: number
  memPercent: number
  guests: ProxmoxGuestStatus[]
  error?: string
}

async function pveRequest(method: "GET" | "POST", apiPath: string): Promise<any> {
  const cfg = loadConfig().proxmox
  if (!cfg.enabled || !cfg.tokenId || !cfg.tokenSecret || cfg.tokenSecret === "DEIN_PROXMOX_API_SECRET") {
    throw new Error("Proxmox API nicht konfiguriert")
  }

  const url = `${cfg.host.replace(/\/$/, "")}/api2/json${apiPath}`
  const args = [
    "curl",
    "-sS",
    "--max-time",
    "4",
    "-w",
    "\n%{http_code}",
    "-X",
    method,
    "-H",
    `Authorization: PVEAPIToken=${cfg.tokenId}=${cfg.tokenSecret}`,
  ]
  if (cfg.insecureTls) args.push("-k")
  args.push(url)

  const raw = await execAsync(args)
  const lastNl = raw.lastIndexOf("\n")
  const body = lastNl >= 0 ? raw.slice(0, lastNl).trim() : ""
  const statusCode = Number(lastNl >= 0 ? raw.slice(lastNl + 1).trim() : raw.trim())

  if (statusCode === 401) {
    throw new Error("HTTP 401 – Token ID/Secret ungültig")
  }
  if (statusCode === 403) {
    throw new Error("HTTP 403 – Keine Berechtigung (Privilege Separation deaktivieren)")
  }
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(`HTTP ${statusCode} – Node '${cfg.node}' oder Host prüfen`)
  }

  const parsed = body ? JSON.parse(body) : null
  if (parsed?.data == null) {
    throw new Error(`Leere Antwort von Proxmox (Node '${cfg.node}' prüfen)`)
  }
  return parsed.data
}

export async function fetchProxmoxStatus(): Promise<ProxmoxNodeStatus> {
  const cfg = loadConfig().proxmox
  if (!cfg.enabled) {
    return { online: false, cpuPercent: 0, memPercent: 0, guests: [], error: "Deaktiviert" }
  }

  try {
    const nodeData = await pveRequest("GET", `/nodes/${cfg.node}/status`)
    const cpuPercent = Math.round((nodeData?.cpu ?? 0) * 100)
    const memUsed = nodeData?.memory?.used ?? 0
    const memTotal = nodeData?.memory?.total ?? 1
    const memPercent = Math.round((memUsed / memTotal) * 100)

    const [qemuList, lxcList] = await Promise.all([
      pveRequest("GET", `/nodes/${cfg.node}/qemu`).catch(() => []),
      pveRequest("GET", `/nodes/${cfg.node}/lxc`).catch(() => []),
    ])

    const allGuests = new Map<string, any>()
    for (const q of qemuList ?? []) allGuests.set(`qemu:${q.vmid}`, { ...q, type: "qemu" })
    for (const c of lxcList ?? []) allGuests.set(`lxc:${c.vmid}`, { ...c, type: "lxc" })

    const guests: ProxmoxGuestStatus[] =
      cfg.pinnedGuests.length > 0
        ? cfg.pinnedGuests.map((pin) => {
            const g = allGuests.get(`${pin.type}:${pin.vmid}`)
            return {
              vmid: pin.vmid,
              type: pin.type,
              name: pin.label || g?.name || `VM ${pin.vmid}`,
              status: g?.status === "running" ? "running" : g?.status === "stopped" ? "stopped" : "unknown",
              cpuPercent: Math.round((g?.cpu ?? 0) * 100),
              memPercent: g?.maxmem ? Math.round(((g?.mem ?? 0) / g.maxmem) * 100) : 0,
            }
          })
        : Array.from(allGuests.values())
            .slice(0, 8)
            .map((g) => ({
              vmid: g.vmid,
              type: g.type,
              name: g.name || `Guest ${g.vmid}`,
              status: g.status === "running" ? "running" : "stopped",
              cpuPercent: Math.round((g.cpu ?? 0) * 100),
              memPercent: g.maxmem ? Math.round(((g.mem ?? 0) / g.maxmem) * 100) : 0,
            }))

    return { online: true, cpuPercent, memPercent, guests }
  } catch (e: any) {
    return {
      online: false,
      cpuPercent: 0,
      memPercent: 0,
      guests: [],
      error: String(e?.message ?? e),
    }
  }
}

export async function controlProxmoxGuest(
  type: "qemu" | "lxc",
  vmid: number,
  action: "start" | "shutdown" | "stop",
): Promise<void> {
  const cfg = loadConfig().proxmox
  await pveRequest("POST", `/nodes/${cfg.node}/${type}/${vmid}/status/${action}`)
}
