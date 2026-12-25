#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_USER="${USER}"

echo "=========================================="
echo "🩺 Installing pi-plex Host Health Timers"
echo "=========================================="

chmod +x "$REPO_DIR/scripts/health-report.py" "$REPO_DIR/scripts/wifi-watchdog.sh"

# 0. Enable bounded persistent journald logs (50 MB cap, 14-day retention) so `journalctl -b -1` survives reboots
echo "📝 Enabling bounded persistent journald logs (50 MB max)..."
sudo mkdir -p /etc/systemd/journald.conf.d /var/log/journal
sudo tee /etc/systemd/journald.conf.d/99-pi-plex-persistent.conf >/dev/null <<'EOF'
[Journal]
Storage=persistent
SystemMaxUse=50M
MaxRetentionSec=14day
EOF
sudo systemctl restart systemd-journald

# 1. 15-minute failure/recovery watchdog service & timer
sudo tee /etc/systemd/system/piplex-health-check.service >/dev/null <<EOF
[Unit]
Description=pi-plex Host Health Watchdog (Failure & Recovery Alerts)
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=oneshot
User=${RUN_USER}
WorkingDirectory=${REPO_DIR}
ExecStart=/usr/bin/python3 ${REPO_DIR}/scripts/health-report.py --mode check --env-file ${REPO_DIR}/.env
EOF

sudo tee /etc/systemd/system/piplex-health-check.timer >/dev/null <<'EOF'
[Unit]
Description=Run pi-plex Health Watchdog every 15 minutes

[Timer]
OnBootSec=3min
OnUnitActiveSec=15min
Persistent=true

[Install]
WantedBy=timers.target
EOF

# 2. Daily 8:00 AM digest report service & timer
sudo tee /etc/systemd/system/piplex-health-digest.service >/dev/null <<EOF
[Unit]
Description=pi-plex Daily Health Digest Email Report
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=oneshot
User=${RUN_USER}
WorkingDirectory=${REPO_DIR}
ExecStart=/usr/bin/python3 ${REPO_DIR}/scripts/health-report.py --mode digest --env-file ${REPO_DIR}/.env
EOF

sudo tee /etc/systemd/system/piplex-health-digest.timer >/dev/null <<'EOF'
[Unit]
Description=Send pi-plex Daily Health Digest at 08:00 local time

[Timer]
OnCalendar=*-*-* 08:00:00
RandomizedDelaySec=60
Persistent=true

[Install]
WantedBy=timers.target
EOF

# 3. 5-minute self-healing Wi-Fi watchdog (soft nmcli reset -> rate-limited graceful reboot)
sudo tee /etc/systemd/system/piplex-wifi-watchdog.service >/dev/null <<EOF
[Unit]
Description=pi-plex Self-Healing Wi-Fi Watchdog
After=network.target NetworkManager.service

[Service]
Type=oneshot
ExecStart=${REPO_DIR}/scripts/wifi-watchdog.sh
EOF

sudo tee /etc/systemd/system/piplex-wifi-watchdog.timer >/dev/null <<'EOF'
[Unit]
Description=Run pi-plex Wi-Fi Watchdog every 5 minutes

[Timer]
OnBootSec=5min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now \
  piplex-health-check.timer \
  piplex-health-digest.timer \
  piplex-wifi-watchdog.timer

echo ""
echo "✅ Systemd timers installed and active:"
systemctl list-timers --all | grep piplex- || true
echo ""
echo "💡 Next: configure SMTP / NTFY_URL / DISCORD_WEBHOOK_URL / HEALTHCHECKS_PING_URL in .env,"
echo "   then run 'make test-alerts' to verify delivery!"
