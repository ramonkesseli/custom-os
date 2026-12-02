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
chmod +x "${REPO_DIR}/scripts/set-wallpaper.sh" "${REPO_DIR}/scripts/capture.sh" "${REPO_DIR}/scripts/generate-wallpapers.py" "${REPO_DIR}/scripts/update-manager.sh"
echo "[Link] ~/.local/bin/custom-os-wallpaper, custom-os-capture, custom-os-wallpapers-init, custom-os-update"

# 'Gemini Chats' als eigene Desktop-App im Launcher registrieren
mkdir -p "${HOME}/.local/share/applications"
cat > "${HOME}/.local/share/applications/custom-os-chats.desktop" <<'EOF'
[Desktop Entry]
Name=Gemini Chats
Comment=Gespeicherte KI-Chats ansehen und weiterschreiben
Exec=ags request open-chats
Icon=accessories-text-editor
Terminal=false
Type=Application
Categories=Utility;
EOF
