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

# 1. [multilib] aktivieren (für Steam & 32-Bit-Gaming-Libs) & Basis-Pakete installieren
echo "[1/7] Aktiviere [multilib] & installiere offizielle Arch-Pakete..."
if ! grep -q '^\[multilib\]' /etc/pacman.conf; then
  sudo sed -i '/^#\[multilib\]/,/^#Include/ s/^#//' /etc/pacman.conf
fi

PACMAN_PKGS=(
  # Wayland / Hyprland Core
  hyprland hyprlock hypridle hyprsunset xdg-desktop-portal-hyprland xdg-desktop-portal-gtk
  qt5-wayland qt6-wayland polkit-gnome
  swaybg grim slurp satty wf-recorder wl-clipboard cliphist libnotify

  # Shell / AGS / GTK4 / Audio / Network / Security
  gtk4 gtk4-layer-shell libadwaita gobject-introspection meson ninja npm nodejs typescript
  dart-sass vala blueprint-compiler
  pipewire pipewire-alsa pipewire-pulse pipewire-jack wireplumber pamixer playerctl
  networkmanager network-manager-applet nm-connection-editor bluez bluez-utils blueman
  wireguard-tools systemd-resolvconf ufw
  upower power-profiles-daemon brightnessctl xdg-user-dirs

  # Dateimanager, Terminal & Tools
  nautilus file-roller gvfs gvfs-mtp yazi ffmpegthumbnailer poppler jq fd ripgrep fzf plocate
  ghostty git nano python python-pip python-virtualenv curl wget unzip

  # Android Handy-Integration (Screen-Mirroring & Speicher via USB/WLAN)
  scrcpy android-tools android-udev kdeconnect sshfs

  # Gaming (Steam, GameMode & Minecraft via Prism Launcher)
  steam gamemode lib32-gamemode prismlauncher jre21-openjdk

  # Typografie & Icons (Material-3 Look)
  inter-font ttf-jetbrains-mono-nerd noto-fonts noto-fonts-emoji papirus-icon-theme
  adw-gtk-theme

  # Display Manager (minimal)
  greetd greetd-tuigreet
)

if ${IS_VM}; then
  PACMAN_PKGS+=(qemu-guest-agent spice-vdagent mesa lib32-mesa)
else
  # Intel-Laptop Optimierungen (inkl. Sound Open Firmware & 32-Bit Vulkan/Mesa für Steam & Proton)
  PACMAN_PKGS+=(mesa lib32-mesa vulkan-intel lib32-vulkan-intel intel-media-driver libva-intel-driver sof-firmware thermald)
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
  teams-for-linux-bin
  spotify
  ttf-plus-jakarta-sans
)
paru -S --needed --noconfirm "${AUR_PKGS[@]}"

# 4. Systemdienste & Firewall (UFW) aktivieren
echo "[4/7] Aktiviere Systemdienste & Firewall..."
sudo systemctl enable --now NetworkManager
sudo systemctl enable --now bluetooth
sudo systemctl enable --now power-profiles-daemon || true
sudo systemctl enable --now ufw
sudo systemctl enable greetd
xdg-user-dirs-update || true

# Sichere Standard-Firewall (eingehend blocken, KDE Connect erlauben, SSH nur in VM)
sudo ufw default deny incoming >/dev/null
sudo ufw default allow outgoing >/dev/null
sudo ufw allow 1714:1764/tcp >/dev/null
sudo ufw allow 1714:1764/udp >/dev/null
if ${IS_VM}; then
  sudo ufw allow ssh >/dev/null
fi
sudo ufw --force enable >/dev/null

if ${IS_VM}; then
  sudo systemctl enable --now qemu-guest-agent || true
else
  sudo systemctl enable --now thermald || true
fi

# 5. Locale, Tastaturlayout (de_CH) & passwortloser WireGuard-Toggle
echo "[5/7] Konfiguriere Schweizer Tastaturlayout (ch / de_CH) & WireGuard-Rechte..."
sudo localectl set-x11-keymap ch || true
echo "KEYMAP=sg-latin1" | sudo tee /etc/vconsole.conf >/dev/null
cat <<'EOF' | sudo tee /etc/sudoers.d/custom-os-system >/dev/null
%wheel ALL=(root) NOPASSWD: /usr/bin/wg-quick
%wheel ALL=(root) NOPASSWD: /usr/bin/systemctl reboot -i, /usr/bin/systemctl poweroff -i
EOF
sudo chmod 440 /etc/sudoers.d/custom-os-system

# DNS sauber über NetworkManager + systemd-resolved (funktioniert stabil mit WLAN-Wechsel & WireGuard)
sudo rm -f /etc/NetworkManager/conf.d/rc-manager.conf
sudo systemctl enable --now systemd-resolved || true
sudo ln -sf /run/systemd/resolve/stub-resolv.conf /etc/resolv.conf || true

# 6. Dotfiles verlinken & Konfiguration initialisieren
echo "[6/7] Verlinke Dotfiles und initialisiere Material-3 Theme..."
bash "${REPO_DIR}/scripts/link-dotfiles.sh"
bash "${REPO_DIR}/scripts/setup-google-apps.sh"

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

# Kuratierte Material-3 Wallpaper-Kollektion anlegen (falls noch nicht vorhanden)
WALL_DIR="${HOME}/Pictures/Wallpapers"
mkdir -p "${WALL_DIR}"
python3 "${REPO_DIR}/scripts/generate-wallpapers.py" || true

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
