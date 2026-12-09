#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Google Docs / Sheets / Slides / Drive Web-Apps & Office MIME-Handler
# ==============================================================================
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_DIR="${HOME}/.local/share/applications"
BIN_DIR="${HOME}/.local/bin"

mkdir -p "${APP_DIR}" "${BIN_DIR}"
ln -sf "${REPO_DIR}/scripts/open-in-google-office.sh" "${BIN_DIR}/custom-os-google-office"
chmod +x "${REPO_DIR}/scripts/open-in-google-office.sh"

# 1. Google Docs (rahmenlose Web-App)
cat > "${APP_DIR}/google-docs.desktop" <<'EOF'
[Desktop Entry]
Name=Google Docs
Comment=Dokumente erstellen und bearbeiten
Exec=google-chrome-stable --ozone-platform=wayland --app=https://docs.google.com/document/u/0/
Icon=x-office-document
Terminal=false
Type=Application
Categories=Office;WordProcessor;
EOF

# 2. Google Sheets
cat > "${APP_DIR}/google-sheets.desktop" <<'EOF'
[Desktop Entry]
Name=Google Sheets
Comment=Tabellenkalkulation in Google Workspace
Exec=google-chrome-stable --ozone-platform=wayland --app=https://docs.google.com/spreadsheets/u/0/
Icon=x-office-spreadsheet
Terminal=false
Type=Application
Categories=Office;Spreadsheet;
EOF

# 3. Google Slides
cat > "${APP_DIR}/google-slides.desktop" <<'EOF'
[Desktop Entry]
Name=Google Slides
Comment=Präsentationen in Google Workspace
Exec=google-chrome-stable --ozone-platform=wayland --app=https://docs.google.com/presentation/u/0/
Icon=x-office-presentation
Terminal=false
Type=Application
Categories=Office;Presentation;
EOF

# 4. Google Drive
cat > "${APP_DIR}/google-drive.desktop" <<'EOF'
[Desktop Entry]
Name=Google Drive
Comment=Cloud-Dateien und Google Workspace
Exec=google-chrome-stable --ozone-platform=wayland --app=https://drive.google.com/drive/my-drive
Icon=folder-remote
Terminal=false
Type=Application
Categories=Office;Network;
EOF

# 5. Standard-Handler für lokale .docx / .xlsx / .pptx / .odt Dateien
cat > "${APP_DIR}/google-office-handler.desktop" <<EOF
[Desktop Entry]
Name=Google Docs / Office (Chrome)
Comment=Öffnet lokale Office-Dateien direkt in Google Chrome
Exec=${BIN_DIR}/custom-os-google-office %f
Icon=x-office-document
Terminal=false
NoDisplay=true
Type=Application
MimeType=application/vnd.openxmlformats-officedocument.wordprocessingml.document;application/msword;application/vnd.oasis.opendocument.text;application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;application/vnd.ms-excel;application/vnd.oasis.opendocument.spreadsheet;application/vnd.openxmlformats-officedocument.presentationml.presentation;application/vnd.ms-powerpoint;application/vnd.oasis.opendocument.presentation;
EOF

# MIME-Zuordnungen setzen
OFFICE_MIMES=(
  application/vnd.openxmlformats-officedocument.wordprocessingml.document
  application/msword
  application/vnd.oasis.opendocument.text
  application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
  application/vnd.ms-excel
  application/vnd.oasis.opendocument.spreadsheet
  application/vnd.openxmlformats-officedocument.presentationml.presentation
  application/vnd.ms-powerpoint
  application/vnd.oasis.opendocument.presentation
)

for mime in "${OFFICE_MIMES[@]}"; do
  xdg-mime default google-office-handler.desktop "${mime}" || true
done

# 6. NVIDIA GeForce NOW (Cloud Gaming als rahmenlose App)
cat > "${APP_DIR}/geforce-now.desktop" <<'EOF'
[Desktop Entry]
Name=NVIDIA GeForce NOW
Comment=Cloud Gaming direkt im Custom OS
Exec=google-chrome-stable --ozone-platform=wayland --app=https://play.geforcenow.com
Icon=input-gaming
Terminal=false
Type=Application
Categories=Game;Network;
EOF

# 7. Spotify & Teams nativer Wayland-Start (verhindert XWayland-Abbruch unter Hyprland)
if [[ -f /usr/share/applications/spotify.desktop ]]; then
  sed 's|^Exec=spotify.*|Exec=spotify --enable-features=UseOzonePlatform --ozone-platform=wayland %U|' \
    /usr/share/applications/spotify.desktop > "${APP_DIR}/spotify.desktop"
fi

TEAMS_BIN="$(command -v teams-for-linux 2>/dev/null || ls /opt/teams-for-linux/teams-for-linux /usr/bin/teams-for-linux 2>/dev/null | head -n 1 || true)"
if [[ -n "${TEAMS_BIN}" ]]; then
  cat > "${APP_DIR}/teams-for-linux.desktop" <<EOF
[Desktop Entry]
Name=Microsoft Teams
Comment=Microsoft Teams (Wayland)
Exec=${TEAMS_BIN} --enable-features=UseOzonePlatform --ozone-platform=wayland %U
Icon=teams-for-linux
Terminal=false
Type=Application
Categories=Network;InstantMessaging;
Keywords=teams;microsoft;chat;meeting;
EOF
fi

if [[ -f /usr/share/applications/curseforge.desktop ]]; then
  sed 's|^Exec=\([^ ]*\)\(.*\)|Exec=\1 --enable-features=UseOzonePlatform --ozone-platform=wayland\2|' \
    /usr/share/applications/curseforge.desktop > "${APP_DIR}/curseforge.desktop"
fi

# 8. Custom OS Einstellungen App (erscheint direkt in Super / Alle Apps)
cat > "${APP_DIR}/custom-os-settings.desktop" <<'EOF'
[Desktop Entry]
Name=Einstellungen
Comment=Custom OS Design, Widgets, Netzwerk, Anzeige & System
Exec=ags request toggle-settings
Icon=preferences-system
Terminal=false
Type=Application
Categories=Settings;System;
Keywords=settings;einstellungen;theme;wallpaper;widgets;wlan;bluetooth;
EOF

update-desktop-database "${APP_DIR}" >/dev/null 2>&1 || true
echo "[OK] Google Workspace, GeForce NOW, Einstellungen, Spotify/Teams-Wayland & Office-Dateizuordnung eingerichtet."
