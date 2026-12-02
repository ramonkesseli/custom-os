import GLib from "gi://GLib"
import { readFile } from "ags/file"

export interface ProxmoxGuestPin {
  vmid: number
  type: "qemu" | "lxc"
  label: string
  sshHost?: string
  sshUser?: string
}

export interface HomelabLink {
  name: string
  url: string
  keywords?: string[]
}

export interface CustomOsConfig {
  ai: {
    defaultProvider: "gemini" | "ollama"
    geminiApiKey: string
    geminiModel: string
    ollamaUrl: string
    ollamaModel: string
  }
  proxmox: {
    enabled: boolean
    host: string
    node: string
    tokenId: string
    tokenSecret: string
    insecureTls: boolean
    pinnedGuests: ProxmoxGuestPin[]
  }
  wireguard: {
    interface: string
  }
  projects: {
    roots: string[]
    editorCommand: string
    terminalCommand: string
  }
  homelabLinks: HomelabLink[]
  google: {
    calendarIcalUrl: string
    gmailEmail: string
    gmailAppPassword: string
  }
}

const DEFAULT_CONFIG: CustomOsConfig = {
  ai: {
    defaultProvider: "gemini",
    geminiApiKey: "",
    geminiModel: "gemini-3.5-flash-lite",
    ollamaUrl: "http://127.0.0.1:11434",
    ollamaModel: "llama3.1:8b",
  },
  proxmox: {
    enabled: false,
    host: "https://10.0.0.10:8006",
    node: "pve",
    tokenId: "",
    tokenSecret: "",
    insecureTls: true,
    pinnedGuests: [],
  },
  wireguard: {
    interface: "wg0",
  },
  projects: {
    roots: ["~/Projects", "~/custom-os"],
    editorCommand: "antigravity",
    terminalCommand: "ghostty",
  },
  homelabLinks: [],
  google: {
    calendarIcalUrl: "",
    gmailEmail: "",
    gmailAppPassword: "",
  },
}

export function expandHome(p: string): string {
  if (p.startsWith("~/")) {
    return `${GLib.get_home_dir()}/${p.slice(2)}`
  }
  return p
}

export function loadConfig(): CustomOsConfig {
  const path = `${GLib.get_home_dir()}/.config/custom-os/config.json`
  try {
    const raw = readFile(path)
    const parsed = JSON.parse(raw)
    return {
      ai: { ...DEFAULT_CONFIG.ai, ...(parsed.ai ?? {}) },
      proxmox: { ...DEFAULT_CONFIG.proxmox, ...(parsed.proxmox ?? {}) },
      wireguard: { ...DEFAULT_CONFIG.wireguard, ...(parsed.wireguard ?? {}) },
      projects: { ...DEFAULT_CONFIG.projects, ...(parsed.projects ?? {}) },
      homelabLinks: Array.isArray(parsed.homelabLinks) ? parsed.homelabLinks : DEFAULT_CONFIG.homelabLinks,
      google: { ...DEFAULT_CONFIG.google, ...(parsed.google ?? {}) },
    }
  } catch {
    return DEFAULT_CONFIG
  }
}
