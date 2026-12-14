#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Apps & Versionen Manager (pacman + AUR / paru)
# ==============================================================================
# Befehle:
#   custom-os-apps list           Liefert JSON mit allen Apps, Versionen & Updates
#   custom-os-apps update <pkg>   Aktualisiert einzelnes Paket (oder 'all')
# ==============================================================================
set -euo pipefail

CMD="${1:-list}"
shift || true

case "${CMD}" in
  list)
    python3 - <<'PY'
import json, os, shutil, subprocess

def run_lines(cmd, timeout=18):
    try:
        out = subprocess.check_output(cmd, text=True, stderr=subprocess.DEVNULL, timeout=timeout)
        return [l.strip() for l in out.splitlines() if l.strip()]
    except subprocess.CalledProcessError as e:
        # checkupdates / paru -Qu geben Exit-Code 2 bzw. 1 zurück wenn keine Updates vorliegen
        if e.output:
            return [l.strip() for l in e.output.splitlines() if l.strip()]
        return []
    except Exception:
        return []

# 1. Alle installierten Pakete (Name -> Version)
installed = {}
for line in run_lines(["pacman", "-Q"], timeout=8):
    parts = line.split()
    if len(parts) >= 2:
        installed[parts[0]] = parts[1]

# 2. Verfügbare Updates aus offiziellen Repos + AUR sammeln
updates = {}  # pkg -> (current, latest, source)

if shutil.which("checkupdates"):
    for line in run_lines(["checkupdates"], timeout=18):
        # Format: "pkg oldver -> newver"
        parts = line.split()
        if len(parts) >= 4 and parts[2] == "->":
            updates[parts[0]] = (parts[1], parts[3], "repo")

aur_helper = "paru" if shutil.which("paru") else ("yay" if shutil.which("yay") else "")
if aur_helper:
    # AUR-Updates live gegen AUR-RPC prüfen (ohne sudo!)
    for line in run_lines([aur_helper, "-Qua"], timeout=18):
        parts = line.split()
        if len(parts) >= 4 and parts[2] == "->":
            updates[parts[0]] = (parts[1], parts[3], "aur")
    # Fallback falls checkupdates nicht installiert ist: Repo-Updates über -Qun prüfen
    if not shutil.which("checkupdates"):
        for line in run_lines([aur_helper, "-Qun"], timeout=12):
            parts = line.split()
            if len(parts) >= 4 and parts[2] == "->":
                updates.setdefault(parts[0], (parts[1], parts[3], "repo"))

# 3. Kuratierte Haupt-Apps (Name, mögliche Paketnamen, Kategorie, Install-Aktion)
FEATURED_DEFS = [
    ("Antigravity IDE", ["antigravity", "antigravity-bin"], "antigravity", "Dev"),
    ("Unity Hub", ["unityhub", "unityhub-beta"], "__unity__", "Dev"),
    ("Google Chrome", ["google-chrome"], "google-chrome", "Web"),
    ("Microsoft Teams", ["teams-for-linux-bin", "teams-for-linux"], "teams-for-linux-bin", "Chat"),
    ("Spotify", ["spotify"], "spotify", "Medien"),
    ("Steam", ["steam"], "steam", "Gaming"),
    ("Prism Launcher (MC)", ["prismlauncher"], "prismlauncher", "Gaming"),
    ("CurseForge", ["curseforge", "curseforge-appimage"], "curseforge", "Gaming"),
    ("Ghostty Terminal", ["ghostty"], "ghostty", "System"),
    ("Hyprland", ["hyprland", "hyprland-git"], "hyprland", "System"),
    ("AGS Desktop Shell", ["aylurs-gtk-shell-git", "aylurs-gtk-shell"], "aylurs-gtk-shell-git", "System"),
]

featured = []
seen_pkgs = set()

for label, candidates, default_pkg, category in FEATURED_DEFS:
    matched = next((p for p in candidates if p in installed), None)
    if matched:
        seen_pkgs.add(matched)
        ver = installed[matched]
        upd = updates.get(matched)
        featured.append({
            "name": label,
            "pkg": matched,
            "category": category,
            "installed": True,
            "version": ver,
            "latest": upd[1] if upd else ver,
            "hasUpdate": bool(upd),
            "action": matched,
        })
    else:
        featured.append({
            "name": label,
            "pkg": default_pkg,
            "category": category,
            "installed": False,
            "version": "",
            "latest": "",
            "hasUpdate": False,
            "action": default_pkg,
        })

# Cisco Packet Tracer (manuell unter /opt/pt installiert)
pt_installed = os.path.isdir("/opt/pt") or bool(shutil.which("packettracer"))
featured.append({
    "name": "Cisco Packet Tracer",
    "pkg": "packettracer",
    "category": "Schule",
    "installed": pt_installed,
    "version": "Installiert" if pt_installed else "",
    "latest": "",
    "hasUpdate": False,
    "action": "__packettracer__",
})

# Weitere verfügbare Updates (die nicht schon oben gelistet sind)
other_updates = []
for pkg, (cur, latest, src) in sorted(updates.items()):
    if pkg in seen_pkgs:
        continue
    other_updates.append({
        "name": pkg,
        "pkg": pkg,
        "version": cur,
        "latest": latest,
        "source": src,
    })

# Sortierung: Zuerst Apps mit Update, dann installierte Apps, dann nicht installierte
featured.sort(key=lambda x: (0 if x["hasUpdate"] else (1 if x["installed"] else 2)))

print(json.dumps({
    "ok": True,
    "totalUpdates": len(updates),
    "featured": featured,
    "otherUpdates": other_updates[:30],
}, ensure_ascii=False))
PY
    ;;

  update)
    TARGET="${1:-all}"
    AUR_HELPER="$(command -v paru || command -v yay || true)"
    if [[ -z "${AUR_HELPER}" ]]; then
      echo "[FEHLER] Weder paru noch yay installiert."
      exit 1
    fi

    if [[ "${TARGET}" == "all" ]]; then
      echo "Aktualisiere alle Arch- & AUR-Pakete (${AUR_HELPER} -Syu)..."
      "${AUR_HELPER}" -Syu
    elif [[ "${TARGET}" == "__unity__" ]]; then
      bash "${HOME}/custom-os/scripts/setup-unity.sh"
    elif [[ "${TARGET}" == "__packettracer__" ]]; then
      bash "${HOME}/custom-os/scripts/install-packet-tracer.sh"
    else
      echo "Installiere / aktualisiere ${TARGET}..."
      "${AUR_HELPER}" -S --noconfirm "${TARGET}"
    fi
    ;;

  *)
    echo "Nutzung: custom-os-apps [list|update <pkg|all>]"
    exit 1
    ;;
esac
