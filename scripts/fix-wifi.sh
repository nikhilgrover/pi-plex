#!/usr/bin/env bash
set -euo pipefail

CON_NAME="${1:-}"
if [ -z "$CON_NAME" ]; then
  CON_NAME="$(nmcli -t -f NAME,TYPE,DEVICE con show --active | awk -F: '$2=="802-11-wireless" && $3=="wlan0" {print $1; exit}')"
fi

if [ -z "$CON_NAME" ]; then
  echo "❌ No active Wi-Fi connection found on wlan0."
  nmcli con show
  exit 1
fi

echo "📶 Disabling Pi Wi-Fi power saving globally..."
sudo tee /etc/NetworkManager/conf.d/99-wifi-powersave-off.conf >/dev/null <<'EOF'
[connection]
wifi.powersave = 2
EOF

echo "📶 Hardening Wi-Fi profile '$CON_NAME' (require IPv4 + unlimited retries)..."
sudo nmcli con modify "$CON_NAME" \
  ipv4.may-fail no \
  802-11-wireless.powersave 2 \
  connection.autoconnect-retries 0

echo "🔄 Reconnecting '$CON_NAME' to renew IPv4 DHCP lease..."
sudo nmcli con up "$CON_NAME"

sleep 2
echo ""
echo "✅ Wi-Fi status:"
ip -4 addr show wlan0 | grep inet || echo "⚠️  No IPv4 address yet"
if command -v tailscale >/dev/null 2>&1; then
  echo "🔐 Tailscale IP: $(tailscale ip -4 2>/dev/null | head -n1 || echo 'reconnecting...')"
fi
