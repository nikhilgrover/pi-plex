#!/usr/bin/env bash
set -euo pipefail

echo "=========================================="
echo "🔧 pi-plex *arr Auto-Configuration"
echo "=========================================="

if [ ! -f .env ]; then
  cp .env.example .env
fi

wait_for_config() {
  local service="$1"
  local file="config/${service}/config.xml"
  echo -n "⏳ Waiting for ${file}..."
  for _ in $(seq 1 30); do
    if [ -f "$file" ] && grep -q "<ApiKey>" "$file"; then
      echo " ready!"
      return 0
    fi
    sleep 2
    echo -n "."
  done
  echo " timed out (skipping ${service})."
  return 1
}

extract_api_key() {
  local file="$1"
  sed -n 's:.*<ApiKey>\(.*\)</ApiKey>.*:\1:p' "$file" | head -n1 | tr -d '[:space:]'
}

set_env_var() {
  local key="$1"
  local value="$2"
  if grep -q "^${key}=" .env; then
    sed -i "s|^${key}=.*|${key}=${value}|" .env
  else
    echo "${key}=${value}" >> .env
  fi
}

RADARR_KEY=""
SONARR_KEY=""
PROWLARR_KEY=""

if wait_for_config radarr; then
  RADARR_KEY="$(extract_api_key config/radarr/config.xml)"
  if [ -n "$RADARR_KEY" ]; then
    set_env_var RADARR_API_KEY "$RADARR_KEY"
    echo "🔑 Synced RADARR_API_KEY to .env"
  fi
fi

if wait_for_config sonarr; then
  SONARR_KEY="$(extract_api_key config/sonarr/config.xml)"
  if [ -n "$SONARR_KEY" ]; then
    set_env_var SONARR_API_KEY "$SONARR_KEY"
    echo "🔑 Synced SONARR_API_KEY to .env"
  fi
fi

if wait_for_config prowlarr; then
  PROWLARR_KEY="$(extract_api_key config/prowlarr/config.xml)"
  if [ -n "$PROWLARR_KEY" ]; then
    set_env_var PROWLARR_API_KEY "$PROWLARR_KEY"
    echo "🔑 Synced PROWLARR_API_KEY to .env"
  fi
fi

ensure_root_folder() {
  local name="$1"
  local url="$2"
  local api_key="$3"
  local folder_path="$4"

  if [ -z "$api_key" ]; then
    return 0
  fi

  local existing
  existing="$(curl -fsS -H "X-Api-Key: ${api_key}" "${url}/api/v3/rootfolder" 2>/dev/null || echo "[]")"
  if echo "$existing" | grep -q "\"${folder_path}\""; then
    echo "✅ ${name} root folder already configured: ${folder_path}"
  else
    echo "📁 Adding ${name} root folder: ${folder_path}"
    curl -fsS -X POST \
      -H "X-Api-Key: ${api_key}" \
      -H "Content-Type: application/json" \
      -d "{\"path\":\"${folder_path}\"}" \
      "${url}/api/v3/rootfolder" >/dev/null && echo "✅ Added ${folder_path} to ${name}" || echo "⚠️  Could not add root folder to ${name} yet (ensure /mnt/media is mounted)."
  fi
}

ensure_root_folder "Radarr" "http://127.0.0.1:7878" "$RADARR_KEY" "/data/library/movies"
ensure_root_folder "Sonarr" "http://127.0.0.1:8989" "$SONARR_KEY" "/data/library/tv"

echo "🔄 Recreating pi-plex-web with updated .env keys..."
docker compose up -d --force-recreate pi-plex-web

echo ""
echo "✅ Auto-configuration complete!"
echo "   Open pi-plex UI: http://$(hostname).local:4000"
echo "   Admin UIs (first-run indexers & download client):"
echo "     • Prowlarr:    http://$(hostname).local:9696"
echo "     • qBittorrent: http://$(hostname).local:8085"
echo "     • Radarr:      http://$(hostname).local:7878"
echo "     • Sonarr:      http://$(hostname).local:8989"
echo "     • Jellyfin:    http://$(hostname).local:8096"
