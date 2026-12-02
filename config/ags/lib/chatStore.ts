import GLib from "gi://GLib"
import { readFile, writeFile } from "ags/file"
import { AiProvider, ChatMessage } from "./ai"

export interface SavedChat {
  id: string
  title: string
  updatedAt: string
  provider: AiProvider
  /** Nachrichten für die API (ohne Base64-Blobs, damit die Datei klein & schnell bleibt) */
  messages: ChatMessage[]
  /** Angezeigte Nachrichten im Chat-Fenster */
  displayMessages: ChatMessage[]
}

const DATA_DIR = `${GLib.get_home_dir()}/.local/share/custom-os`
const CHATS_FILE = `${DATA_DIR}/chats.json`
const MAX_CHATS = 40

function stripBlobs(msgs: ChatMessage[]): ChatMessage[] {
  return msgs.map((m) => ({
    role: m.role,
    content: m.content,
  }))
}

export function loadSavedChats(): SavedChat[] {
  try {
    const parsed = JSON.parse(readFile(CHATS_FILE))
    if (Array.isArray(parsed)) return parsed
  } catch {
    // noch keine Chats vorhanden
  }
  return []
}

function writeSavedChats(chats: SavedChat[]): void {
  try {
    GLib.mkdir_with_parents(DATA_DIR, 0o755)
    writeFile(CHATS_FILE, JSON.stringify(chats.slice(0, MAX_CHATS), null, 2))
  } catch {
    // ignorieren
  }
}

export function upsertSavedChat(chat: SavedChat): SavedChat[] {
  const now = GLib.DateTime.new_now_local()
  const stamp = now ? now.format("%d.%m. %H:%M") ?? "" : ""
  const clean: SavedChat = {
    ...chat,
    title: chat.title.replace(/\s+/g, " ").trim().slice(0, 64) || "Neuer Chat",
    updatedAt: stamp,
    messages: stripBlobs(chat.messages),
    displayMessages: stripBlobs(chat.displayMessages),
  }
  const rest = loadSavedChats().filter((c) => c.id !== clean.id)
  const next = [clean, ...rest].slice(0, MAX_CHATS)
  writeSavedChats(next)
  return next
}

export function deleteSavedChat(id: string): SavedChat[] {
  const next = loadSavedChats().filter((c) => c.id !== id)
  writeSavedChats(next)
  return next
}
