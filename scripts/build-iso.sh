#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Bootfähiger Arch-ISO Generator (archiso)
# ==============================================================================
# Erstellt direkt auf deiner Arch-VM (oder einem Arch-PC) eine bootfähige
# 'custom-os-YYYY.MM.DD-x86_64.iso' für USB-Sticks (Rufus / Ventoy / dd).
#
# Was die ISO direkt mitbringt:
#   - Schweizer Tastaturlayout (sg-latin1) ab Boot-Sekunde 1
#   - Komplettes Custom-OS Repo direkt offline in der ISO eingebettet
#   - Geführter Befehl 'custom-os-setup' (WLAN -> archinstall mit Presets ->
#     automatischer Kopier- & Ersteinrichtungs-Hook für deinen Benutzer)
#
# Nutzung:
#   ./scripts/build-iso.sh
#   OUT_DIR=~/iso-out ./scripts/build-iso.sh
# ==============================================================================

set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT_DIR="${OUT_DIR:-${HOME}/custom-os-iso}"
WORK_DIR="/tmp/custom-os-archiso-work"
PROFILE_DIR="/tmp/custom-os-archiso-profile"

if [[ "${EUID}" -eq 0 ]]; then
  echo "[FEHLER] Bitte als normaler Benutzer mit sudo-Rechten ausführen, nicht als root."
  exit 1
fi

echo "============================================================"
echo " Custom OS — ISO Builder (archiso)"
echo " Repo   : ${REPO_DIR}"
echo " Output : ${OUT_DIR}"
echo "============================================================"

# 1. archiso installieren, falls nötig
if ! command -v mkarchiso &>/dev/null; then
  echo "[1/5] Installiere archiso..."
  sudo pacman -S --needed --noconfirm archiso
else
  echo "[1/5] archiso bereits installiert."
fi

# 2. Frisches offizielles Arch-releng-Profil als Basis kopieren
echo "[2/5] Bereite archiso-Profil vor..."
sudo rm -rf "${WORK_DIR}" "${PROFILE_DIR}"
mkdir -p "${OUT_DIR}"
cp -r /usr/share/archiso/configs/releng "${PROFILE_DIR}"

# 3. ISO-Branding & Pakete anpassen
echo "[3/5] Konfiguriere Custom-OS Branding, Schweizer Layout & Pakete..."
sed -i 's|^iso_name=.*|iso_name="custom-os"|' "${PROFILE_DIR}/profiledef.sh"
sed -i 's|^iso_label=.*|iso_label="CUSTOM_OS_$(date --date="@${SOURCE_DATE_EPOCH:-$(date +%s)}" +%Y%m)"|' "${PROFILE_DIR}/profiledef.sh"
sed -i 's|^iso_publisher=.*|iso_publisher="Ramon Kesseli <https://github.com/ramonkesseli/custom-os>"|' "${PROFILE_DIR}/profiledef.sh"
sed -i 's|^iso_application=.*|iso_application="Custom OS Live + Installer (Material-3 + Hyprland + Gemini)"|' "${PROFILE_DIR}/profiledef.sh"

# Nützliche Live-Pakete ergänzen
cat >> "${PROFILE_DIR}/packages.x86_64" <<'EOF'
git
github-cli
nano
jq
EOF

# Schweizer Tastaturlayout ab Boot aktivieren
mkdir -p "${PROFILE_DIR}/airootfs/etc"
echo "KEYMAP=sg-latin1" > "${PROFILE_DIR}/airootfs/etc/vconsole.conf"

# 4. Komplettes Custom-OS Repo + geführten 'custom-os-setup' Wizard in die ISO einbetten
echo "[4/5] Bette Custom-OS Repo & Setup-Wizard in die ISO ein..."
EMBED_DIR="${PROFILE_DIR}/airootfs/opt/custom-os"
mkdir -p "${EMBED_DIR}"
cp -a "${REPO_DIR}/." "${EMBED_DIR}/"
rm -rf "${EMBED_DIR}/config/ags/node_modules" "${EMBED_DIR}/config/ags/@girs"

# Boot-Begrüßung (MOTD)
cat > "${PROFILE_DIR}/airootfs/etc/motd" <<'EOF'

 ======================================================================
   CUSTOM OS (Material-3 Dark Mode + Hyprland + Gemini-Overlay)
 ======================================================================
   Tastatur: Schweizer Deutsch (sg-latin1) ist bereits aktiv!

   Starte die geführte Installation auf deinen Laptop mit:
     custom-os-setup

   (Optional zuerst WLAN verbinden:  iwctl station wlan0 connect "NAME")
 ======================================================================

EOF

# Geführter Installer-Wizard auf der Live-ISO
mkdir -p "${PROFILE_DIR}/airootfs/usr/local/bin"
cat > "${PROFILE_DIR}/airootfs/usr/local/bin/custom-os-setup" <<'WIZARD'
#!/usr/bin/env bash
set -euo pipefail

echo "============================================================"
echo " Custom OS — Laptop / PC Setup Wizard"
echo "============================================================"
echo ""
echo "Schritt 1: Internet prüfen..."
if ! ping -c 1 -W 3 archlinux.org >/dev/null 2>&1; then
  echo "Kein Internet erkannt. Verbinde dich zuerst per WLAN mit 'iwctl':"
  echo "  iwctl"
  echo "  station wlan0 scan"
  echo "  station wlan0 get-networks"
  echo "  station wlan0 connect \"DEIN_WLAN\""
  echo "  exit"
  echo ""
  read -rp "Drücke Enter, sobald Internet verbunden ist (oder Strg+C zum Abbrechen)..."
fi

echo ""
echo "Schritt 2: Starte archinstall (Schweiz, Minimal, PipeWire, NetworkManager, Pakete sind vorausgefüllt!)"
echo "  Du musst nur noch auswählen:"
echo "    1. Disk configuration (SSD + optional LUKS-Verschlüsselung)"
echo "    2. Authentication -> User account (Benutzer + Superuser/sudo = Yes)"
echo "    3. Install -> am Ende 'Exit archinstall' wählen!"
echo ""
read -rp "Enter drücken, um archinstall zu starten..."

cat > /tmp/custom-os-archinstall.json <<'PRESET'
{
  "archinstall-language": "English",
  "audio_config": {
    "audio": "pipewire"
  },
  "bootloader": "Systemd-boot",
  "hostname": "custom-os",
  "kernels": ["linux"],
  "locale_config": {
    "kb_layout": "sg-latin1",
    "sys_enc": "UTF-8",
    "sys_lang": "de_CH.UTF-8"
  },
  "mirror_config": {
    "mirror_regions": {
      "Switzerland": []
    }
  },
  "network_config": {
    "type": "nm"
  },
  "ntp": true,
  "packages": ["git", "base-devel", "openssh", "github-cli"],
  "profile_config": {
    "profile": {
      "main": "Minimal"
    }
  },
  "swap": true,
  "timezone": "Europe/Zurich"
}
PRESET

archinstall --config /tmp/custom-os-archinstall.json || archinstall

echo ""
echo "Schritt 3: Kopiere Custom-OS Repo ins neu installierte System..."
TARGET_HOME=""
for d in /mnt/home/*; do
  base="$(basename "${d}")"
  if [[ -d "${d}" && "${base}" != "lost+found" ]] && grep -q "^${base}:" /mnt/etc/passwd 2>/dev/null; then
    TARGET_HOME="${d}"
    break
  fi
done

if [[ -n "${TARGET_HOME}" ]]; then
  TARGET_USER="$(basename "${TARGET_HOME}")"
  mkdir -p "${TARGET_HOME}/custom-os"
  cp -a /opt/custom-os/. "${TARGET_HOME}/custom-os/"
  arch-chroot /mnt chown -R "${TARGET_USER}:${TARGET_USER}" "/home/${TARGET_USER}/custom-os"

  # Einmalige Ersteinrichtungs-Nachricht beim ersten Login einfügen
  cat >> "${TARGET_HOME}/.bash_profile" <<'HOOK'

# Custom OS — Automatischer Erststart-Hinweis
if [[ ! -f "${HOME}/.config/custom-os/.installed" && -x "${HOME}/custom-os/scripts/install.sh" ]]; then
  echo ""
  echo "============================================================"
  echo " Custom OS Erstinstallation wird gestartet..."
  echo "============================================================"
  if "${HOME}/custom-os/scripts/install.sh"; then
    mkdir -p "${HOME}/.config/custom-os"
    touch "${HOME}/.config/custom-os/.installed"
    echo "Fertig! Starte jetzt neu mit: sudo reboot"
  fi
fi
HOOK
  arch-chroot /mnt chown "${TARGET_USER}:${TARGET_USER}" "/home/${TARGET_USER}/.bash_profile"
  echo "[OK] Custom OS wurde nach /home/${TARGET_USER}/custom-os kopiert!"
  echo "     Nach dem Reboot einfach als '${TARGET_USER}' einloggen – install.sh startet automatisch!"
else
  echo "[INFO] /mnt/home/<user> nicht gefunden (wurde evtl. bereits ausgehängt)."
  echo "       Nach dem Reboot kannst du einfach klonen: gh repo clone ramonkesseli/custom-os ~/custom-os"
fi

echo ""
read -rp "Enter drücken zum Neustarten (USB-Stick danach abziehen)..."
reboot
WIZARD
chmod +x "${PROFILE_DIR}/airootfs/usr/local/bin/custom-os-setup"

# Executable-Rechte im profiledef.sh für archiso registrieren
sed -i '/^file_permissions=(/a \  ["/usr/local/bin/custom-os-setup"]="0:0:755"' "${PROFILE_DIR}/profiledef.sh"

# 5. ISO bauen!
echo "[5/5] Baue bootfähige Custom-OS ISO (dauert ca. 5–10 Min.)..."
sudo mkarchiso -v -w "${WORK_DIR}" -o "${OUT_DIR}" "${PROFILE_DIR}"

# Aufräumen
sudo rm -rf "${WORK_DIR}" "${PROFILE_DIR}"

ISO_FILE="$(ls -1t "${OUT_DIR}"/custom-os-*.iso | head -n 1)"
echo ""
echo "============================================================"
echo " FERTIG! Deine eigene Custom-OS ISO liegt bereit:"
echo "   ${ISO_FILE}"
echo "============================================================"
echo " Kopiere sie per scp auf deinen Windows-PC und flashe sie"
echo " mit Rufus oder Ventoy auf einen USB-Stick:"
echo "   scp ramon@<VM-IP>:${ISO_FILE} ."
echo "============================================================"
