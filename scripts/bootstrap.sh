#!/usr/bin/env bash
set -euo pipefail

echo "=========================================="
echo "🍓 pi-plex Raspberry Pi 4 Bootstrap"
echo "=========================================="

# 1. Verify / install Docker Engine
if ! command -v docker >/dev/null 2>&1; then
  echo "🐳 Docker not found — installing Docker Engine..."
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker "$USER"
  echo "⚠️  Added $USER to the docker group. You may need to log out and back in."
else
  echo "✅ Docker is installed: $(docker --version)"
fi

if ! docker compose version >/dev/null 2>&1; then
  echo "📦 Installing docker-compose-plugin..."
  sudo apt-get update -qq
  sudo apt-get install -y docker-compose-plugin
else
  echo "✅ Docker Compose is installed: $(docker compose version)"
fi

# 2. Ensure helper utilities exist
for pkg in curl jq xmlstarlet; do
  if ! command -v "$pkg" >/dev/null 2>&1; then
    echo "📦 Installing $pkg..."
    sudo apt-get update -qq
    sudo apt-get install -y "$pkg"
  fi
done

# 3. Kernel & Wi-Fi tunings for Jellyfin, microSD endurance & reliable overnight Wi-Fi
echo "⚙️  Applying sysctl & Wi-Fi tunings (inotify watches, low swappiness, Wi-Fi powersave off)..."
SYSCTL_FILE="/etc/sysctl.d/99-pi-plex.conf"
sudo tee "$SYSCTL_FILE" >/dev/null <<'EOF'
# Allow Jellyfin & *arr services to watch large media libraries without hitting limits
fs.inotify.max_user_watches=524288
# Minimize microSD swap wear
vm.swappiness=10
EOF
sudo sysctl --system >/dev/null

if [ -d /etc/NetworkManager/conf.d ]; then
  sudo tee /etc/NetworkManager/conf.d/99-wifi-powersave-off.conf >/dev/null <<'EOF'
[connection]
wifi.powersave = 2
EOF
fi

# 4. Create persistent config directories
echo "📁 Creating persistent ./config directories..."
mkdir -p config/{jellyfin,radarr,sonarr,prowlarr,qbittorrent,sabnzbd,gluetun}

# 5. Seed .env if missing
if [ ! -f .env ]; then
  cp .env.example .env
  echo "📝 Created .env from .env.example."
else
  echo "✅ Existing .env preserved."
fi

# 6. Optional Tailscale setup for secure remote access to pi-plex-web
if command -v tailscale >/dev/null 2>&1; then
  echo "✅ Tailscale is already installed."
  tailscale status >/dev/null 2>&1 && echo "   Tailscale is connected." || echo "   Run 'sudo tailscale up' to connect this Pi to your tailnet."
else
  echo ""
  read -r -p "🔐 Install Tailscale now for secure remote access to pi-plex-web? [y/N] " install_ts
  if [[ "${install_ts:-N}" =~ ^[Yy]$ ]]; then
    curl -fsSL https://tailscale.com/install.sh | sh
    echo "🚀 Run 'sudo tailscale up' to authenticate this Pi with your Tailscale account."
    echo "   After connecting, access pi-plex from anywhere at: http://$(hostname):4000"
  else
    echo "⏭️  Skipping Tailscale installation. You can install it anytime via https://tailscale.com/download/linux"
  fi
fi

echo ""
echo "✅ Bootstrap complete! Next step: plug in your external drive and run 'make setup-drive'."
