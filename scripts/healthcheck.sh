#!/usr/bin/env bash
set -euo pipefail

MEDIA_ROOT="${MEDIA_ROOT:-/mnt/media}"
if [ -f .env ]; then
  ENV_MEDIA_ROOT="$(grep -E '^MEDIA_ROOT=' .env | cut -d'=' -f2- || true)"
  if [ -n "$ENV_MEDIA_ROOT" ]; then
    MEDIA_ROOT="$ENV_MEDIA_ROOT"
  fi
fi

echo "=========================================="
echo "🩺 pi-plex Raspberry Pi 4 Health Check"
echo "=========================================="

# CPU Temp & Throttling (Pi-specific)
if command -v vcgencmd >/dev/null 2>&1; then
  TEMP="$(vcgencmd measure_temp | cut -d'=' -f2)"
  THROTTLED="$(vcgencmd get_throttled | cut -d'=' -f2)"
  echo "🌡️  CPU Temp:   $TEMP"
  if [ "$THROTTLED" = "0x0" ]; then
    echo "⚡ Power:      Healthy (no undervoltage/throttling)"
  else
    echo "⚠️  Power:      Throttled flags=$THROTTLED (check USB drive power / Pi PSU!)"
  fi
fi

# Memory
echo "🧠 Memory:"
free -h | awk 'NR==1 || NR==2 {print "   " $0}'

# Storage
echo "💾 External Storage ($MEDIA_ROOT):"
if mountpoint -q "$MEDIA_ROOT"; then
  df -h "$MEDIA_ROOT" | awk 'NR==1 || NR==2 {print "   " $0}'
else
  echo "   ❌ NOT MOUNTED! Run 'make setup-drive'."
fi

# Tailscale
if command -v tailscale >/dev/null 2>&1; then
  TS_IP="$(tailscale ip -4 2>/dev/null | head -n1 || true)"
  if [ -n "$TS_IP" ]; then
    echo "🔐 Tailscale:  Connected ($TS_IP)"
  else
    echo "🔐 Tailscale:  Installed, not connected"
  fi
fi

# Docker Containers
echo ""
echo "🐳 Containers:"
docker compose ps

# Web API Check
echo ""
echo -n "🌐 pi-plex-web (:4000): "
if curl -fsS http://127.0.0.1:4000/api/health >/dev/null 2>&1; then
  echo "✅ Responding"
else
  echo "❌ Not responding"
fi
