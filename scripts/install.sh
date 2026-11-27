#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Automatischer Arch Linux Installer (Material-3 + Hyprland + AGS)
# ==============================================================================
# Idempotent: kann jederzeit erneut ausgeführt werden.
# Erkennt automatisch, ob das System in einer VM (Proxmox/QEMU) oder auf
# echter Intel-Laptop-Hardware läuft.
# ==============================================================================

set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IS_VM=false
if systemd-detect-virt --quiet; then
  IS_VM=true
fi

echo "============================================================"
echo " Custom OS Installer"
echo " Repo   : ${REPO_DIR}"
echo " Modus  : $(${IS_VM} && echo 'VM (Proxmox/QEMU)' || echo 'Bare Metal (Laptop/PC)')"
echo "============================================================"

if [[ "${EUID}" -eq 0 ]]; then
  echo "[FEHLER] Bitte als normaler Benutzer mit sudo-Rechten ausführen, nicht als root."
  exit 1
fi

# 1. System aktualisieren & Basis-Pakete (Official Arch Repos)
echo "[1/7] Installiere offizielle Arch-Pakete..."
PACMAN_PKGS=(
  # Wayland / Hyprland Core
  hyprland hyprlock hypridle hyprsunset xdg-desktop-portal-hyprland xdg-desktop-portal-gtk
  qt5-wayland qt6-wayland polkit-gnome
  swww grim slurp wl-clipboard cliphist

  # Shell / AGS / GTK4 / Audio / Network
  gtk4 gtk4-layer-shell libadwaita gobject-introspection meson ninja npm nodejs typescript
  dart-sass vala blueprint-compiler
  pipewire pipewire-alsa pipewire-pulse pipewire-jack wireplumber pamixer playerctl
  networkmanager network-manager-applet bluez bluez-utils wireguard-tools openresolv
  upower power-profiles-daemon brightnessctl

  # Dateimanager, Terminal & Tools
  nautilus file-roller gvfs gvfs-mtp yazi ffmpegthumbnailer poppler jq fd ripgrep fzf plocate
  ghostty git nano python python-pip python-virtualenv curl wget unzip

  # Android Handy-Integration (Screen-Mirroring & Speicher via USB/WLAN)
  scrcpy android-tools android-udev kdeconnect sshfs

  # Typografie & Icons (Material-3 Look)
  inter-font ttf-jetbrains-mono-nerd noto-fonts noto-fonts-emoji papirus-icon-theme
  adw-gtk-theme

  # Display Manager (minimal)
  greetd greetd-tuigreet
)

if ${IS_VM}; then
  PACMAN_PKGS+=(qemu-guest-agent spice-vdagent mesa)
else
  # Intel-Laptop Optimierungen
  PACMAN_PKGS+=(mesa vulkan-intel intel-media-driver libva-intel-driver thermald)
fi

sudo pacman -Syu --needed --noconfirm "${PACMAN_PKGS[@]}"

# 2. AUR-Helper (paru) installieren, falls nicht vorhanden
if ! command -v paru &>/dev/null; then
  echo "[2/7] Installiere AUR-Helper (paru)..."
  TMP_DIR="$(mktemp -d)"
  git clone https://aur.archlinux.org/paru-bin.git "${TMP_DIR}/paru-bin"
  (cd "${TMP_DIR}/paru-bin" && makepkg -si --noconfirm)
  rm -rf "${TMP_DIR}"
else
  echo "[2/7] paru bereits installiert."
fi

# 3. AUR-Pakete installieren (Matugen, AGS/Astal, Google Chrome, Plus Jakarta Sans)
echo "[3/7] Installiere AUR-Pakete..."
AUR_PKGS=(
  matugen-bin
  aylurs-gtk-shell-git
  libastal-meta
  google-chrome
  antigravity
  ttf-plus-jakarta-sans
)
paru -S --needed --noconfirm "${AUR_PKGS[@]}"

# 4. Systemdienste aktivieren
echo "[4/7] Aktiviere Systemdienste..."
sudo systemctl enable --now NetworkManager
sudo systemctl enable --now bluetooth
sudo systemctl enable --now power-profiles-daemon || true
sudo systemctl enable greetd

if ${IS_VM}; then
  sudo systemctl enable --now qemu-guest-agent || true
else
  sudo systemctl enable --now thermald || true
fi

# 5. Locale & Tastaturlayout (de_CH) sicherstellen
echo "[5/7] Konfiguriere Schweizer Tastaturlayout (ch / de_CH)..."
sudo localectl set-x11-keymap ch || true
echo "KEYMAP=sg-latin1" | sudo tee /etc/vconsole.conf >/dev/null

# 6. Dotfiles verlinken & Konfiguration initialisieren
echo "[6/7] Verlinke Dotfiles und initialisiere Material-3 Theme..."
bash "${REPO_DIR}/scripts/link-dotfiles.sh"

# VM-spezifische Hyprland-Overrides setzen, falls in VM
VM_CONF="${HOME}/.config/hypr/vm_overrides.lua"
if ${IS_VM}; then
  cat > "${VM_CONF}" <<'EOF'
-- Automatisch generiert für Proxmox / VirtIO-GPU VM
hl.env("WLR_NO_HARDWARE_CURSORS", "1")
hl.config({
    cursor = {
        no_hardware_cursors = true,
    },
})
EOF
else
  echo "-- Bare-Metal Modus (keine VM-Overrides aktiv)" > "${VM_CONF}"
fi

# Beispiel-Konfiguration für Custom-OS (Gemini, Proxmox, Ollama, WireGuard) anlegen
CUSTOM_CFG="${HOME}/.config/custom-os/config.json"
if [[ ! -f "${CUSTOM_CFG}" ]]; then
  mkdir -p "$(dirname "${CUSTOM_CFG}")"
  cp "${REPO_DIR}/config/custom-os/config.example.json" "${CUSTOM_CFG}"
  chmod 600 "${CUSTOM_CFG}"
fi

# AGS TypeScript-Abhängigkeiten bauen (falls package.json vorhanden)
if [[ -f "${HOME}/.config/ags/package.json" ]]; then
  echo "      Installiere AGS-Typen..."
  (cd "${HOME}/.config/ags" && npm install --no-audit --no-fund || true)
fi

# Default-Wallpaper anlegen & Matugen einmalig ausführen
WALL_DIR="${HOME}/Pictures/Wallpapers"
mkdir -p "${WALL_DIR}"
if [[ -z "$(ls -A "${WALL_DIR}" 2>/dev/null)" ]]; then
  # Minimales dunkles Gradient-Fallback-Wallpaper via Python erzeugen, falls noch keins da ist
  python3 - <<'PY'
import os, struct, zlib
w, h = 1920, 1080
def png_chunk(chunk_type, data):
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", zlib.crc32(chunk_type + data) & 0xffffffff)
rows = bytearray()
for y in range(h):
    rows.append(0)
    t = y / h
    r = int(18 + 20 * t)
    g = int(20 + 24 * t)
    b = int(28 + 38 * t)
    rows.extend(bytes([r, g, b]) * w)
raw = zlib.compress(bytes(rows), 6)
ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
png = b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) + png_chunk(b"IDAT", raw) + png_chunk(b"IEND", b"")
path = os.path.expanduser("~/Pictures/Wallpapers/default-dark.png")
with open(path, "wb") as f:
    f.write(png)
PY
fi

# Matugen Initial-Generierung
if command -v matugen &>/dev/null; then
  FIRST_WALL="$(find "${WALL_DIR}" -maxdepth 1 -type f | head -n 1)"
  [[ -n "${FIRST_WALL}" ]] && matugen image "${FIRST_WALL}" --mode dark --source-color-index 0 || true
fi

# GTK Dark Mode aktivieren
gsettings set org.gnome.desktop.interface color-scheme 'prefer-dark' || true
gsettings set org.gnome.desktop.interface gtk-theme 'adw-gtk3-dark' || true
gsettings set org.gnome.desktop.interface icon-theme 'Papirus-Dark' || true
gsettings set org.gnome.desktop.interface font-name 'Plus Jakarta Sans 11' || true

# 7. greetd für direkten Hyprland-Start konfigurieren
echo "[7/7] Konfiguriere greetd..."
sudo tee /etc/greetd/config.toml >/dev/null <<'EOF'
[terminal]
vt = 1

[default_session]
command = "tuigreet --time --remember --cmd start-hyprland"
user = "greeter"
EOF

echo ""
echo "============================================================"
echo " Installation abgeschlossen!"
echo "============================================================"
echo " Nächste Schritte:"
echo "  1. Trage deine Keys/URLs ein:  nano ~/.config/custom-os/config.json"
echo "     (Gemini API Key, Proxmox Host/Token, Ollama URL, WireGuard Interface)"
echo "  2. Starte neu:                 sudo reboot"
echo "============================================================"
