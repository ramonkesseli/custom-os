# Custom OS — Material-3 Dark Mode + Gemini-Overlay

Minimalistisches, extrem schnelles Custom Linux OS auf Basis von **Arch Linux + Hyprland + Matugen + AGS (GTK4/TypeScript)**.
Entwickelt zum sicheren Testen auf einer **Proxmox-VM** und anschließendem 1:1-Rollout auf einen **Intel-Laptop**.

## Features
- **Design:** Dynamischer **Material-3 Dark Mode** via `matugen` (Hyprland, Statusleiste, Gemini-Overlay, Ghostty Terminal, Nautilus/GTK4).
- **Statusleiste (AGS/Astal):**
  - Links: Workspace-Pillen (`Coding`, `Browser`, `Server`, `Medien`) + `✦`-Such-Trigger.
  - Mitte: Uhrzeit, Datum & Kalender-Popover.
  - Rechts: **Antigravity-Projekte** (direkt starten/fortsetzen), **Proxmox-Pille** (Live-Status + VMs/LXCs starten & stoppen), **Kontrollzentrum** (WireGuard VPN, Audio, Fokus-Modus, Akku/Helligkeit).
- **Spotlight & Gemini-Overlay (`Super + Space`):**
  - **0 ms lokale Suche:** Apps, Dateien (`fd`), Taschenrechner, Zwischenablage (`cb ` / `Super + V`).
  - **Smart Routing:** Kein lokaler Treffer, `? `-Präfix oder `Shift + Enter` öffnet direkt die ausklappbare **Material-3-Antwortkarte** mit Live-Streaming, Code-Blöcken inkl. 1-Klick-Kopieren, Follow-up-Chat und **Gemini / Ollama (Proxmox)**-Toggle.
  - **Kontext-Modus (`Super + Shift + Space`):** Analysiert den aktuellen Zwischenablage-Inhalt direkt mit Gemini.

---

## Schnellstart: Phase 1 (Proxmox-VM aufsetzen)

1. **Auf dem Proxmox-Host** das VM-Skript ausführen:
   ```bash
   curl -fsSL https://raw.githubusercontent.com/ramonkesseli/custom-os/main/proxmox/create-vm.sh -o create-vm.sh
   bash create-vm.sh
   ```
   *(Optional anpassbar: `VMID=205 RAM=8192 CORES=4 bash create-vm.sh`)*

2. **VM starten & minimales Arch installieren:**
   ```bash
   qm start 200
   ```
   In der Proxmox-Konsole (SPICE empfohlen):
   ```bash
   loadkeys de_CH-latin1
   archinstall
   ```
   Empfohlene `archinstall`-Auswahl:
   - **Profile:** `Minimal`
   - **Audio:** `PipeWire`
   - **Network:** `NetworkManager`
   - **Bootloader:** `systemd-boot`
   - **Additional packages:** `git base-devel openssh`

3. **Custom OS in der VM installieren (nach dem Reboot):**
   ```bash
   git clone https://github.com/ramonkesseli/custom-os.git ~/custom-os
   cd ~/custom-os
   ./scripts/install.sh
   ```

4. **API-Keys & Server eintragen:**
   ```bash
   nano ~/.config/custom-os/config.json
   ```
   Danach `sudo reboot` – fertig!

---

## Wichtige Shortcuts (`de_CH`)
| Shortcut | Aktion |
| :--- | :--- |
| `Super + Space` | Spotlight-Suche & Gemini/Ollama-Overlay |
| `Super + Shift + Space` | Gemini mit aktuellem Zwischenablage-Kontext |
| `Super + V` | Clipboard-History (`cliphist`) |
| `Super + Return` | Terminal (`Ghostty`) |
| `Super + A` | Antigravity öffnen |
| `Super + E` | Dateimanager (`Nautilus`) |
| `Super + B` | Browser (`Google Chrome`) |
| `Super + W` | Neues Wallpaper + Material-3 Live-Reload |
| `Super + D` | Fokus- / Deep-Work-Modus |
| `Super + H` | Shortcut-Hilfe / Spickzettel |
| `Super + P` | Android-Screen (`scrcpy`) starten / beenden |
| `Super + L` | Material-3 Lockscreen (`hyprlock`) |
| `Super + Shift + S` | Screenshot-Ausschnitt + Editor (`satty`) |
| `Super + Shift + R` | Bildschirmaufnahme starten / stoppen (`wf-recorder`) |