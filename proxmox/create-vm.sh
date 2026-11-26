#!/usr/bin/env bash
# ==============================================================================
# Custom OS — Proxmox VM Setup Script
# ==============================================================================
# Führe dieses Skript direkt auf deinem Proxmox VE Host aus (als root).
# Es lädt bei Bedarf die aktuelle Arch Linux ISO herunter und erstellt eine
# für Hyprland (Wayland + VirtIO-GPU) optimierte UEFI-VM.
#
# Nutzung:
#   bash create-vm.sh
#   VMID=210 VM_NAME=custom-os-dev RAM=8192 CORES=4 bash create-vm.sh
# ==============================================================================

set -euo pipefail

# --- Konfiguration (per Umgebungsvariable überschreibbar) ---
VMID="${VMID:-200}"
VM_NAME="${VM_NAME:-custom-os-test}"
STORAGE="${STORAGE:-local-lvm}"
ISO_STORAGE="${ISO_STORAGE:-local}"
ISO_DIR="${ISO_DIR:-/var/lib/vz/template/iso}"
ISO_NAME="${ISO_NAME:-archlinux-x86_64.iso}"
ISO_URL="${ISO_URL:-https://geo.mirror.pkgbuild.com/iso/latest/archlinux-x86_64.iso}"
CORES="${CORES:-4}"
RAM="${RAM:-8192}"        # MB (8 GB empfohlen für flüssiges Wayland + Chrome + IDE)
DISK_SIZE="${DISK_SIZE:-40}"       # GB (ohne 'G'-Suffix für Proxmox qm)
BRIDGE="${BRIDGE:-vmbr0}"
VGA_TYPE="${VGA_TYPE:-virtio-gl}"  # virtio-gl (3D) oder virtio (Fallback)

echo "============================================================"
echo " Custom OS — Proxmox VM Generator"
echo "============================================================"
echo " VMID      : ${VMID}"
echo " Name      : ${VM_NAME}"
echo " CPU / RAM : ${CORES} Cores / ${RAM} MB"
echo " Disk      : ${DISK_SIZE} auf ${STORAGE}"
echo " Grafik    : ${VGA_TYPE}"
echo "============================================================"

if ! command -v qm &>/dev/null; then
  echo "[FEHLER] 'qm' nicht gefunden. Bitte direkt auf dem Proxmox-Host ausführen."
  exit 1
fi

if qm status "${VMID}" &>/dev/null; then
  echo "[FEHLER] VM ${VMID} existiert bereits. Setze eine andere VMID, z. B.: VMID=205 bash create-vm.sh"
  exit 1
fi

# 1. Arch ISO herunterladen, falls noch nicht vorhanden
ISO_PATH="${ISO_DIR}/${ISO_NAME}"
if [[ ! -f "${ISO_PATH}" ]]; then
  echo "[1/4] Lade aktuelle Arch Linux ISO herunter..."
  mkdir -p "${ISO_DIR}"
  curl -fL --progress-bar -o "${ISO_PATH}" "${ISO_URL}"
else
  echo "[1/4] Arch Linux ISO bereits vorhanden: ${ISO_PATH}"
fi

# 2. VM anlegen (Q35 + OVMF UEFI + VirtIO-SCSI + VirtIO-GPU)
echo "[2/4] Erstelle VM ${VMID} (${VM_NAME})..."
qm create "${VMID}" \
  --name "${VM_NAME}" \
  --machine q35 \
  --bios ovmf \
  --cpu host \
  --cores "${CORES}" \
  --memory "${RAM}" \
  --balloon 0 \
  --net0 "virtio,bridge=${BRIDGE}" \
  --scsihw virtio-scsi-single \
  --vga "${VGA_TYPE},memory=512" \
  --audio0 "device=ich9-intel-hda,driver=spice" \
  --agent enabled=1 \
  --ostype l26 \
  --tablet 1

# 3. EFI-Disk & System-Disk anlegen + ISO einhängen
echo "[3/4] Konfiguriere EFI-Disk, System-Disk (${DISK_SIZE}) und ISO..."
qm set "${VMID}" --efidisk0 "${STORAGE}:1,efitype=4m,pre-enrolled-keys=0"
qm set "${VMID}" --scsi0 "${STORAGE}:${DISK_SIZE},discard=on,iothread=1,ssd=1"
qm set "${VMID}" --ide2 "${ISO_STORAGE}:iso/${ISO_NAME},media=cdrom"
qm set "${VMID}" --boot "order=scsi0;ide2"

# 4. Fertig
echo "[4/4] VM ${VMID} erfolgreich erstellt!"
echo ""
echo "Nächste Schritte:"
echo "  1. Starte die VM:   qm start ${VMID}"
echo "  2. Öffne die Konsole in Proxmox (SPICE empfohlen für 3D/Audio/Copy-Paste)."
echo "  3. Im Arch Live-System: 'loadkeys de_CH-latin1' und 'archinstall' ausführen:"
echo "     - Profile: Minimal"
echo "     - Audio: PipeWire"
echo "     - Network: NetworkManager"
echo "     - Bootloader: systemd-boot"
echo "     - Zusätzliche Pakete: git base-devel openssh"
echo "  4. Nach dem Reboot in die VM einloggen und ausführen:"
echo "     git clone https://github.com/ramonkesseli/custom-os.git ~/custom-os"
echo "     cd ~/custom-os && ./scripts/install.sh"
