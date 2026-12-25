# 🎬 pi-plex — Raspberry Pi 4 Jellyfin Media Server & Manager

A standalone Raspberry Pi 4 media server stack pairing **Jellyfin** (100% free, zero Remote Watch Pass paywalls) with a custom, YouTube-Premium-simple web interface (`pi-plex-web`) for 1-click downloading, storage monitoring, and 1-click content removal on an attached 1–2 TB external USB drive.

Designed to coexist cleanly with [`pi-homelab`](../pi-homelab) (zero port collisions, separate Docker network, and matching `Makefile` + `rsync` workflow).

---

## ✨ Features

- **Dead-Simple Web Interface (`:4000`)**: Search movies & TV shows (plus Trending shelves with a free TMDB key) and tap **Download to Pi**—with selective season picking for TV shows so you never accidentally pull 10 seasons at once.
- **Always-Visible External Drive Meter**: Live free/used space gauge in the header with Movies vs. TV breakdown and a **Free Up Space** shortcut.
- **1-Click & Bulk Content Removal**: Delete individual movies, full TV shows, **specific TV seasons**, or multi-select titles sorted by *Largest First*—deletes files from disk, unmonitors removed TV seasons, triggers Jellyfin library refresh, and updates the storage bar immediately.
- **Deduplicated Download Queue**: Multi-episode TV season packs collapse into a single clean progress card (`23 episodes`) with live `%` and ETA.
- **Watch & Manage from Anywhere (100% Free)**: Stream full-quality Direct Play via **Jellyfin (`:8096`)** and manage downloads via **`pi-plex-web` (`:4000`)** over **Tailscale**—works even behind apartment/landlord Double-NAT Wi-Fi with zero router port forwarding.
- **Atomic Hardlinks / Instant Moves**: Single `/mnt/media:/data` mount layout ensures zero slow USB copies when importing completed downloads.
- **Pi 4 Wi-Fi & Endurance Hardening**: Disables Pi Wi-Fi power-saving sleep, enforces IPv4 DHCP renewal (`make fix-wifi`), bounds Docker log rotation, and puts transcoding temp files on the external drive instead of the microSD card.

---

## 🔌 Port Map (Coexists with `pi-homelab`)

| Service | Port | Purpose |
| :--- | :--- | :--- |
| **`pi-plex-web`** | `4000` | Custom simple web UI & API |
| **Jellyfin Media Server** | `8096` | Video streaming (100% free on LAN & Tailscale) |
| **Radarr** | `7878` | Movies automation backend |
| **Sonarr** | `8989` | TV shows automation backend |
| **Prowlarr** | `9696` | Unified indexer manager |
| **qBittorrent** *(profile: `torrent` / `vpn`)* | `8085` | Download client (avoids `pi-homelab` Dozzle on `:8080`) |
| **SABnzbd** *(profile: `usenet`)* | `8086` | Optional Usenet download client |

---

## 💻 Local Preview on Your Mac (No Pi Required)

Try the full web interface locally with simulated movies, TV shows, downloads, and a 2 TB drive:

```bash
cd app && npm install
cd .. && make dev
```

Open **http://localhost:5173**.

---

## 🍓 Replicating This Setup on a Raspberry Pi 4

### 1. Hardware Checklist
- Raspberry Pi 4 (4 GB or 8 GB RAM) running 64-bit Raspberry Pi OS (`aarch64`).
- 1–2 TB external USB 3.0 drive plugged into a **blue USB 3.0 port** (5 Gbps).
  - **Power tip**: Use a proper 5V/3A Pi power supply (and a USB SSD, wall-powered drive, or powered USB 3.0 hub if your drive causes undervoltage). `make status` reports `vcgencmd get_throttled` to confirm healthy power (`0x0`).

### 2. Bootstrap, Harden Wi-Fi & Mount External Drive
```bash
# 1. Verify Docker, apply kernel + Wi-Fi tunings, and optionally install Tailscale
make bootstrap

# 2. If running on Wi-Fi, disable Wi-Fi power-save & require IPv4 DHCP renewal
make fix-wifi

# 3. Plug in your external USB drive and mount it persistently (ext4) at /mnt/media
make setup-drive
```

### 3. Deploy & Auto-Wire `*arr` API Keys
*(Optional)* Before deploying, edit `~/pi-plex/.env` on the Pi if you want to set:
- `TMDB_API_KEY=` — free TMDB key for **Trending Movies & TV** shelves on Discover
- `APP_PASSCODE=` — optional PIN gate for `pi-plex-web`
- `COMPOSE_PROFILES=` — `torrent` (default), `vpn`, or `usenet`

Then deploy and auto-wire Radarr/Sonarr/Prowlarr API keys & root folders:
```bash
make deploy
# Wait ~20 seconds for first-run DB initialization, then:
make configure
```

### 4. One-Time First-Run Configuration
1. **Jellyfin (`http://raspberrypi.local:8096`)**:
   - Create a local username & password (no cloud account needed).
   - Add two libraries: **Movies** → `/media/movies` and **Shows** → `/media/tv` (enable *Real time monitoring* on both).
   - *(Optional)* Create an API key under **Dashboard → API Keys**, add it to `JELLYFIN_API_KEY=` in `~/pi-plex/.env`, and run `make restart` so deletions refresh Jellyfin instantaneously.
2. **qBittorrent (`http://raspberrypi.local:8085`)**:
   - Grab the temporary first-run password: `ssh nikhil@raspberrypi.local "docker logs piplex_qbittorrent 2>&1 | grep -i password"`.
   - Set a permanent password under **Settings → Web UI → Authentication**.
   - Under **Settings → Downloads**, set Default Save Path to `/data/downloads/complete` and incomplete path to `/data/downloads/incomplete`.
   - *(Pi 4 tuning)* Cap global connections (`150–200`), max active downloads (`2–3`), and seeding limits (e.g., ratio `1.0`, max time `2880` min → Pause).
3. **Radarr (`:7878`) & Sonarr (`:8989`)**:
   - Root folders (`/data/library/movies` and `/data/library/tv`) are already registered by `make configure`.
   - Add qBittorrent under **Settings → Download Clients → `+` → qBittorrent** (`Host: qbittorrent`, `Port: 8085`, Category: `movies` / `tv`).
   - Under **Settings → Media Management**, enable **Rename Movies/Episodes**, **Use Hardlinks instead of Copy**, and **Delete Empty Folders**.
4. **Prowlarr (`:9696`)**:
   - Under **Settings → Apps**, add Radarr (`http://radarr:7878`) and Sonarr (`http://sonarr:8989`) using their API keys, then add your indexers/sources under **Indexers**.

### 5. Watch & Manage From Anywhere
- **Tailscale:** Run `ssh -t nikhil@raspberrypi.local "sudo tailscale up"` on the Pi and install Tailscale on your iPhone/iPad/Mac/Apple TV.
  - Manage downloads anywhere: **`http://raspberrypi:4000`**
  - Stream anywhere (100% free): **Swiftfin** or **Jellyfin Mobile** pointed at **`http://<pi-tailscale-ip>:8096`**
- **Roku TV (at home):** Install the free **Jellyfin** Roku channel and connect to **`http://<pi-lan-ip>:8096`**. (Away from home, AirPlay from Swiftfin/Jellyfin on iPhone to Roku.)

---

## 🛠️ Management Commands

```bash
make status           # Check Pi CPU temp, power throttling, /mnt/media space, Tailscale & containers
make report           # Run the full host-level health & diagnostics report (dry-run) on the Pi
make setup-monitoring # Install daily 8 AM email digest + 15-min failure/recovery watchdog timers
make test-alerts      # Send a test report to all configured channels (Email, ntfy.sh, Discord, Healthchecks)
make logs             # Stream live container logs
make restart          # Restart all containers
make down             # Stop stack (preserves config & external drive data)
make fix-wifi         # Disable Wi-Fi power-save and renew IPv4 DHCP lease
make shutdown         # Safely power off the Pi before unplugging power & external drive
make test             # Run backend + frontend automated test suites locally
```

### Automated Health Reporting & Self-Healing (Outside Docker)
`make setup-monitoring` installs three lightweight `systemd` timers (~0 MB idle RAM) plus bounded 50 MB persistent `journald` logs (`journalctl -b -1` survives reboots):
- **Health Watchdog (`every 15 min`):** Checks Pi thermals/RAM/power throttling, Wi-Fi IPv4 + DNS, Tailscale, `/mnt/media` mount & space, all Docker containers & restart loops, Jellyfin + `pi-plex-web` + TMDB trending, and Radarr/Sonarr/Prowlarr `/health` warnings + stalled downloads + unmonitored tracked series. Sends deduplicated failure/recovery alerts and pings Healthchecks.io.
- **Daily Digest (`8:00 AM`):** Sends a full daily health summary to Discord (`DISCORD_DIGEST_WEBHOOK_URL`) and/or SMTP email.
- **Self-Healing Wi-Fi Watchdog (`every 5 min`):** Detects wedged Pi 4 Wi-Fi (`brcmfmac`), attempts a soft NetworkManager radio reset first, and triggers a rate-limited graceful reboot (max once/hour) if offline for 15+ minutes.
- **Setup:** Fill in your notification variables in `~/pi-plex/.env` (`DISCORD_WEBHOOK_URL`, `DISCORD_DIGEST_WEBHOOK_URL`, `HEALTHCHECKS_PING_URL`, or `SMTP_*`/`NTFY_URL`), then run `make setup-monitoring` and `make test-alerts`.

*(Note: After safely shutting down with `make shutdown`, plug the external drive into the Pi first, then power—`/mnt/media`, Tailscale, and all containers auto-start on boot with zero manual steps.)*

---

## 🔗 Optional: Linking in `pi-homelab`

To add cards in your existing `pi-homelab` Homepage dashboard (`services/homepage/config/services.yaml`):
```yaml
- Media:
    - pi-plex:
        href: http://raspberrypi.local:4000
        description: Download & manage media
    - Jellyfin:
        href: http://raspberrypi.local:8096
        description: Watch movies & TV shows
```
