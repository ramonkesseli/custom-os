#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Dotfiles Symlink Manager
# ==============================================================================
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${HOME}/.config-backup-$(date +%Y%m%d-%H%M%S)"
CONFIG_TARGETS=(hypr matugen ghostty ags)

mkdir -p "${HOME}/.config"

for dir in "${CONFIG_TARGETS[@]}"; do
  SRC="${REPO_DIR}/config/${dir}"
  DST="${HOME}/.config/${dir}"

  if [[ ! -e "${SRC}" ]]; then
    continue
  fi

  if [[ -L "${DST}" ]]; then
    rm -f "${DST}"
  elif [[ -e "${DST}" ]]; then
    mkdir -p "${BACKUP_DIR}"
    mv "${DST}" "${BACKUP_DIR}/${dir}"
    echo "[Backup] Bestehende Config gesichert nach: ${BACKUP_DIR}/${dir}"
  fi

  ln -s "${SRC}" "${DST}"
  echo "[Link] ${DST} -> ${SRC}"
done

# Helper-Skripte in ~/.local/bin verlinken
mkdir -p "${HOME}/.local/bin"
ln -sf "${REPO_DIR}/scripts/set-wallpaper.sh" "${HOME}/.local/bin/custom-os-wallpaper"
ln -sf "${REPO_DIR}/scripts/capture.sh" "${HOME}/.local/bin/custom-os-capture"
ln -sf "${REPO_DIR}/scripts/generate-wallpapers.py" "${HOME}/.local/bin/custom-os-wallpapers-init"
ln -sf "${REPO_DIR}/scripts/update-manager.sh" "${HOME}/.local/bin/custom-os-update"
ln -sf "${REPO_DIR}/scripts/auto-agent.py" "${HOME}/.local/bin/custom-os-agent"
ln -sf "${REPO_DIR}/scripts/setup-unity.sh" "${HOME}/.local/bin/custom-os-setup-unity"
ln -sf "${REPO_DIR}/scripts/apps-manager.sh" "${HOME}/.local/bin/custom-os-apps"
chmod +x "${REPO_DIR}/scripts/set-wallpaper.sh" "${REPO_DIR}/scripts/capture.sh" "${REPO_DIR}/scripts/generate-wallpapers.py" "${REPO_DIR}/scripts/update-manager.sh" "${REPO_DIR}/scripts/auto-agent.py" "${REPO_DIR}/scripts/setup-auto-agent.sh" "${REPO_DIR}/scripts/install-packet-tracer.sh" "${REPO_DIR}/scripts/setup-unity.sh" "${REPO_DIR}/scripts/apps-manager.sh"
echo "[Link] ~/.local/bin/custom-os-wallpaper, custom-os-capture, custom-os-wallpapers-init, custom-os-update, custom-os-agent, custom-os-setup-unity, custom-os-apps"

# 'Gemini Chats', 'Auto-Agent', 'WhatsApp' & 'OneNote' als eigene Desktop-Apps im Launcher registrieren
mkdir -p "${HOME}/.local/share/applications" "${HOME}/.local/share/icons/hicolor/scalable/apps"
ln -sf "${REPO_DIR}/config/ags/assets/gemini-chats.svg" "${HOME}/.local/share/icons/hicolor/scalable/apps/custom-os-gemini-chats.svg"
ln -sf "${REPO_DIR}/config/ags/assets/whatsapp.svg" "${HOME}/.local/share/icons/hicolor/scalable/apps/custom-os-whatsapp.svg"
ln -sf "${REPO_DIR}/config/ags/assets/onenote.svg" "${HOME}/.local/share/icons/hicolor/scalable/apps/custom-os-onenote.svg"
cat > "${HOME}/.local/share/applications/custom-os-chats.desktop" <<'EOF'
[Desktop Entry]
Name=Gemini Chats
Comment=Gespeicherte KI-Chats ansehen und weiterschreiben
Exec=ags request open-chats
Icon=custom-os-gemini-chats
Terminal=false
Type=Application
Categories=Utility;
EOF
cat > "${HOME}/.local/share/applications/custom-os-agent.desktop" <<'EOF'
[Desktop Entry]
Name=Auto-Agent
Comment=Einstellungen für den automatischen Aufgaben-Agent (Super + Shift + G)
Exec=ags request open-agent-settings
Icon=custom-os-gemini-chats
Terminal=false
Type=Application
Categories=Utility;
EOF
cat > "${HOME}/.local/share/applications/whatsapp.desktop" <<'EOF'
[Desktop Entry]
Name=WhatsApp
Comment=WhatsApp Nachrichten & Anrufe (Wayland App)
Exec=google-chrome-stable --ozone-platform=wayland --app=https://web.whatsapp.com
Icon=custom-os-whatsapp
Terminal=false
Type=Application
Categories=Network;InstantMessaging;
Keywords=whatsapp;chat;nachrichten;messenger;
EOF
cat > "${HOME}/.local/share/applications/onenote.desktop" <<'EOF'
[Desktop Entry]
Name=Microsoft OneNote
Comment=Notizbücher & Schulnotizen in OneNote
Exec=google-chrome-stable --ozone-platform=wayland --app=https://www.onenote.com/notebooks
Icon=custom-os-onenote
Terminal=false
Type=Application
Categories=Office;Education;
Keywords=onenote;microsoft;notizen;schule;office;
EOF
command -v gtk-update-icon-cache &>/dev/null && gtk-update-icon-cache -f -t "${HOME}/.local/share/icons/hicolor" >/dev/null 2>&1 || true
command -v update-desktop-database &>/dev/null && update-desktop-database "${HOME}/.local/share/applications" >/dev/null 2>&1 || true
