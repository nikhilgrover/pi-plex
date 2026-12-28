#!/usr/bin/env bash
set -euo pipefail

echo "=========================================="
echo "📶 Pre-Save a New Wi-Fi Network on Pi"
echo "=========================================="
echo "(Does not disconnect your current Wi-Fi.)"
echo ""

read -r -p "New Wi-Fi SSID (exact name): " SSID
if [ -z "$SSID" ]; then
  echo "❌ SSID cannot be empty."
  exit 1
fi

read -r -s -p "Wi-Fi Password: " PASS
echo ""
if [ -z "$PASS" ]; then
  echo "❌ Password cannot be empty."
  exit 1
fi

if nmcli -t -f NAME con show | grep -Fxq "$SSID"; then
  echo "🔄 Updating existing profile '$SSID'..."
  sudo nmcli con modify "$SSID" \
    wifi-sec.key-mgmt wpa-psk \
    wifi-sec.psk "$PASS" \
    ipv4.may-fail no \
    802-11-wireless.powersave 2 \
    connection.autoconnect yes \
    connection.autoconnect-retries 0
else
  echo "💾 Saving new Wi-Fi profile '$SSID'..."
  sudo nmcli con add \
    type wifi \
    ifname wlan0 \
    con-name "$SSID" \
    ssid "$SSID" \
    wifi-sec.key-mgmt wpa-psk \
    wifi-sec.psk "$PASS" \
    ipv4.may-fail no \
    802-11-wireless.powersave 2 \
    connection.autoconnect yes \
    connection.autoconnect-retries 0
fi

echo ""
echo "✅ Saved '$SSID'! Your current Wi-Fi stays connected."
echo "   Saved Wi-Fi profiles on this Pi:"
nmcli -t -f NAME,TYPE,DEVICE con show | awk -F: '$2=="802-11-wireless" {print "   • " $1 ($3 ? " (active on " $3 ")" : " (saved)")}'
