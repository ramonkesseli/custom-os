#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Cisco Packet Tracer Installer (Arch Linux + Hyprland/Wayland)
# ==============================================================================
# Unterstützt Packet Tracer 9.x (.deb mit AppImage) & 8.x (.deb klassisch).
# Setzt automatisch QT_QPA_PLATFORM=xcb damit Packet Tracer unter Wayland
# stabil läuft, und registriert .pkt / .pka Dateien.
# ==============================================================================
set -euo pipefail

if [[ "${EUID}" -eq 0 ]]; then
  echo "[FEHLER] Bitte als normaler Benutzer (ohne sudo) ausführen."
  exit 1
fi

echo "============================================================"
echo " Custom OS — Cisco Packet Tracer Installer"
echo "============================================================"

# 1. Benötigte Arch-Pakete installieren (inkl. fuse2 für PT 9.x AppImage + XCB)
echo "[1/4] Installiere Abhängigkeiten (fuse2, binutils, XCB/Qt-Libs)..."
sudo pacman -S --needed --noconfirm \
  fuse2 binutils tar xdg-utils \
  libxcb xcb-util xcb-util-wm xcb-util-image xcb-util-keysyms xcb-util-renderutil \
  libxkbcommon-x11 fontconfig mesa

# 2. Nach Cisco Packet Tracer .deb oder .AppImage suchen
find_installer() {
  local found=""
  for dir in "${HOME}/Downloads" "${HOME}" "/tmp"; do
    [[ -d "${dir}" ]] || continue
    found="$(find "${dir}" -maxdepth 2 -type f \( -iname '*packet*tracer*.deb' -o -iname '*packet*tracer*.AppImage' \) 2>/dev/null | sort -r | head -n 1 || true)"
    if [[ -n "${found}" ]]; then
      echo "${found}"
      return 0
    fi
  done
  return 1
}

INSTALLER="$(find_installer || true)"

if [[ -z "${INSTALLER}" ]]; then
  echo ""
  echo "[2/4] Kein Packet-Tracer-Download in ~/Downloads gefunden."
  echo "      Cisco benötigt einen kostenlosen NetAcad-Login zum Herunterladen."
  echo "      Öffne jetzt die offizielle Cisco-Downloadseite in Chrome..."
  echo ""
  echo "  -> Lade dort bitte: 'Ubuntu Desktop (64-bit) .deb'"
  echo "  -> Sobald der Download in ~/Downloads fertig ist, drücke hier ENTER."
  echo ""

  if command -v google-chrome-stable &>/dev/null; then
    nohup google-chrome-stable --ozone-platform=wayland "https://www.netacad.com/resources/lab-downloads" >/dev/null 2>&1 &
  elif command -v xdg-open &>/dev/null; then
    nohup xdg-open "https://www.netacad.com/resources/lab-downloads" >/dev/null 2>&1 &
  fi

  while true; do
    read -r -p "Drücke ENTER, sobald die .deb-Datei in ~/Downloads liegt (oder Ctrl+C zum Abbrechen): "
    INSTALLER="$(find_installer || true)"
    if [[ -n "${INSTALLER}" ]]; then
      break
    fi
    echo "  Noch keine *Packet*Tracer*.deb in ~/Downloads gefunden — bitte kurz warten bis der Download abgeschlossen ist."
  done
fi

echo "[2/4] Gefunden: ${INSTALLER}"

# 3. Entpacken & nach /opt/pt installieren
echo "[3/4] Installiere Cisco Packet Tracer nach /opt/pt..."
WORK_DIR="$(mktemp -d /tmp/custom-os-pt-XXXXXX)"
trap 'rm -rf "${WORK_DIR}"' EXIT

sudo mkdir -p /opt/pt

if [[ "${INSTALLER,,}" == *.appimage ]]; then
  sudo cp -f "${INSTALLER}" /opt/pt/packettracer.AppImage
  sudo chmod +x /opt/pt/packettracer.AppImage
else
  cd "${WORK_DIR}"
  ar x "${INSTALLER}"
  DATA_TAR="$(ls data.tar.* 2>/dev/null | head -n 1 || true)"
  if [[ -z "${DATA_TAR}" ]]; then
    echo "[FEHLER] Konnte data.tar.* nicht aus ${INSTALLER} entpacken."
    exit 1
  fi
  mkdir -p extract
  tar -xf "${DATA_TAR}" -C extract

  if [[ -d extract/opt/pt ]]; then
    sudo rm -rf /opt/pt
    sudo cp -a extract/opt/pt /opt/pt
  else
    APPIMG="$(find extract -type f -iname '*.AppImage' | head -n 1 || true)"
    if [[ -n "${APPIMG}" ]]; then
      sudo cp -f "${APPIMG}" /opt/pt/packettracer.AppImage
      sudo chmod +x /opt/pt/packettracer.AppImage
    else
      echo "[FEHLER] Konnte /opt/pt oder AppImage im Paket nicht finden."
      exit 1
    fi
  fi
fi

# Start-Binary ermitteln (PT 9.x AppImage oder PT 8.x klassisch)
PT_EXEC=""
if [[ -f /opt/pt/packettracer.AppImage ]]; then
  sudo chmod +x /opt/pt/packettracer.AppImage
  PT_EXEC="/opt/pt/packettracer.AppImage"
elif [[ -f /opt/pt/packettracer ]]; then
  sudo chmod +x /opt/pt/packettracer
  PT_EXEC="/opt/pt/packettracer"
elif [[ -f /opt/pt/bin/PacketTracer ]]; then
  sudo chmod +x /opt/pt/bin/PacketTracer
  PT_EXEC="/opt/pt/bin/PacketTracer"
else
  echo "[FEHLER] Keine ausführbare Packet-Tracer-Datei in /opt/pt gefunden."
  exit 1
fi

# Wayland-sicherer Wrapper in /usr/local/bin/packettracer (QT_QPA_PLATFORM=xcb!)
echo "[4/4] Erstelle Hyprland/Wayland-Wrapper & Desktop-App..."
sudo tee /usr/local/bin/packettracer >/dev/null <<EOF
#!/usr/bin/env bash
export QT_QPA_PLATFORM=xcb
export GDK_BACKEND=x11
exec "${PT_EXEC}" "\$@"
EOF
sudo chmod +x /usr/local/bin/packettracer

# Icon suchen (falls im Paket enthalten)
PT_ICON="network-wired"
for cand in /opt/pt/art/app.png /opt/pt/art/app_student.png /usr/share/icons/hicolor/256x256/apps/packettracer.png; do
  if [[ -f "${cand}" ]]; then
    PT_ICON="${cand}"
    break
  fi
done

mkdir -p "${HOME}/.local/share/applications"
cat > "${HOME}/.local/share/applications/cisco-packet-tracer.desktop" <<EOF
[Desktop Entry]
Name=Cisco Packet Tracer
Comment=Netzwerk-Simulation für Schule & CCNA
Exec=/usr/local/bin/packettracer %f
Icon=${PT_ICON}
Terminal=false
Type=Application
Categories=Education;Network;
MimeType=application/x-pkt;application/x-pka;application/x-pkz;
StartupWMClass=PacketTracer
EOF

command -v update-desktop-database &>/dev/null && update-desktop-database "${HOME}/.local/share/applications" >/dev/null 2>&1 || true

echo ""
echo "============================================================"
echo " Fertig! Cisco Packet Tracer ist installiert."
echo "   - Starten über: Super + Space -> 'Cisco Packet Tracer'"
echo "   - Oder im Terminal: packettracer"
echo "   - Auto-Agent für Aufgaben: Super + I -> Auto-Agent"
echo "     (Profil 'Cisco Packet Tracer' wählen & Aufgabe einfügen)"
echo "============================================================"
