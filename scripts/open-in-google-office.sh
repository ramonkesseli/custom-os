#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Öffnet lokale Office-Dateien (.docx/.xlsx/.pptx) in Google Chrome
# (mit Googles offizieller Erweiterung "Office Editing for Docs, Sheets & Slides")
# ==============================================================================
set -euo pipefail

FILE="${1:-}"
if [[ -z "${FILE}" ]]; then
  exec google-chrome-stable --ozone-platform=wayland --app="https://drive.google.com/drive/my-drive"
fi

ABS_PATH="$(realpath "${FILE}")"
exec google-chrome-stable --ozone-platform=wayland "file://${ABS_PATH}"
