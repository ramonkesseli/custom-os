#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Live Material-3 Wallpaper & Theme Switcher
# ==============================================================================
# Nutzung: custom-os-wallpaper /pfad/zum/bild.jpg
#          custom-os-wallpaper --random
# ==============================================================================
set -euo pipefail

WALL_DIR="${HOME}/Pictures/Wallpapers"
TARGET="${1:-}"

if [[ "${TARGET}" == "--random" || -z "${TARGET}" ]]; then
  TARGET="$(find "${WALL_DIR}" -maxdepth 1 -type f \( -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' -o -iname '*.webp' \) | shuf -n 1 || true)"
fi

if [[ -z "${TARGET}" || ! -f "${TARGET}" ]]; then
  echo "Kein gültiges Wallpaper gefunden in ${WALL_DIR}"
  exit 1
fi

# Aktuelles Wallpaper für hyprlock (Boot-Login & Lockscreen) merken
ln -sf "${TARGET}" "${HOME}/.config/hypr/current-wallpaper.png"

# 1. Wallpaper setzen (awww -> swww -> swaybg Fallback)
if command -v awww &>/dev/null; then
  if ! pgrep -x awww-daemon >/dev/null; then
    nohup awww-daemon >/dev/null 2>&1 &
    sleep 0.5
  fi
  awww img "${TARGET}" \
    --transition-type grow \
    --transition-pos 0.5,0.5 \
    --transition-duration 0.7 \
    --transition-fps 60 || true
elif command -v swww &>/dev/null; then
  if ! pgrep -x swww-daemon >/dev/null; then
    nohup swww-daemon >/dev/null 2>&1 &
    sleep 0.5
  fi
  swww img "${TARGET}" \
    --transition-type grow \
    --transition-pos 0.5,0.5 \
    --transition-duration 0.7 \
    --transition-fps 60 || true
elif command -v swaybg &>/dev/null; then
  pkill -x swaybg >/dev/null 2>&1 || true
  setsid -f swaybg -i "${TARGET}" -m fill >/dev/null 2>&1
fi

# 2. Material-3 Palette neu generieren (Hyprland, AGS, Ghostty, GTK4)
matugen image "${TARGET}" --mode dark --source-color-index 0

# 3. Hyprland, Ghostty & AGS CSS live neu laden
hyprctl reload >/dev/null 2>&1 || true
pkill -USR2 ghostty >/dev/null 2>&1 || true
ags request reload-style >/dev/null 2>&1 || true

echo "Material-3 Theme aktualisiert für: ${TARGET}"
