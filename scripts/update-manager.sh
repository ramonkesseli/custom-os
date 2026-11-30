#!/usr/bin/env bash
# ==============================================================================
# Custom OS — 1-Click Update & Snapshot Manager (ext4 & btrfs kompatibel)
# ==============================================================================
# Befehle:
#   custom-os-update check               Prüft auf GitHub-Updates (JSON)
#   custom-os-update snapshot [grund]    Erstellt lokalen Wiederherstellungspunkt
#   custom-os-update list                Listet alle Snapshots (JSON)
#   custom-os-update apply               Erstellt Snapshot -> git pull -> link -> reload
#   custom-os-update rollback [id]       Springt auf Snapshot zurück (Standard: neuester)
# ==============================================================================

set -euo pipefail

REPO_DIR="${CUSTOM_OS_REPO:-${HOME}/custom-os}"
SNAP_ROOT="${HOME}/.local/share/custom-os/snapshots"
MAX_SNAPSHOTS=15

mkdir -p "${SNAP_ROOT}"

if [[ ! -d "${REPO_DIR}/.git" ]]; then
  echo '{"ok":false,"error":"Repository ~/custom-os nicht gefunden"}'
  exit 1
fi

cd "${REPO_DIR}"

create_snapshot() {
  local reason="${1:-Manueller Snapshot}"
  local id
  id="$(date +%Y%m%d-%H%M%S)"
  local dir="${SNAP_ROOT}/${id}"
  mkdir -p "${dir}"

  local short_commit full_commit subject created
  short_commit="$(git rev-parse --short HEAD)"
  full_commit="$(git rev-parse HEAD)"
  subject="$(git log -1 --pretty=%s)"
  created="$(date '+%d.%m.%Y %H:%M')"

  # Benutzer-Config sichern (Widgets, Notizen, config.json)
  if [[ -d "${HOME}/.config/custom-os" ]]; then
    cp -a "${HOME}/.config/custom-os" "${dir}/config-custom-os"
  fi

  # Wichtige System-Boot-Configs als Referenz sichern (soweit lesbar)
  mkdir -p "${dir}/etc-backup"
  for f in /etc/mkinitcpio.conf /etc/kernel/cmdline /etc/greetd/config.toml /etc/plymouth/plymouthd.conf; do
    [[ -r "${f}" ]] && cp -f "${f}" "${dir}/etc-backup/" 2>/dev/null || true
  done

  python3 - "${dir}/meta.json" "${id}" "${created}" "${reason}" "${short_commit}" "${full_commit}" "${subject}" <<'PY'
import json, sys
out, sid, created, reason, short_c, full_c, subj = sys.argv[1:]
with open(out, "w") as f:
    json.dump({
        "id": sid,
        "created": created,
        "reason": reason,
        "commit": short_c,
        "fullCommit": full_c,
        "subject": subj[:72],
    }, f, ensure_ascii=False, indent=2)
PY

  # Ältere Snapshots über MAX_SNAPSHOTS aufräumen
  local count
  count="$(find "${SNAP_ROOT}" -mindepth 1 -maxdepth 1 -type d | wc -l)"
  if [[ "${count}" -gt "${MAX_SNAPSHOTS}" ]]; then
    find "${SNAP_ROOT}" -mindepth 1 -maxdepth 1 -type d | sort | head -n "$((count - MAX_SNAPSHOTS))" | xargs -r rm -rf
  fi

  echo "${id}"
}

restart_shell_async() {
  if command -v hyprctl &>/dev/null; then
    hyprctl reload >/dev/null 2>&1 || true
  fi
  # AGS sauber im Hintergrund neu starten, damit die JSON-Antwort zuerst ankommt
  nohup bash -c 'sleep 0.7; pkill -x gjs >/dev/null 2>&1 || true; sleep 0.3; ags run "$HOME/.config/ags/app.ts" >/dev/null 2>&1 &' >/dev/null 2>&1 &
}

CMD="${1:-check}"
shift || true

case "${CMD}" in
  check)
    git fetch origin main --quiet 2>/dev/null || true
    python3 - "${REPO_DIR}" <<'PY'
import json, subprocess, sys

repo = sys.argv[1]
def git(*args):
    return subprocess.check_output(["git", "-C", repo, *args], text=True, stderr=subprocess.DEVNULL).strip()

try:
    cur = git("rev-parse", "--short", "HEAD")
    cur_date = git("log", "-1", "--pretty=%cd", "--date=format:%d.%m. %H:%M")
    cur_subj = git("log", "-1", "--pretty=%s")
    behind_str = git("rev-list", "--count", "HEAD..origin/main")
    behind = int(behind_str or "0")
    updates = []
    boot_changed = False
    if behind > 0:
        lines = git("log", "--pretty=%h\t%s", "HEAD..origin/main").splitlines()
        for line in lines[:10]:
            parts = line.split("\t", 1)
            updates.append({"hash": parts[0], "subject": parts[1] if len(parts) > 1 else ""})
        diff_files = git("diff", "--name-only", "HEAD..origin/main").splitlines()
        boot_changed = any("setup-boot-and-login.sh" in f for f in diff_files)
    print(json.dumps({
        "ok": True,
        "current": cur,
        "currentDate": cur_date,
        "currentSubject": cur_subj[:72],
        "behind": behind,
        "updates": updates,
        "bootChanged": boot_changed,
    }, ensure_ascii=False))
except Exception as e:
    print(json.dumps({"ok": False, "error": str(e)}))
PY
    ;;

  snapshot)
    REASON="${*:-Manueller Snapshot}"
    SID="$(create_snapshot "${REASON}")"
    cat "${SNAP_ROOT}/${SID}/meta.json"
    ;;

  list)
    python3 - "${SNAP_ROOT}" <<'PY'
import glob, json, os, sys
root = sys.argv[1]
items = []
for meta in sorted(glob.glob(os.path.join(root, "*", "meta.json")), reverse=True):
    try:
        items.append(json.load(open(meta)))
    except Exception:
        pass
print(json.dumps(items, ensure_ascii=False))
PY
    ;;

  apply)
    OLD_HEAD="$(git rev-parse HEAD)"
    SID="$(create_snapshot "Vor Update")"

    git fetch origin main --quiet
    BOOT_CHANGED="false"
    if git diff --name-only "${OLD_HEAD}..origin/main" | grep -q "setup-boot-and-login.sh"; then
      BOOT_CHANGED="true"
      mkdir -p "${HOME}/.cache/custom-os"
      touch "${HOME}/.cache/custom-os/boot-pending"
    fi

    git checkout -- .
    git pull --ff-only origin main >/dev/null
    bash "${REPO_DIR}/scripts/link-dotfiles.sh" >/dev/null

    NEW_SHORT="$(git rev-parse --short HEAD)"
    restart_shell_async

    python3 - "${SID}" "${NEW_SHORT}" "${BOOT_CHANGED}" <<'PY'
import json, sys
sid, new_c, boot_c = sys.argv[1:]
print(json.dumps({
    "ok": True,
    "snapshotId": sid,
    "newCommit": new_c,
    "bootChanged": boot_c == "true",
}))
PY
    ;;

  rollback)
    TARGET_ID="${1:-}"
    if [[ -z "${TARGET_ID}" ]]; then
      TARGET_ID="$(find "${SNAP_ROOT}" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -r | head -n 1)"
    fi

    if [[ -z "${TARGET_ID}" || ! -f "${SNAP_ROOT}/${TARGET_ID}/meta.json" ]]; then
      echo '{"ok":false,"error":"Kein gültiger Snapshot gefunden"}'
      exit 1
    fi

    FULL_COMMIT="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["fullCommit"])' "${SNAP_ROOT}/${TARGET_ID}/meta.json")"
    SHORT_COMMIT="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["commit"])' "${SNAP_ROOT}/${TARGET_ID}/meta.json")"

    git checkout -- .
    git checkout -B main "${FULL_COMMIT}" >/dev/null 2>&1

    if [[ -d "${SNAP_ROOT}/${TARGET_ID}/config-custom-os" ]]; then
      mkdir -p "${HOME}/.config/custom-os"
      cp -a "${SNAP_ROOT}/${TARGET_ID}/config-custom-os/." "${HOME}/.config/custom-os/"
    fi

    bash "${REPO_DIR}/scripts/link-dotfiles.sh" >/dev/null
    restart_shell_async

    python3 - "${TARGET_ID}" "${SHORT_COMMIT}" <<'PY'
import json, sys
print(json.dumps({"ok": True, "snapshotId": sys.argv[1], "restoredCommit": sys.argv[2]}))
PY
    ;;

  *)
    echo "Nutzung: custom-os-update [check|snapshot|list|apply|rollback [id]]"
    exit 1
    ;;
esac
