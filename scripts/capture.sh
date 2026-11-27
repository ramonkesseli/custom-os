#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Screenshot-Editor (satty) & Screen-Recorder (wf-recorder)
# ==============================================================================
set -euo pipefail

MODE="${1:-screenshot}"
SHOT_DIR="${HOME}/Pictures/Screenshots"
REC_DIR="${HOME}/Videos/Recordings"
mkdir -p "${SHOT_DIR}" "${REC_DIR}"

case "${MODE}" in
  screenshot)
    REGION="$(slurp)" || exit 0
    FILE="${SHOT_DIR}/screenshot-$(date +%Y%m%d-%H%M%S).png"
    if command -v satty &>/dev/null; then
      grim -g "${REGION}" - | satty \
        --filename - \
        --fullscreen \
        --output-filename "${FILE}" \
        --copy-command "wl-copy" \
        --early-exit
    else
      grim -g "${REGION}" "${FILE}"
      wl-copy < "${FILE}"
      command -v notify-send &>/dev/null && notify-send "Screenshot gespeichert" "${FILE} (in Zwischenablage kopiert)"
    fi
    ;;

  screenshot-full)
    FILE="${SHOT_DIR}/screenshot-$(date +%Y%m%d-%H%M%S).png"
    grim "${FILE}"
    wl-copy < "${FILE}"
    command -v notify-send &>/dev/null && notify-send "Vollbild-Screenshot" "${FILE}"
    ;;

  record)
    if pgrep -x wf-recorder >/dev/null; then
      pkill -INT -x wf-recorder
      command -v notify-send &>/dev/null && notify-send "Aufnahme gestoppt" "Gespeichert in ${REC_DIR}"
      exit 0
    fi
    if ! command -v wf-recorder &>/dev/null; then
      command -v notify-send &>/dev/null && notify-send "wf-recorder fehlt" "Installiere mit: sudo pacman -S wf-recorder"
      exit 1
    fi
    REGION="$(slurp)" || exit 0
    FILE="${REC_DIR}/recording-$(date +%Y%m%d-%H%M%S).mp4"
    command -v notify-send &>/dev/null && notify-send "Bildschirmaufnahme gestartet" "Erneut Super + Shift + R zum Stoppen"
    nohup wf-recorder -g "${REGION}" -f "${FILE}" >/dev/null 2>&1 &
    ;;

  *)
    echo "Nutzung: custom-os-capture [screenshot|screenshot-full|record]"
    exit 1
    ;;
esac
