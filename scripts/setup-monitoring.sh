#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_USER="${USER}"

echo "=========================================="
echo "🩺 Installing pi-plex Host Health Timers"
echo "=========================================="

chmod +x "$REPO_DIR/scripts/health-report.py"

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

sudo systemctl daemon-reload
sudo systemctl enable --now piplex-health-check.timer piplex-health-digest.timer

echo ""
echo "✅ Systemd timers installed and active:"
systemctl list-timers --all | grep piplex-health || true
echo ""
echo "💡 Next: configure SMTP / NTFY_URL / DISCORD_WEBHOOK_URL / HEALTHCHECKS_PING_URL in .env,"
echo "   then run 'make test-alerts' to verify delivery!"
