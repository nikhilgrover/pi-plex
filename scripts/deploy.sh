#!/usr/bin/env bash
set -euo pipefail

echo "=========================================="
echo "🐳 Deploying pi-plex Stack"
echo "=========================================="

if [ ! -f .env ]; then
  echo "⚠️  .env not found — copying from .env.example."
  cp .env.example .env
fi

# Load MEDIA_ROOT from .env if set
MEDIA_ROOT="$(grep -E '^MEDIA_ROOT=' .env | cut -d'=' -f2- || echo '/mnt/media')"
MEDIA_ROOT="${MEDIA_ROOT:-/mnt/media}"

if ! mountpoint -q "$MEDIA_ROOT"; then
  echo "⚠️  Warning: $MEDIA_ROOT does not appear to be an external mount point!"
  echo "   Run 'make setup-drive' first so media doesn't fill your microSD card."
  read -r -p "Continue anyway? [y/N] " proceed
  if [[ ! "${proceed:-N}" =~ ^[Yy]$ ]]; then
    exit 1
  fi
fi

mkdir -p config/{jellyfin,radarr,sonarr,prowlarr,qbittorrent,sabnzbd,gluetun}

echo "📥 Pulling latest ARM64 service images..."
docker compose pull --ignore-buildable

echo "🔨 Building pi-plex-web container..."
docker compose build pi-plex-web

echo "🚀 Starting all services..."
docker compose up -d --remove-orphans

echo ""
echo "✅ Stack deployed! Container status:"
docker compose ps
echo ""
echo "💡 First deploy? Wait ~20 seconds, then run 'make configure' to wire *arr API keys automatically."
