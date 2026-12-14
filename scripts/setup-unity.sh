#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Unity Hub, .NET SDK & Antigravity Unity Extensions Setup
# ==============================================================================
# Installiert:
#   1. .NET SDK + Runtime (für C# / Roslyn / DotRush IntelliSense) & Keyring
#   2. Unity Hub (AUR: unityhub) inkl. Hyprland/Wayland-Fix (SDL_VIDEODRIVER=x11)
#   3. Beste Unity-Extensions für deine lokale Antigravity IDE:
#      - nromanov.dotrush                 (Roslyn C# IntelliSense & Debugger)
#      - antigravity-unity.antigravity-unity (Unity Integration & Debugger)
#      - kleber-swf.unity-code-snippets   (Unity C# Snippets)
#      - tobiah.unity-tools               (Unity-Dokumentation & Helfer)
#      - slevesque.shader                 (ShaderLab / HLSL Highlighting)
# ==============================================================================
set -euo pipefail

if [[ "${EUID}" -eq 0 ]]; then
  echo "[FEHLER] Bitte als normaler Benutzer (ohne sudo) ausführen."
  exit 1
fi

echo "============================================================"
echo " Custom OS — Unity Hub & Antigravity Unity Setup"
echo "============================================================"

# 1. .NET SDK, Keyring (für Unity Hub Login) & Build-Abhängigkeiten
echo "[1/4] Installiere .NET SDK, Runtime & Unity-Abhängigkeiten..."
sudo pacman -S --needed --noconfirm \
  dotnet-sdk dotnet-runtime aspnet-runtime \
  libsecret gnome-keyring xdg-utils \
  libxcb libxss libxtst nss gtk3 unzip zip cpio

# 2. Unity Hub (+ optional ncurses5-compat-libs für IL2CPP / WebGL) aus dem AUR
echo "[2/4] Installiere Unity Hub aus dem AUR..."
AUR_HELPER=""
if command -v paru &>/dev/null; then
  AUR_HELPER="paru"
elif command -v yay &>/dev/null; then
  AUR_HELPER="yay"
else
  echo "[FEHLER] Weder paru noch yay gefunden."
  exit 1
fi

"${AUR_HELPER}" -S --needed --noconfirm unityhub

# 3. Hyprland/Wayland-sicherer Desktop-Eintrag (verhindert 'Desktop is 0x0' Bug im Unity Editor)
echo "[3/4] Konfiguriere Unity Hub für Hyprland/Wayland..."
APP_DIR="${HOME}/.local/share/applications"
mkdir -p "${APP_DIR}"

if [[ -f /usr/share/applications/unityhub.desktop ]]; then
  sed 's|^Exec=.*|Exec=env SDL_VIDEODRIVER=x11 GDK_BACKEND=x11 /usr/bin/unityhub %U|' \
    /usr/share/applications/unityhub.desktop > "${APP_DIR}/unityhub.desktop"
else
  cat > "${APP_DIR}/unityhub.desktop" <<'EOF'
[Desktop Entry]
Name=Unity Hub
Comment=Unity Projekte & Editor-Versionen verwalten
Exec=env SDL_VIDEODRIVER=x11 GDK_BACKEND=x11 /usr/bin/unityhub %U
Icon=unityhub
Terminal=false
Type=Application
Categories=Development;IDE;
MimeType=x-scheme-handler/unityhub;
EOF
fi
xdg-mime default unityhub.desktop x-scheme-handler/unityhub 2>/dev/null || true
command -v update-desktop-database &>/dev/null && update-desktop-database "${APP_DIR}" >/dev/null 2>&1 || true

# 4. Unity-Plugins in der lokalen Antigravity IDE installieren
echo "[4/4] Installiere Unity & C# Extensions in Antigravity..."
if command -v antigravity &>/dev/null; then
  EXTENSIONS=(
    "nromanov.dotrush"
    "antigravity-unity.antigravity-unity"
    "kleber-swf.unity-code-snippets"
    "tobiah.unity-tools"
    "slevesque.shader"
  )
  for ext in "${EXTENSIONS[@]}"; do
    echo "  -> Installiere Extension: ${ext}"
    antigravity --install-extension "${ext}" --force 2>/dev/null || \
      echo "     [Hinweis] '${ext}' konnte nicht per CLI installiert werden (kann direkt in Antigravity unter Extensions gesucht werden)."
  done
else
  echo "  [Hinweis] 'antigravity' CLI nicht im PATH gefunden — Extensions bitte in Antigravity unter Ctrl+Shift+X installieren."
fi

echo ""
echo "============================================================"
echo " Fertig! Unity Hub & Antigravity Unity-Setup abgeschlossen."
echo ""
echo " Kurzer 1x-Schritt im Unity Editor (pro Projekt):"
echo "  1. Window -> Package Manager -> '+' -> Add package from git URL:"
echo "     https://github.com/billythekidz/UnityAntigravityIDE.git"
echo "  2. Edit -> Preferences -> External Tools -> External Script Editor:"
echo "     'Antigravity' wählen & 'Regenerate project files' klicken."
echo ""
echo " Danach startet ein Doppelklick auf jedes C#-Skript in Unity"
echo " direkt deine lokale Antigravity IDE mit vollem IntelliSense & Debugger!"
echo "============================================================"
