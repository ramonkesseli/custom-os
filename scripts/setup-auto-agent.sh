#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Auto-Agent Setup (ydotool + wtype + uinput Rechte)
# ==============================================================================
set -euo pipefail

echo "============================================================"
echo " Custom OS — Auto-Agent Setup (ydotool & wtype)"
echo "============================================================"

echo "[1/3] Installiere ydotool & wtype..."
sudo pacman -S --needed --noconfirm ydotool wtype

echo "[2/3] Richte /dev/uinput Rechte für Benutzer ${USER} ein..."
sudo tee /etc/udev/rules.d/80-custom-os-uinput.rules >/dev/null <<'EOF'
KERNEL=="uinput", GROUP="input", MODE="0660", OPTIONS+="static_node=uinput"
EOF
sudo usermod -aG input "${USER}"
sudo udevadm control --reload-rules
sudo udevadm trigger /dev/uinput 2>/dev/null || true
sudo chgrp input /dev/uinput 2>/dev/null || true
sudo chmod 0660 /dev/uinput 2>/dev/null || true

echo "[3/3] Aktiviere ydotoold Benutzer-Dienst..."
systemctl --user enable --now ydotool.service 2>/dev/null || {
  pgrep -x ydotoold >/dev/null || nohup ydotoold >/dev/null 2>&1 &
}

echo ""
echo "============================================================"
echo " Fertig! Auto-Agent ist bereit (Shortcut: Super + Shift + G)"
echo " Hinweis: Falls Klicks noch nicht sofort reagieren, 1x kurz"
echo " neu anmelden, damit die 'input'-Gruppe aktiv wird."
echo "============================================================"
