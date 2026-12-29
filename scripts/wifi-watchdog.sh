#!/usr/bin/env bash
set -euo pipefail

# Self-healing Raspberry Pi 4 Wi-Fi watchdog.
# Runs every 5 minutes via piplex-wifi-watchdog.timer:
#   - Failures 1-2: soft Wi-Fi radio reset via NetworkManager (no reboot)
#   - Failure >= 3 (15+ min offline): graceful reboot, rate-limited to at most once/hour

STATE_DIR="/var/lib/piplex-wifi-watchdog"
FAIL_FILE="${STATE_DIR}/failures"
LAST_REBOOT_FILE="${STATE_DIR}/last-reboot"
REBOOT_COUNT_FILE="${STATE_DIR}/consecutive-reboots"
MAX_FAILS_BEFORE_REBOOT=3
MAX_CONSECUTIVE_REBOOTS=5
REBOOT_COOLDOWN_SECONDS=3600
MIN_UPTIME_SECONDS=900

mkdir -p "$STATE_DIR"

log() {
  logger -t piplex-wifi-watchdog "$*"
  echo "[piplex-wifi-watchdog] $*"
}

is_online() {
  local gw
  gw="$(ip -4 route show default 2>/dev/null | awk '{print $3; exit}')"
  if [ -n "$gw" ] && ping -4 -c 2 -W 3 "$gw" >/dev/null 2>&1; then
    return 0
  fi
  if ping -4 -c 2 -W 3 1.1.1.1 >/dev/null 2>&1; then
    return 0
  fi
  if ping -4 -c 2 -W 3 8.8.8.8 >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

# If connected via Ethernet with IPv4, don't interfere with Wi-Fi
if ip -4 -o addr show eth0 2>/dev/null | grep -q "inet " && is_online; then
  echo 0 > "$FAIL_FILE"
  echo 0 > "$REBOOT_COUNT_FILE"
  exit 0
fi

# Happy path: wlan0 has IPv4 and network is reachable
if ip -4 -o addr show wlan0 2>/dev/null | grep -q "inet " && is_online; then
  prev_fails="$(cat "$FAIL_FILE" 2>/dev/null || echo 0)"
  prev_reboots="$(cat "$REBOOT_COUNT_FILE" 2>/dev/null || echo 0)"
  if [ "${prev_fails:-0}" -gt 0 ] || [ "${prev_reboots:-0}" -gt 0 ]; then
    log "Connectivity healthy again (cleared ${prev_fails} failures, ${prev_reboots} consecutive reboots)."
  fi
  echo 0 > "$FAIL_FILE"
  echo 0 > "$REBOOT_COUNT_FILE"
  exit 0
fi

fails="$(cat "$FAIL_FILE" 2>/dev/null || echo 0)"
fails=$((fails + 1))
echo "$fails" > "$FAIL_FILE"
log "Wi-Fi connectivity check failed (attempt ${fails}/${MAX_FAILS_BEFORE_REBOOT}). Attempting soft radio reset..."

# Find saved Wi-Fi connection name (prefer active/configured autoconnect Wi-Fi profile)
WIFI_CON="$(nmcli -t -f NAME,TYPE con show | awk -F: '$2=="802-11-wireless" {print $1; exit}')"

nmcli radio wifi off || true
sleep 3
nmcli radio wifi on || true
sleep 6

if [ -n "$WIFI_CON" ]; then
  nmcli con up "$WIFI_CON" >/dev/null 2>&1 || true
  sleep 4
fi

if ip -4 -o addr show wlan0 2>/dev/null | grep -q "inet " && is_online; then
  log "Recovered Wi-Fi via soft NetworkManager reset!"
  echo 0 > "$FAIL_FILE"
  echo 0 > "$REBOOT_COUNT_FILE"
  exit 0
fi

log "Soft Wi-Fi reset did not restore connectivity (failure ${fails}/${MAX_FAILS_BEFORE_REBOOT})."

if [ "$fails" -lt "$MAX_FAILS_BEFORE_REBOOT" ]; then
  exit 0
fi

# Guardrail 1: ensure minimum uptime so we never reboot-loop right after boot
uptime_secs="$(awk '{print int($1)}' /proc/uptime)"
if [ "$uptime_secs" -lt "$MIN_UPTIME_SECONDS" ]; then
  log "Skipping auto-reboot (uptime ${uptime_secs}s < ${MIN_UPTIME_SECONDS}s)."
  exit 0
fi

# Guardrail 2: enforce 1-hour cooldown between automatic reboots
now_epoch="$(date +%s)"
last_reboot="$(cat "$LAST_REBOOT_FILE" 2>/dev/null || echo 0)"
elapsed=$((now_epoch - last_reboot))
if [ "$elapsed" -lt "$REBOOT_COOLDOWN_SECONDS" ]; then
  log "Skipping auto-reboot (last auto-reboot was ${elapsed}s ago; cooldown is ${REBOOT_COOLDOWN_SECONDS}s)."
  exit 0
fi

# Guardrail 3: cap total consecutive offline auto-reboots (resets once back online)
reboots="$(cat "$REBOOT_COUNT_FILE" 2>/dev/null || echo 0)"
if [ "$reboots" -ge "$MAX_CONSECUTIVE_REBOOTS" ]; then
  log "Skipping auto-reboot (reached cap of ${MAX_CONSECUTIVE_REBOOTS} consecutive offline reboots; continuing soft resets only)."
  exit 0
fi

reboots=$((reboots + 1))
log "Wi-Fi offline for ${fails} consecutive checks — triggering graceful reboot (${reboots}/${MAX_CONSECUTIVE_REBOOTS}) to reset Broadcom Wi-Fi driver."
echo "$reboots" > "$REBOOT_COUNT_FILE"
echo "$now_epoch" > "$LAST_REBOOT_FILE"
echo 0 > "$FAIL_FILE"
sync
systemctl reboot
