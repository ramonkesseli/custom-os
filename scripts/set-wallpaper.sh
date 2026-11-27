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

# 1. Weicher Übergang via swww
if pgrep -x swww-daemon >/dev/null; then
  swww img "${TARGET}" \
    --transition-type grow \
    --transition-pos 0.5,0.5 \
    --transition-duration 0.7 \
    --transition-fps 60
fi

# 2. Material-3 Palette neu generieren (Hyprland, AGS, Ghostty, GTK4)
matugen image "${TARGET}" --mode dark --source-color-index 0

# 3. Hyprland & AGS CSS live neu laden
hyprctl reload >/dev/null 2>&1 || true
if pgrep -x ags >/dev/null; then
  ags request reload-style >/dev/null 2>&1 || true
fi

echo "Material-3 Theme aktualisiert für: ${TARGET}"
