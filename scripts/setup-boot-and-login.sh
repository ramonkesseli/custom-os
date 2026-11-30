#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Material-3 Bootscreen (Plymouth) & Nahtloser Hyprlock-Login
# ==============================================================================
# Richtet ein:
#   1. Eigenes Material-3 Dark Plymouth-Boot-Theme ('custom-os') ohne Boot-Text
#   2. Stille Kernel-Parameter (quiet splash) für systemd-boot
#   3. Nahtloser greetd-Start direkt in Hyprland + hyprlock (1:1 identisch
#      mit dem Sperrbildschirm bei Super + L / Deckel zuklappen!)
# ==============================================================================

set -euo pipefail

if [[ "${EUID}" -eq 0 ]]; then
  echo "[FEHLER] Bitte als normaler Benutzer mit sudo-Rechten ausführen."
  exit 1
fi

TARGET_USER="${USER}"
THEME_DIR="/usr/share/plymouth/themes/custom-os"

echo "============================================================"
echo " Custom OS — Bootscreen (Plymouth) & Hyprlock-Login Setup"
echo "============================================================"

# 1. Plymouth installieren
echo "[1/5] Installiere Plymouth..."
sudo pacman -S --needed --noconfirm plymouth

# 2. Eigenes Material-3 Dark Plymouth-Theme anlegen
echo "[2/5] Erstelle Material-3 Plymouth-Theme ('custom-os')..."
sudo mkdir -p "${THEME_DIR}"

# Minimalistisches Logo (✦ + Balken-Grafik) per Python (ohne externe Abhaengigkeiten) erzeugen
sudo python3 - <<'PY'
import os, struct, zlib

def write_png(path, w, h, pixels):
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw.extend(pixels[y * w * 4 : (y + 1) * w * 4])
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)

# 1. Sparkle-Logo (120x120, Material-3 Primary #b5c4ff)
W, H = 120, 120
cx, cy = W / 2.0, H / 2.0
px = bytearray(W * H * 4)
for y in range(H):
    for x in range(W):
        dx = abs(x - cx) / 52.0
        dy = abs(y - cy) / 52.0
        # 4-zackiger Material-3 Sparkle (Astroid-Kurve)
        d = (dx ** 0.55) + (dy ** 0.55)
        if d <= 1.0:
            alpha = int(max(0, min(255, (1.0 - d) * 900)))
            i = (y * W + x) * 4
            px[i:i+4] = bytes([181, 196, 255, alpha])
write_png("/usr/share/plymouth/themes/custom-os/logo.png", W, H, px)

# 2. Progress-Track (220x6, #282a33)
TW, TH = 220, 6
tpx = bytearray(TW * TH * 4)
for y in range(TH):
    for x in range(TW):
        i = (y * TW + x) * 4
        tpx[i:i+4] = bytes([40, 42, 51, 255])
write_png("/usr/share/plymouth/themes/custom-os/bar-bg.png", TW, TH, tpx)

# 3. Progress-Fill (64x6, #b5c4ff)
FW, FH = 64, 6
fpx = bytearray(FW * FH * 4)
for y in range(FH):
    for x in range(FW):
        i = (y * FW + x) * 4
        fpx[i:i+4] = bytes([181, 196, 255, 255])
write_png("/usr/share/plymouth/themes/custom-os/bar-fg.png", FW, FH, fpx)
PY

sudo tee "${THEME_DIR}/custom-os.plymouth" >/dev/null <<'EOF'
[Plymouth Theme]
Name=Custom OS
Description=Material-3 Dark Mode Bootscreen
ModuleName=script

[script]
ImageDir=/usr/share/plymouth/themes/custom-os
ScriptFile=/usr/share/plymouth/themes/custom-os/custom-os.script
EOF

sudo tee "${THEME_DIR}/custom-os.script" >/dev/null <<'EOF'
Window.SetBackgroundTopColor(0.071, 0.075, 0.094);
Window.SetBackgroundBottomColor(0.071, 0.075, 0.094);

logo.image = Image("logo.png");
logo.sprite = Sprite(logo.image);
logo.sprite.SetX(Window.GetWidth() / 2 - logo.image.GetWidth() / 2);
logo.sprite.SetY(Window.GetHeight() / 2 - logo.image.GetHeight() / 2 - 24);

bar_bg.image = Image("bar-bg.png");
bar_bg.sprite = Sprite(bar_bg.image);
bar_x = Window.GetWidth() / 2 - bar_bg.image.GetWidth() / 2;
bar_y = Window.GetHeight() / 2 + 64;
bar_bg.sprite.SetX(bar_x);
bar_bg.sprite.SetY(bar_y);

bar_fg.image = Image("bar-fg.png");
bar_fg.sprite = Sprite(bar_fg.image);
bar_fg.sprite.SetY(bar_y);

progress = 0;
fun refresh_callback () {
  progress = (progress + 2) % 312;
  offset = progress;
  if (offset > 156) offset = 312 - offset;
  bar_fg.sprite.SetX(bar_x + offset);
}
Plymouth.SetRefreshFunction(refresh_callback);

prompt_sprite = Sprite();
bullet_sprite = Sprite();
fun display_password_callback (prompt, bullets) {
  prompt_img = Image.Text(prompt, 0.89, 0.89, 0.91);
  prompt_sprite.SetImage(prompt_img);
  prompt_sprite.SetX(Window.GetWidth() / 2 - prompt_img.GetWidth() / 2);
  prompt_sprite.SetY(bar_y + 28);

  dots = "";
  for (i = 0; i < bullets; i++) dots += "• ";
  bullet_img = Image.Text(dots, 0.71, 0.77, 1.0);
  bullet_sprite.SetImage(bullet_img);
  bullet_sprite.SetX(Window.GetWidth() / 2 - bullet_img.GetWidth() / 2);
  bullet_sprite.SetY(bar_y + 56);
}
Plymouth.SetDisplayPasswordFunction(display_password_callback);

fun display_normal_callback () {
  prompt_sprite.SetImage(Image.Text("", 1, 1, 1));
  bullet_sprite.SetImage(Image.Text("", 1, 1, 1));
}
Plymouth.SetDisplayNormalFunction(display_normal_callback);
EOF

# 3. Stille Kernel-Parameter (quiet splash) VOR mkinitcpio setzen (wichtig für UKI!)
echo "[3/5] Aktiviere stilles Booten (quiet splash)..."
KERNEL_PARAMS="quiet splash loglevel=3 rd.udev.log_priority=3 udev.log_level=3 vt.global_cursor_default=0"
sudo bash -c "
  UPDATED=0
  if [[ -f /etc/kernel/cmdline ]]; then
    if ! grep -q 'splash' /etc/kernel/cmdline; then
      CURRENT=\$(tr '\n' ' ' < /etc/kernel/cmdline | sed 's/[[:space:]]*$//')
      echo \"\${CURRENT} ${KERNEL_PARAMS}\" > /etc/kernel/cmdline
      echo '  [OK] UKI cmdline aktualisiert: /etc/kernel/cmdline'
    else
      echo '  [OK] /etc/kernel/cmdline enthält bereits splash'
    fi
    UPDATED=1
  fi

  if [[ -d /boot/loader/entries ]]; then
    for entry in /boot/loader/entries/*.conf; do
      [[ -f \"\${entry}\" ]] || continue
      if ! grep -q 'splash' \"\${entry}\"; then
        sed -i \"/^options / s/\$/ ${KERNEL_PARAMS}/\" \"\${entry}\"
        echo \"  [OK] systemd-boot Eintrag aktualisiert: \${entry}\"
      fi
      UPDATED=1
    done
  fi

  if [[ -f /etc/default/grub ]]; then
    if ! grep -q 'splash' /etc/default/grub; then
      sed -i \"s/^GRUB_CMDLINE_LINUX_DEFAULT=\\\"/GRUB_CMDLINE_LINUX_DEFAULT=\\\"${KERNEL_PARAMS} /\" /etc/default/grub
      grub-mkconfig -o /boot/grub/grub.cfg
      echo '  [OK] GRUB aktualisiert'
    fi
    UPDATED=1
  fi

  if [[ \"\${UPDATED}\" -eq 0 ]]; then
    echo '  [WARNUNG] Keine Bootloader-Konfiguration gefunden (/etc/kernel/cmdline, systemd-boot oder GRUB).'
  fi
"

# 4. mkinitcpio (frühes KMS + plymouth NACH kms) & Plymouth-Theme (ShowDelay=0) bauen
echo "[4/5] Konfiguriere mkinitcpio (i915 + plymouth nach kms) & baue Initramfs/UKI..."
if [[ ! -f /etc/mkinitcpio.conf.bak-custom-os ]]; then
  sudo cp /etc/mkinitcpio.conf /etc/mkinitcpio.conf.bak-custom-os
fi

# Frühes Intel KMS (i915) aktivieren, falls Intel-GPU vorhanden
if lspci 2>/dev/null | grep -qiE 'VGA.*Intel|Display.*Intel'; then
  if ! grep -Eq '^MODULES=.*i915' /etc/mkinitcpio.conf; then
    sudo sed -i 's/^MODULES=(/MODULES=(i915 /; s/^MODULES=(i915 )/MODULES=(i915)/' /etc/mkinitcpio.conf
    echo "  [OK] Intel KMS Modul (i915) in /etc/mkinitcpio.conf eingetragen"
  fi
fi

# plymouth sauber NACH kms platzieren (bzw. nach systemd/udev falls kein kms vorhanden)
sudo python3 - <<'PY'
import re

path = "/etc/mkinitcpio.conf"
with open(path, "r") as f:
    content = f.read()

def fix_hooks(match):
    hooks = [h for h in match.group(1).split() if h != "plymouth"]
    if "kms" in hooks:
        idx = hooks.index("kms") + 1
    elif "systemd" in hooks:
        idx = hooks.index("systemd") + 1
    elif "udev" in hooks:
        idx = hooks.index("udev") + 1
    else:
        idx = len(hooks)
    hooks.insert(idx, "plymouth")
    return f"HOOKS=({' '.join(hooks)})"

new_content = re.sub(r"^HOOKS=\(([^)]*)\)", fix_hooks, content, flags=re.MULTILINE)
with open(path, "w") as f:
    f.write(new_content)
PY
echo "  [OK] HOOKS aktualisiert: $(grep '^HOOKS=' /etc/mkinitcpio.conf)"

# Plymouth sofort ohne 5s-Verzögerung anzeigen
sudo mkdir -p /etc/plymouth
sudo tee /etc/plymouth/plymouthd.conf >/dev/null <<'EOF'
[Daemon]
Theme=custom-os
ShowDelay=0
DeviceTimeout=8
EOF

# Initramfs & UKI mit neuen HOOKS + /etc/kernel/cmdline neu bauen
sudo plymouth-set-default-theme -R custom-os

# 5. greetd auf nahtlosen Start direkt in Hyprland + hyprlock umstellen
echo "[5/5] Konfiguriere nahtlosen Material-3 Login (greetd -> Hyprland + hyprlock)..."
sudo tee /etc/greetd/config.toml >/dev/null <<EOF
[terminal]
vt = 1

[initial_session]
command = "start-hyprland"
user = "${TARGET_USER}"

[default_session]
command = "tuigreet --time --remember --cmd start-hyprland"
user = "greeter"
EOF

# Aktuelles Wallpaper als Lockscreen-Hintergrund bereitstellen
WALL_FIRST="$(find "${HOME}/Pictures/Wallpapers" -maxdepth 1 -type f 2>/dev/null | head -n 1 || true)"
if [[ -n "${WALL_FIRST}" && ! -e "${HOME}/.config/hypr/current-wallpaper.png" ]]; then
  ln -sf "${WALL_FIRST}" "${HOME}/.config/hypr/current-wallpaper.png"
fi

echo ""
echo "============================================================"
echo " Fertig! Beim nächsten Neustart siehst du:"
echo "   1. Deinen Material-3 Custom-OS Bootscreen (ohne Text-Spam)"
echo "   2. Direkt deinen Material-3 hyprlock Login-Screen"
echo "      (1:1 identisch mit Super + L & Deckel zuklappen!)"
echo "============================================================"
