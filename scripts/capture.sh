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
    grim -g "${REGION}" "${FILE}"
    wl-copy --type image/png < "${FILE}"
    command -v notify-send &>/dev/null && notify-send "Screenshot in Zwischenablage" "Gespeichert: $(basename "${FILE}")"
    ;;

  screenshot-edit)
    REGION="$(slurp)" || exit 0
    FILE="${SHOT_DIR}/screenshot-$(date +%Y%m%d-%H%M%S).png"
    if command -v satty &>/dev/null; then
      grim -g "${REGION}" - | satty \
        --filename - \
        --fullscreen \
        --output-filename "${FILE}" \
        --copy-command "wl-copy --type image/png" \
        --early-exit
    else
      grim -g "${REGION}" "${FILE}"
      wl-copy --type image/png < "${FILE}"
      command -v notify-send &>/dev/null && notify-send "Screenshot in Zwischenablage" "Gespeichert: $(basename "${FILE}")"
    fi
    ;;

  screenshot-full)
    FILE="${SHOT_DIR}/screenshot-$(date +%Y%m%d-%H%M%S).png"
    grim "${FILE}"
    wl-copy --type image/png < "${FILE}"
    command -v notify-send &>/dev/null && notify-send "Vollbild-Screenshot in Zwischenablage" "Gespeichert: $(basename "${FILE}")"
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

  gemini)
    REGION="$(slurp)" || exit 0
    TMP_SHOT="/tmp/custom-os-gemini-shot.png"
    grim -g "${REGION}" "${TMP_SHOT}"
    ags request toggle-launcher-screenshot >/dev/null 2>&1 || true
    ;;

  *)
    echo "Nutzung: custom-os-capture [screenshot|screenshot-edit|screenshot-full|gemini|record]"
    exit 1
    ;;
esac
