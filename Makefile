PI_HOST ?= raspberrypi.local
PI_USER ?= nikhil
REMOTE_DIR ?= /home/$(PI_USER)/pi-plex

.PHONY: help dev test build typecheck ssh sync bootstrap setup-drive deploy configure status report test-alerts setup-monitoring logs restart down shutdown fix-wifi add-wifi

help:
	@echo "🎬 pi-plex — Raspberry Pi 4 Plex Server & Media Manager"
	@echo "-------------------------------------------------------"
	@echo "Local Development:"
	@echo "  make dev          - Start web UI + API locally in MOCK_MODE (http://localhost:5173)"
	@echo "  make test         - Run backend and frontend automated test suites"
	@echo "  make typecheck    - Run TypeScript type checking across all workspaces"
	@echo "  make build        - Build production bundles for shared, server, and web"
	@echo ""
	@echo "Raspberry Pi 4 Deployment ($(PI_USER)@$(PI_HOST)):"
	@echo "  make ssh          - Open SSH shell on the Pi"
	@echo "  make sync         - Sync repository to $(REMOTE_DIR) via rsync"
	@echo "  make bootstrap    - Verify Docker, sysctl tunings, config dirs & optional Tailscale"
	@echo "  make setup-drive  - Interactively mount external USB drive at /mnt/media"
	@echo "  make deploy       - Build & start all Docker containers on the Pi"
	@echo "  make configure    - Auto-extract *arr API keys into .env and register root folders"
	@echo "  make status       - Show Pi thermals, drive usage, throttling & container health"
	@echo "  make report       - Run full host-level health report (dry-run) on the Pi"
	@echo "  make test-alerts  - Send a test health alert to configured Email / ntfy / Discord"
	@echo "  make setup-monitoring - Install 15-min watchdog & daily 8 AM digest systemd timers"
	@echo "  make logs         - Stream live container logs from the Pi"
	@echo "  make restart      - Restart all pi-plex containers on the Pi"
	@echo "  make down         - Stop pi-plex containers (keeps config & media intact)"
	@echo "  make shutdown     - Safely power off the Pi before unplugging power/drive"
	@echo "  make fix-wifi     - Disable Pi Wi-Fi power-save and renew IPv4 DHCP lease"
	@echo "  make add-wifi     - Pre-save a new Wi-Fi network without disconnecting current Wi-Fi"

dev:
	cd app && MOCK_MODE=true npm run dev

test:
	cd app && npm test

typecheck:
	cd app && npm run typecheck

build:
	cd app && npm run build

ssh:
	ssh $(PI_USER)@$(PI_HOST)

sync:
	@echo "🔄 Syncing pi-plex to $(PI_USER)@$(PI_HOST):$(REMOTE_DIR)..."
	rsync -avz \
		--exclude '.git' \
		--exclude 'node_modules' \
		--exclude '__pycache__' \
		--exclude 'dist' \
		--exclude 'config' \
		--exclude '.env' \
		./ $(PI_USER)@$(PI_HOST):$(REMOTE_DIR)/

bootstrap: sync
	@echo "🚀 Bootstrapping Raspberry Pi 4..."
	ssh -t $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && chmod +x scripts/*.sh && ./scripts/bootstrap.sh"

setup-drive: sync
	@echo "💾 Starting interactive external drive setup on $(PI_HOST)..."
	ssh -t $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && chmod +x scripts/*.sh && ./scripts/setup-drive.sh"

deploy: sync
	@echo "🐳 Deploying pi-plex stack on $(PI_HOST)..."
	ssh -t $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && chmod +x scripts/*.sh && ./scripts/deploy.sh"

configure: sync
	@echo "🔧 Wiring *arr API keys and root folders on $(PI_HOST)..."
	ssh -t $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && chmod +x scripts/*.sh && ./scripts/configure-arr.sh"

status:
	@ssh $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && ./scripts/healthcheck.sh"

report: sync
	@ssh $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && python3 ./scripts/health-report.py --mode dry-run"

test-alerts: sync
	@ssh $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && python3 ./scripts/health-report.py --test-notify"

setup-monitoring: sync
	@echo "🩺 Installing host-level health monitoring timers on $(PI_HOST)..."
	ssh -t $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && chmod +x scripts/*.sh scripts/*.py && ./scripts/setup-monitoring.sh"

logs:
	@ssh $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && docker compose logs -f --tail=100"

restart:
	@ssh $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && docker compose restart"

down:
	@ssh $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && docker compose down"

shutdown:
	@echo "⏻ Safely shutting down $(PI_HOST)..."
	@echo "   Wait ~15 seconds until the green LED stops blinking before unplugging power."
	ssh -t $(PI_USER)@$(PI_HOST) "sudo shutdown -h now"

fix-wifi: sync
	@echo "📶 Hardening Wi-Fi & renewing IPv4 lease on $(PI_HOST)..."
	ssh -t $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && chmod +x scripts/fix-wifi.sh && ./scripts/fix-wifi.sh"

add-wifi: sync
	@echo "📶 Pre-saving a new Wi-Fi profile on $(PI_HOST)..."
	ssh -t $(PI_USER)@$(PI_HOST) "cd $(REMOTE_DIR) && chmod +x scripts/add-wifi.sh && ./scripts/add-wifi.sh"
