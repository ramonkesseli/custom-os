#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Unity Hub, .NET SDK, Unity MCP & Antigravity Unity Setup
# ==============================================================================
# Installiert:
#   1. .NET SDK + Runtime (für C# / Roslyn / DotRush IntelliSense), uv & Keyring
#   2. Unity Hub (AUR: unityhub) inkl. Hyprland/Wayland-Fix (SDL_VIDEODRIVER=x11)
#   3. Beste Unity-Extensions für deine lokale Antigravity IDE:
#      - nromanov.dotrush                 (Roslyn C# IntelliSense & Debugger)
#      - antigravity-unity.antigravity-unity (Unity Integration & Debugger)
#      - kleber-swf.unity-code-snippets   (Unity C# Snippets)
#      - tobiah.unity-tools               (Unity-Dokumentation & Helfer)
#      - slevesque.shader                 (ShaderLab / HLSL Highlighting)
#   4. Unity MCP Bridge (CoplayDev/unity-mcp / mcpforunityserver) in
#      ~/.gemini/antigravity/mcp_config.json
# ==============================================================================
set -euo pipefail

if [[ "${EUID}" -eq 0 ]]; then
  echo "[FEHLER] Bitte als normaler Benutzer (ohne sudo) ausführen."
  exit 1
fi

echo "============================================================"
echo " Custom OS — Unity Hub, Unity MCP & Antigravity Setup"
echo "============================================================"

# 1. .NET SDK, uv (für Unity MCP), Keyring (für Unity Hub Login) & Build-Abhängigkeiten
echo "[1/5] Installiere .NET SDK, uv (Unity MCP) & Unity-Abhängigkeiten..."
sudo pacman -S --needed --noconfirm \
  dotnet-sdk dotnet-runtime aspnet-runtime \
  python uv libxml2-legacy \
  libsecret gnome-keyring xdg-utils \
  libxcb libxss libxtst nss gtk3 unzip zip cpio

# 2. Unity Hub aus dem AUR
echo "[2/5] Installiere Unity Hub aus dem AUR..."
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
echo "[3/5] Konfiguriere Unity Hub für Hyprland/Wayland..."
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
echo "[4/5] Installiere Unity & C# Extensions in Antigravity..."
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

# 5. Unity MCP (CoplayDev/unity-mcp) für Antigravity IDE vorkonfigurieren
echo "[5/5] Richte Unity MCP (mcpforunityserver) für Antigravity ein..."
UVX_BIN="$(command -v uvx || echo "uvx")"
MCP_CONFIG_DIR="${HOME}/.gemini/antigravity"
MCP_CONFIG_FILE="${MCP_CONFIG_DIR}/mcp_config.json"
mkdir -p "${MCP_CONFIG_DIR}"

echo "  -> Lade mcpforunityserver in den uv-Cache (damit der erste Start sofort klappt)..."
"${UVX_BIN}" --from mcpforunityserver mcp-for-unity --help >/dev/null 2>&1 || \
  echo "  [Hinweis] Vorab-Download von mcpforunityserver übersprungen (wird beim ersten Start automatisch geladen)."

python3 - "${MCP_CONFIG_FILE}" "${UVX_BIN}" <<'PY'
import json
import os
import shutil
import sys

cfg_path, uvx_bin = sys.argv[1], sys.argv[2]
data = {}

if os.path.exists(cfg_path):
    try:
        with open(cfg_path, "r", encoding="utf-8") as f:
            loaded = json.load(f)
        if isinstance(loaded, dict):
            data = loaded
    except Exception:
        backup = cfg_path + ".bak"
        shutil.copy2(cfg_path, backup)
        print(f"  [Hinweis] Ungültige bestehende Config gesichert nach: {backup}")

servers = data.get("mcpServers")
if not isinstance(servers, dict):
    servers = {}
    data["mcpServers"] = servers

servers["unityMCP"] = {
    "command": uvx_bin,
    "args": [
        "--from",
        "mcpforunityserver",
        "mcp-for-unity",
        "--transport",
        "stdio",
    ],
}

with open(cfg_path, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2)
    f.write("\n")

print(f"  -> Unity MCP eingetragen in: {cfg_path}")
PY

echo ""
echo "============================================================"
echo " Fertig! Unity Hub, Unity MCP & Antigravity-Setup abgeschlossen."
echo ""
echo " Kurzer 1x-Schritt im Unity Editor (pro Projekt):"
echo "  1. Window -> Package Manager -> '+' -> Add package from git URL:"
echo "     a) IDE-Integration:"
echo "        https://github.com/billythekidz/UnityAntigravityIDE.git"
echo "     b) Unity MCP (AI-Steuerung, Play-Mode & Tests):"
echo "        https://github.com/CoplayDev/unity-mcp.git?path=/MCPForUnity#main"
echo "  2. Edit -> Preferences -> External Tools -> External Script Editor:"
echo "     'Antigravity' wählen & 'Regenerate project files' klicken."
echo "  3. Window -> MCP for Unity -> Transport auf 'Stdio' stellen & starten."
echo "  4. In Antigravity: oben rechts '...' -> Manage MCP Servers -> Refresh."
echo ""
echo " Danach kann Antigravity direkt Szenen, GameObjects, Skripte,"
echo " Console-Logs, Play-Mode und Unity Test Runner steuern!"
echo "============================================================"
