#!/usr/bin/env bash
set -euo pipefail

MOUNT_POINT="${MEDIA_ROOT:-/mnt/media}"
TARGET_UID="${PUID:-$(id -u)}"
TARGET_GID="${PGID:-$(id -g)}"

echo "=========================================="
echo "💾 pi-plex External USB Drive Setup"
echo "=========================================="
echo ""
echo "⚡ Power Note: 2.5\" spinning USB HDDs can draw up to 1A on spin-up."
echo "   For maximum stability on Raspberry Pi 4, use a USB SSD, wall-powered"
echo "   drive, or a powered USB 3.0 hub."
echo ""
echo "Detected block devices:"
echo "------------------------------------------"
lsblk -o NAME,SIZE,FSTYPE,LABEL,MOUNTPOINT,MODEL -e 7
echo "------------------------------------------"
echo ""

if mountpoint -q "$MOUNT_POINT"; then
  echo "✅ $MOUNT_POINT is already mounted:"
  df -h "$MOUNT_POINT"
  read -r -p "Ensure /mnt/media directory tree & permissions are set and exit? [Y/n] " keep_mount
  if [[ ! "${keep_mount:-Y}" =~ ^[Nn]$ ]]; then
    sudo mkdir -p \
      "$MOUNT_POINT/downloads/incomplete" \
      "$MOUNT_POINT/downloads/complete/movies" \
      "$MOUNT_POINT/downloads/complete/tv" \
      "$MOUNT_POINT/library/movies" \
      "$MOUNT_POINT/library/tv" \
      "$MOUNT_POINT/.transcode"
    sudo chown -R "$TARGET_UID:$TARGET_GID" "$MOUNT_POINT"
    echo "✅ Directory structure verified under $MOUNT_POINT."
    exit 0
  fi
fi

read -r -p "Enter the partition to mount (e.g. /dev/sda1 — NEVER mmcblk0*): " DEVICE
if [[ -z "$DEVICE" || ! -b "$DEVICE" ]]; then
  echo "❌ '$DEVICE' is not a valid block device. Aborting."
  exit 1
fi

if [[ "$DEVICE" == *mmcblk0* ]]; then
  echo "❌ Refusing to touch the Raspberry Pi microSD boot card ($DEVICE). Aborting."
  exit 1
fi

CURRENT_FSTYPE="$(lsblk -no FSTYPE "$DEVICE" | head -n1 || true)"
echo "Selected device: $DEVICE (current filesystem: ${CURRENT_FSTYPE:-unformatted})"

if [[ "$CURRENT_FSTYPE" != "ext4" ]]; then
  echo ""
  echo "⚠️  Recommended filesystem for Raspberry Pi + hardlinks is ext4."
  read -r -p "Format $DEVICE as ext4? THIS ERASES ALL DATA ON $DEVICE! Type 'YES' to format, or press Enter to keep '$CURRENT_FSTYPE': " confirm_fmt
  if [[ "$confirm_fmt" == "YES" ]]; then
    echo "🧹 Unmounting $DEVICE (if mounted) and formatting as ext4..."
    sudo umount "$DEVICE" 2>/dev/null || true
    sudo mkfs.ext4 -L pi-plex-media "$DEVICE"
    CURRENT_FSTYPE="ext4"
  elif [[ -z "$CURRENT_FSTYPE" ]]; then
    echo "❌ Device has no filesystem and was not formatted. Aborting."
    exit 1
  fi
fi

UUID="$(sudo blkid -s UUID -o value "$DEVICE")"
if [[ -z "$UUID" ]]; then
  echo "❌ Could not read UUID for $DEVICE. Aborting."
  exit 1
fi

echo "📌 Device UUID: $UUID (fs: $CURRENT_FSTYPE)"
sudo mkdir -p "$MOUNT_POINT"

# Backup /etc/fstab and add persistent nofail entry
sudo cp /etc/fstab "/etc/fstab.bak.$(date +%Y%m%d%H%M%S)"
if grep -q "$MOUNT_POINT" /etc/fstab; then
  echo "⚠️  Existing entry for $MOUNT_POINT found in /etc/fstab — replacing it."
  sudo sed -i "\|[[:space:]]$MOUNT_POINT[[:space:]]|d" /etc/fstab
fi

MOUNT_OPTS="defaults,nofail,noatime,x-systemd.device-timeout=10"
if [[ "$CURRENT_FSTYPE" == "exfat" || "$CURRENT_FSTYPE" == "ntfs" || "$CURRENT_FSTYPE" == "ntfs3" ]]; then
  MOUNT_OPTS="${MOUNT_OPTS},uid=${TARGET_UID},gid=${TARGET_GID}"
fi

echo "UUID=${UUID}  ${MOUNT_POINT}  ${CURRENT_FSTYPE}  ${MOUNT_OPTS}  0  2" | sudo tee -a /etc/fstab >/dev/null

echo "🔗 Mounting $MOUNT_POINT..."
sudo systemctl daemon-reload 2>/dev/null || true
sudo mount -a

if ! mountpoint -q "$MOUNT_POINT"; then
  echo "❌ Mount failed! Check 'dmesg | tail' and /etc/fstab."
  exit 1
fi

echo "📁 Creating atomic-move media directory tree..."
sudo mkdir -p \
  "$MOUNT_POINT/downloads/incomplete" \
  "$MOUNT_POINT/downloads/complete/movies" \
  "$MOUNT_POINT/downloads/complete/tv" \
  "$MOUNT_POINT/library/movies" \
  "$MOUNT_POINT/library/tv" \
  "$MOUNT_POINT/.transcode"

sudo chown -R "$TARGET_UID:$TARGET_GID" "$MOUNT_POINT"

echo ""
echo "✅ External drive ready!"
df -h "$MOUNT_POINT"
echo ""
echo "Next step: add your PLEX_CLAIM token to .env and run 'make deploy'."
