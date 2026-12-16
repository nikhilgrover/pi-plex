#!/usr/bin/env python3
"""
pi-plex Host-Level Health Monitor & Reporter (stdlib-only Python 3).

Runs outside Docker via systemd timers so alerts still fire even if Docker or
pi-plex-web crashes. Supports:
  - Daily HTML + plain-text email digest via SMTP (e.g., Gmail App Password)
  - Instant failure & recovery push alerts via ntfy.sh and/or Discord webhook
  - Optional Healthchecks.io dead-man's switch heartbeat (alerts if Pi goes totally offline)

Usage:
  ./scripts/health-report.py --mode dry-run
  ./scripts/health-report.py --mode check
  ./scripts/health-report.py --mode digest
  ./scripts/health-report.py --test-notify
"""

from __future__ import annotations

import argparse
from dataclasses import dataclass, asdict
from datetime import datetime, timezone
from email.message import EmailMessage
import html
import json
import os
from pathlib import Path
import re
import shutil
import smtplib
import socket
import subprocess
import sys
import urllib.error
import urllib.request
from typing import Any


@dataclass
class CheckResult:
    id: str
    name: str
    status: str  # "ok" | "warn" | "fail"
    summary: str
    details: list[str]


def load_env_file(env_path: Path) -> dict[str, str]:
    env: dict[str, str] = {}
    if not env_path.exists():
        return env
    for raw in env_path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        env[k] = v
    return env


def run_cmd(cmd: list[str], timeout: int = 8) -> tuple[int, str, str]:
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        return proc.returncode, proc.stdout.strip(), proc.stderr.strip()
    except FileNotFoundError:
        return 127, "", f"command not found: {cmd[0]}"
    except subprocess.TimeoutExpired:
        return 124, "", f"timed out after {timeout}s"


def http_json(
    url: str,
    headers: dict[str, str] | None = None,
    timeout: int = 8,
) -> tuple[bool, Any, str | None]:
    req = urllib.request.Request(url, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8", errors="replace")
            return True, json.loads(body) if body else None, None
    except urllib.error.HTTPError as e:
        return False, None, f"HTTP {e.code}"
    except Exception as e:
        return False, None, str(e)


def format_bytes(num_bytes: float) -> str:
    if num_bytes <= 0:
        return "0 B"
    units = ["B", "KB", "MB", "GB", "TB"]
    idx = 0
    val = float(num_bytes)
    while val >= 1024.0 and idx < len(units) - 1:
        val /= 1024.0
        idx += 1
    return f"{val:.1f} {units[idx]}" if idx >= 2 else f"{val:.0f} {units[idx]}"


# ---------------------------------------------------------------------------
# Individual Health Checks (mapped to real Pi 4 issues we encountered)
# ---------------------------------------------------------------------------


def check_pi_vitals() -> CheckResult:
    details: list[str] = []
    status = "ok"
    parts: list[str] = []

    # CPU Temperature
    rc, out, _ = run_cmd(["vcgencmd", "measure_temp"])
    if rc == 0 and "=" in out:
        m = re.search(r"([0-9.]+)", out)
        if m:
            temp = float(m.group(1))
            parts.append(f"{temp:.1f}°C")
            if temp >= 82.0:
                status = "fail"
                details.append(f"CPU temperature critical: {temp:.1f}°C")
            elif temp >= 75.0:
                status = max_status(status, "warn")
                details.append(f"CPU temperature elevated: {temp:.1f}°C")

    # Power Undervoltage / Throttling (catches USB HDD brownouts)
    rc, out, _ = run_cmd(["vcgencmd", "get_throttled"])
    if rc == 0 and "=" in out:
        flags = out.split("=", 1)[1].strip()
        if flags != "0x0":
            status = "fail"
            details.append(
                f"Power throttling/undervoltage detected (flags={flags}) — check Pi PSU & USB drive power"
            )
        else:
            parts.append("Power OK")

    # Memory (/proc/meminfo)
    meminfo = Path("/proc/meminfo")
    if meminfo.exists():
        data: dict[str, int] = {}
        for line in meminfo.read_text().splitlines():
            m = re.match(r"^(\w+):\s+(\d+)\s+kB", line)
            if m:
                data[m.group(1)] = int(m.group(2)) * 1024
        total = data.get("MemTotal", 0)
        avail = data.get("MemAvailable", 0)
        if total > 0:
            parts.append(f"{format_bytes(avail)} / {format_bytes(total)} RAM free")
            if avail < 200 * 1024 * 1024:
                status = "fail"
                details.append(f"Critically low memory: only {format_bytes(avail)} available")
            elif avail < 400 * 1024 * 1024:
                status = max_status(status, "warn")
                details.append(f"Low memory: {format_bytes(avail)} available")

    # Load & uptime
    try:
        l1, l5, l15 = os.getloadavg()
        parts.append(f"Load {l1:.2f}/{l5:.2f}/{l15:.2f}")
        if l15 >= 4.0:
            status = max_status(status, "warn")
            details.append(f"Sustained high CPU load (15m avg {l15:.2f} on 4 cores)")
    except OSError:
        pass

    rc, up_out, _ = run_cmd(["uptime", "-p"])
    if rc == 0 and up_out:
        parts.append(up_out)

    summary = " · ".join(parts) if parts else "System vitals collected"
    return CheckResult("pi_vitals", "Pi 4 Hardware & Power", status, summary, details)


def check_network_wifi() -> CheckResult:
    details: list[str] = []
    status = "ok"
    parts: list[str] = []

    # Check IPv4 on wlan0 or eth0 (catches the 5:55 AM IPv4 DHCP drop!)
    ipv4_found: list[str] = []
    for iface in ("wlan0", "eth0"):
        rc, out, _ = run_cmd(["ip", "-4", "-o", "addr", "show", iface])
        if rc == 0 and out:
            for m in re.finditer(r"inet\s+([0-9.]+/\d+)", out):
                ipv4_found.append(f"{iface}={m.group(1)}")

    if not ipv4_found:
        status = "fail"
        details.append(
            "No IPv4 address on wlan0/eth0! Run `make fix-wifi` (DHCPv4 lease likely dropped)."
        )
        parts.append("NO IPv4")
    else:
        parts.append(", ".join(ipv4_found))

    # Verify Wi-Fi hardening settings on active wlan0 profile
    rc, active, _ = run_cmd(["nmcli", "-t", "-f", "NAME,TYPE,DEVICE", "con", "show", "--active"])
    if rc == 0 and active:
        wifi_con = None
        for line in active.splitlines():
            cols = line.split(":")
            if len(cols) >= 3 and cols[1] == "802-11-wireless" and cols[2] == "wlan0":
                wifi_con = cols[0]
                break
        if wifi_con:
            rc2, props, _ = run_cmd(
                [
                    "nmcli",
                    "-g",
                    "ipv4.may-fail,802-11-wireless.powersave",
                    "con",
                    "show",
                    wifi_con,
                ]
            )
            if rc2 == 0 and props:
                vals = [v.strip() for v in props.splitlines()]
                if len(vals) >= 2:
                    may_fail, powersave = vals[0], vals[1]
                    if may_fail != "no" or powersave not in ("2", "disable"):
                        status = max_status(status, "warn")
                        details.append(
                            f"Wi-Fi profile '{wifi_con}' not hardened (ipv4.may-fail={may_fail}, powersave={powersave}); run `make fix-wifi`"
                        )

    # DNS check
    try:
        socket.getaddrinfo("api.themoviedb.org", 443)
        parts.append("DNS OK")
    except OSError as e:
        status = "fail"
        details.append(f"Outbound DNS resolution failed: {e}")
        parts.append("DNS FAIL")

    return CheckResult("network_wifi", "Wi-Fi IPv4 & DNS", status, " · ".join(parts), details)


def check_tailscale() -> CheckResult:
    rc, out, err = run_cmd(["tailscale", "status", "--json"])
    if rc == 127:
        return CheckResult(
            "tailscale",
            "Tailscale Remote Access",
            "warn",
            "Tailscale not installed",
            ["Install Tailscale to access Jellyfin & pi-plex away from home."],
        )
    if rc != 0 or not out:
        return CheckResult(
            "tailscale",
            "Tailscale Remote Access",
            "fail",
            "Tailscale status check failed",
            [err or "Unable to query tailscale status"],
        )

    try:
        data = json.loads(out)
    except json.JSONDecodeError:
        return CheckResult(
            "tailscale", "Tailscale Remote Access", "fail", "Invalid tailscale JSON", []
        )

    backend_state = data.get("BackendState", "Unknown")
    self_node = data.get("Self") or {}
    online = bool(self_node.get("Online", False))
    ips = self_node.get("TailscaleIPs") or []
    ipv4 = next((ip for ip in ips if "." in ip), None)
    health_msgs = [
        h
        for h in (data.get("Health") or [])
        if "dns-fight" not in h.lower()  # benign NetworkManager notice
    ]

    details: list[str] = []
    if backend_state != "Running" or not online:
        details.append(f"Tailscale BackendState={backend_state}, Online={online}")
        details.extend(health_msgs)
        return CheckResult(
            "tailscale",
            "Tailscale Remote Access",
            "fail",
            f"Offline ({backend_state})",
            details,
        )

    status = "warn" if health_msgs else "ok"
    details.extend(health_msgs)
    return CheckResult(
        "tailscale",
        "Tailscale Remote Access",
        status,
        f"Online ({ipv4 or 'connected'})",
        details,
    )


def check_storage(media_root: str) -> CheckResult:
    details: list[str] = []
    status = "ok"

    rc, _, _ = run_cmd(["mountpoint", "-q", media_root])
    if rc != 0:
        return CheckResult(
            "storage",
            f"External Drive ({media_root})",
            "fail",
            "NOT MOUNTED!",
            [
                f"{media_root} is not mounted! Downloads could fill the microSD card. Check USB cable/power and run `make setup-drive`."
            ],
        )

    usage = shutil.disk_usage(media_root)
    used_pct = (usage.used / usage.total * 100.0) if usage.total > 0 else 0.0
    summary = (
        f"{format_bytes(usage.used)} / {format_bytes(usage.total)} used "
        f"({used_pct:.1f}% · {format_bytes(usage.free)} free)"
    )

    if used_pct >= 90.0:
        status = "fail"
        details.append(
            f"External drive critically full ({used_pct:.1f}%) — free up space in pi-plex On Pi tab!"
        )
    elif used_pct >= 80.0:
        status = "warn"
        details.append(f"External drive getting full ({used_pct:.1f}% used)")

    # Also keep an eye on the Pi microSD root filesystem
    try:
        root_usage = shutil.disk_usage("/")
        root_pct = (root_usage.used / root_usage.total * 100.0) if root_usage.total else 0.0
        if root_pct >= 85.0:
            status = max_status(status, "warn")
            details.append(
                f"MicroSD root filesystem is {root_pct:.1f}% full ({format_bytes(root_usage.free)} free)"
            )
    except OSError:
        pass

    return CheckResult("storage", f"External Drive ({media_root})", status, summary, details)


def check_containers(compose_profiles: str) -> CheckResult:
    expected = [
        "piplex_jellyfin",
        "piplex_web",
        "piplex_radarr",
        "piplex_sonarr",
        "piplex_prowlarr",
    ]
    profiles = {p.strip().lower() for p in compose_profiles.split(",") if p.strip()}
    if "torrent" in profiles:
        expected.append("piplex_qbittorrent")
    if "vpn" in profiles:
        expected.extend(["piplex_gluetun", "piplex_qbittorrent_vpn"])
    if "usenet" in profiles:
        expected.append("piplex_sabnzbd")

    rc, out, err = run_cmd(
        [
            "docker",
            "inspect",
            "--format",
            "{{.Name}}|{{.State.Status}}|{{.RestartCount}}|{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}",
            *expected,
        ]
    )
    if rc == 127:
        return CheckResult("containers", "Docker Containers", "fail", "Docker not found", [err])

    found: dict[str, tuple[str, int, str]] = {}
    for line in out.splitlines():
        parts = line.split("|")
        if len(parts) == 4:
            name = parts[0].lstrip("/")
            found[name] = (parts[1], int(parts[2] or 0), parts[3])

    details: list[str] = []
    status = "ok"
    running = 0
    for name in expected:
        info = found.get(name)
        if not info:
            status = "fail"
            details.append(f"{name}: missing (not created)")
            continue
        state, restarts, health = info
        if state != "running":
            status = "fail"
            details.append(f"{name}: state={state}")
        else:
            running += 1
            if health == "unhealthy":
                status = "fail"
                details.append(f"{name}: unhealthy")
            if restarts >= 3:
                status = max_status(status, "warn")
                details.append(f"{name}: restarted {restarts} times (possible crash loop)")

    summary = f"{running}/{len(expected)} running"
    return CheckResult("containers", "Docker Containers", status, summary, details)


def check_media_web_and_jellyfin(env: dict[str, str]) -> CheckResult:
    details: list[str] = []
    status = "ok"
    parts: list[str] = []

    # 1. Jellyfin public health
    ok, jf, err = http_json("http://127.0.0.1:8096/System/Info/Public", timeout=5)
    if ok and isinstance(jf, dict):
        parts.append(f"Jellyfin v{jf.get('Version', '?')}")
    else:
        status = "fail"
        details.append(f"Jellyfin (:8096) unreachable: {err}")

    # 2. pi-plex-web health
    ok, _, err = http_json("http://127.0.0.1:4000/api/health", timeout=5)
    if ok:
        parts.append("pi-plex-web OK")
    else:
        status = "fail"
        details.append(f"pi-plex-web (:4000) unreachable: {err}")

    # 3. TMDB Trending check (catches partial/empty timeout bug we saw!)
    if env.get("TMDB_API_KEY"):
        ok, tr, err = http_json("http://127.0.0.1:4000/api/discover/trending", timeout=15)
        if ok and isinstance(tr, dict):
            m_cnt = len(tr.get("movies") or [])
            tv_cnt = len(tr.get("tv") or [])
            parts.append(f"Trending {m_cnt}M/{tv_cnt}TV")
            if m_cnt == 0 or tv_cnt == 0:
                status = max_status(status, "warn")
                details.append(
                    f"TMDB Trending incomplete ({m_cnt} movies, {tv_cnt} TV shows) — check outbound network/TMDB key"
                )
        else:
            status = max_status(status, "warn")
            details.append(f"TMDB Trending endpoint failed: {err}")

    return CheckResult(
        "web_and_jellyfin",
        "Jellyfin & pi-plex Web",
        status,
        " · ".join(parts) if parts else "Service check failed",
        details,
    )


def check_arr_health_and_queue(env: dict[str, str]) -> CheckResult:
    details: list[str] = []
    status = "ok"
    summary_parts: list[str] = []

    arr_services = [
        ("Radarr", "http://127.0.0.1:7878/api/v3", env.get("RADARR_API_KEY", "")),
        ("Sonarr", "http://127.0.0.1:8989/api/v3", env.get("SONARR_API_KEY", "")),
        ("Prowlarr", "http://127.0.0.1:9696/api/v1", env.get("PROWLARR_API_KEY", "")),
    ]

    for label, base, api_key in arr_services:
        if not api_key:
            status = max_status(status, "warn")
            details.append(f"{label}: API key missing in .env (run `make configure`)")
            continue
        headers = {"X-Api-Key": api_key}
        ok, health_items, err = http_json(f"{base}/health", headers=headers, timeout=6)
        if not ok:
            status = "fail"
            details.append(f"{label} unreachable: {err}")
            continue

        warnings = health_items if isinstance(health_items, list) else []
        if warnings:
            for w in warnings:
                wtype = str(w.get("type", "warning")).lower()
                msg = str(w.get("message", "Unknown health issue"))
                if wtype == "error":
                    status = "fail"
                else:
                    status = max_status(status, "warn")
                details.append(f"{label} ({wtype}): {msg}")
            summary_parts.append(f"{label} ({len(warnings)} alerts)")
        else:
            summary_parts.append(f"{label} OK")

        # Check queue for stalled/failed downloads in Radarr & Sonarr
        if label in ("Radarr", "Sonarr"):
            q_ok, q_data, _ = http_json(f"{base}/queue?page=1&pageSize=50", headers=headers, timeout=6)
            if q_ok and isinstance(q_data, dict):
                records = q_data.get("records") or []
                seen_ids: set[str] = set()
                for r in records:
                    key = str(r.get("downloadId") or r.get("title") or r.get("id"))
                    if key in seen_ids:
                        continue
                    seen_ids.add(key)
                    t_status = str(r.get("trackedDownloadStatus") or "").lower()
                    if t_status in ("warning", "error"):
                        status = max_status(status, "warn")
                        msgs = r.get("statusMessages") or []
                        msg_txt = msgs[0].get("messages", [""])[0] if msgs else t_status
                        details.append(
                            f"{label} download issue — {r.get('title', 'Unknown')}: {msg_txt}"
                        )

        # Catch unmonitored tracked TV series with 0 files (our Sonarr v4 regression check!)
        if label == "Sonarr":
            s_ok, series_list, _ = http_json(f"{base}/series", headers=headers, timeout=6)
            if s_ok and isinstance(series_list, list):
                for s in series_list:
                    stats = s.get("statistics") or {}
                    if not s.get("monitored", True) and (stats.get("episodeFileCount") or 0) == 0:
                        status = max_status(status, "warn")
                        details.append(
                            f"Sonarr tracked series '{s.get('title')}' is unmonitored with 0 episodes downloaded"
                        )

    return CheckResult(
        "arr_health",
        "Radarr / Sonarr / Prowlarr",
        status,
        " · ".join(summary_parts) if summary_parts else "Not configured",
        details,
    )


def max_status(a: str, b: str) -> str:
    order = {"ok": 0, "warn": 1, "fail": 2}
    return a if order.get(a, 0) >= order.get(b, 0) else b


# ---------------------------------------------------------------------------
# Report Formatting & Notification Senders
# ---------------------------------------------------------------------------


def overall_status(checks: list[CheckResult]) -> str:
    res = "ok"
    for c in checks:
        res = max_status(res, c.status)
    return res


def format_plain_text(title: str, checks: list[CheckResult], host: str, ts: str) -> str:
    icons = {"ok": "[OK]", "warn": "[WARN]", "fail": "[FAIL]"}
    lines = [
        f"{title}",
        f"Host: {host} | Time: {ts}",
        "-" * 56,
    ]
    for c in checks:
        lines.append(f"{icons.get(c.status, '[?]')} {c.name}: {c.summary}")
        for d in c.details:
            lines.append(f"      -> {d}")
    return "\n".join(lines)


def format_html(title: str, checks: list[CheckResult], host: str, ts: str) -> str:
    badge_styles = {
        "ok": "background:#10b981;color:#052e16;",
        "warn": "background:#f59e0b;color:#451a03;",
        "fail": "background:#ef4444;color:#ffffff;",
    }
    rows: list[str] = []
    for c in checks:
        badge = (
            f"<span style='display:inline-block;padding:2px 8px;border-radius:999px;"
            f"font-size:11px;font-weight:700;text-transform:uppercase;{badge_styles.get(c.status, '')}'>"
            f"{html.escape(c.status)}</span>"
        )
        detail_html = ""
        if c.details:
            items = "".join(
                f"<li style='margin:3px 0;color:#fca5a5;'>{html.escape(d)}</li>"
                for d in c.details
            )
            detail_html = f"<ul style='margin:6px 0 0 18px;padding:0;font-size:12px;'>{items}</ul>"
        rows.append(
            f"<tr>"
            f"<td style='padding:10px 12px;border-bottom:1px solid #27272a;vertical-align:top;'>{badge}</td>"
            f"<td style='padding:10px 12px;border-bottom:1px solid #27272a;'>"
            f"<div style='font-weight:600;color:#f4f4f5;'>{html.escape(c.name)}</div>"
            f"<div style='font-size:13px;color:#a1a1aa;margin-top:2px;'>{html.escape(c.summary)}</div>"
            f"{detail_html}</td></tr>"
        )

    return (
        "<!doctype html><html><body style='margin:0;padding:20px;background:#09090b;"
        "font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#f4f4f5;'>"
        "<div style='max-width:640px;margin:0 auto;background:#18181b;border:1px solid #27272a;"
        "border-radius:16px;overflow:hidden;'>"
        f"<div style='padding:18px 20px;border-bottom:1px solid #27272a;'>"
        f"<h2 style='margin:0;font-size:18px;color:#fbbf24;'>{html.escape(title)}</h2>"
        f"<div style='font-size:12px;color:#a1a1aa;margin-top:4px;'>"
        f"Host: {html.escape(host)} &middot; {html.escape(ts)}</div></div>"
        f"<table style='width:100%;border-collapse:collapse;'>{''.join(rows)}</table>"
        "</div></body></html>"
    )


def send_email(env: dict[str, str], subject: str, text_body: str, html_body: str) -> tuple[bool, str]:
    host = env.get("SMTP_HOST", "")
    port = int(env.get("SMTP_PORT", "587") or "587")
    user = env.get("SMTP_USER", "")
    password = env.get("SMTP_PASS", "")
    to_addr = env.get("ALERT_EMAIL_TO", "") or user
    from_addr = env.get("ALERT_EMAIL_FROM", "") or user

    if not (host and user and password and to_addr):
        return False, "SMTP not configured"

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = from_addr
    msg["To"] = to_addr
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    try:
        with smtplib.SMTP(host, port, timeout=15) as server:
            server.starttls()
            server.login(user, password)
            server.send_message(msg)
        return True, f"Email sent to {to_addr}"
    except Exception as e:
        return False, f"SMTP error: {e}"


def send_ntfy(
    env: dict[str, str],
    title: str,
    body: str,
    priority: str = "default",
    tags: str = "raspberry_pi",
) -> tuple[bool, str]:
    topic_url = env.get("NTFY_URL", "").strip()
    if not topic_url:
        return False, "NTFY_URL not configured"
    if not topic_url.startswith("http://") and not topic_url.startswith("https://"):
        topic_url = f"https://ntfy.sh/{topic_url.lstrip('/')}"

    headers = {
        "Title": title,
        "Priority": priority,
        "Tags": tags,
        "Content-Type": "text/plain; charset=utf-8",
    }
    token = env.get("NTFY_TOKEN", "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(
        topic_url, data=body.encode("utf-8"), headers=headers, method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return True, f"ntfy sent ({resp.status})"
    except Exception as e:
        return False, f"ntfy error: {e}"


def send_discord(
    env: dict[str, str],
    title: str,
    body: str,
    webhook_key: str = "DISCORD_WEBHOOK_URL",
) -> tuple[bool, str]:
    webhook = env.get(webhook_key, "").strip()
    if not webhook and webhook_key != "DISCORD_WEBHOOK_URL":
        webhook = env.get("DISCORD_WEBHOOK_URL", "").strip()
    if not webhook:
        return False, f"{webhook_key} not configured"

    content = f"**{title}**\n```\n{body[:1850]}\n```"
    payload = json.dumps({"content": content}).encode("utf-8")
    req = urllib.request.Request(
        webhook,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "pi-plex-health-monitor/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return True, f"Discord sent ({resp.status})"
    except Exception as e:
        return False, f"Discord error: {e}"


def ping_healthchecks(env: dict[str, str], failed: bool, body: str) -> tuple[bool, str]:
    ping_url = env.get("HEALTHCHECKS_PING_URL", "").strip().rstrip("/")
    if not ping_url:
        return False, "HEALTHCHECKS_PING_URL not configured"

    target = f"{ping_url}/fail" if failed else ping_url
    req = urllib.request.Request(
        target, data=body[:2000].encode("utf-8"), method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return True, f"Healthchecks pinged ({resp.status})"
    except Exception as e:
        return False, f"Healthchecks error: {e}"


# ---------------------------------------------------------------------------
# Deduplicated Alert Diff Logic
# ---------------------------------------------------------------------------


def diff_alert_state(
    prev_failing: set[str],
    checks: list[CheckResult],
) -> tuple[list[CheckResult], list[CheckResult], set[str]]:
    """
    Returns (newly_failing, recovered, current_failing_ids).
    Triggers alerts on 'fail' checks (and warns only when explicitly escalated).
    """
    current_failing = {c.id for c in checks if c.status == "fail"}
    new_ids = current_failing - prev_failing
    recovered_ids = prev_failing - current_failing

    newly_failing = [c for c in checks if c.id in new_ids]
    recovered = [c for c in checks if c.id in recovered_ids]
    return newly_failing, recovered, current_failing


def load_state(state_path: Path) -> set[str]:
    if not state_path.exists():
        return set()
    try:
        data = json.loads(state_path.read_text(encoding="utf-8"))
        return set(data.get("failing", []))
    except Exception:
        return set()


def save_state(state_path: Path, failing_ids: set[str]) -> None:
    state_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "failing": sorted(failing_ids),
    }
    state_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def collect_all_checks(env: dict[str, str]) -> list[CheckResult]:
    media_root = env.get("MEDIA_ROOT", "/mnt/media") or "/mnt/media"
    profiles = env.get("COMPOSE_PROFILES", "torrent")
    return [
        check_pi_vitals(),
        check_network_wifi(),
        check_tailscale(),
        check_storage(media_root),
        check_containers(profiles),
        check_media_web_and_jellyfin(env),
        check_arr_health_and_queue(env),
    ]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="pi-plex host-level health reporter")
    parser.add_argument(
        "--mode",
        choices=["dry-run", "check", "digest"],
        default="dry-run",
        help="dry-run: print report only; check: alert on state changes; digest: always send report",
    )
    parser.add_argument(
        "--test-notify",
        action="store_true",
        help="Send a test notification to every configured channel",
    )
    parser.add_argument(
        "--env-file",
        default=str(Path(__file__).resolve().parent.parent / ".env"),
        help="Path to .env file",
    )
    parser.add_argument(
        "--state-file",
        default="/tmp/piplex-health-state.json",
        help="Path to alert deduplication state file",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        dest="as_json",
        help="Output JSON in dry-run mode",
    )
    args = parser.parse_args(argv)

    env = load_env_file(Path(args.env_file))
    # Allow explicit process env vars to override .env
    for k, v in os.environ.items():
        if v:
            env.setdefault(k, v)

    checks = collect_all_checks(env)
    overall = overall_status(checks)
    host = socket.gethostname()
    ts = datetime.now().strftime("%Y-%m-%d %H:%M %Z").strip()

    if args.mode == "dry-run" and not args.test_notify:
        if args.as_json:
            print(json.dumps({"overall": overall, "checks": [asdict(c) for c in checks]}, indent=2))
        else:
            print(format_plain_text(f"pi-plex Health Report ({overall.upper()})", checks, host, ts))
        return 0 if overall != "fail" else 1

    if args.test_notify:
        title = f"[TEST] pi-plex Health Report ({overall.upper()})"
        text = format_plain_text(title, checks, host, ts)
        html_body = format_html(title, checks, host, ts)
        channels = [
            ("Email", send_email(env, title, text, html_body)),
            ("ntfy", send_ntfy(env, title, text, priority="default", tags="white_check_mark")),
            ("Discord (Alerts)", send_discord(env, title, text, "DISCORD_WEBHOOK_URL")),
        ]
        if env.get("DISCORD_DIGEST_WEBHOOK_URL", "").strip():
            channels.append(
                (
                    "Discord (Digest)",
                    send_discord(env, title, text, "DISCORD_DIGEST_WEBHOOK_URL"),
                )
            )
        channels.append(
            ("Healthchecks", ping_healthchecks(env, overall == "fail", text))
        )
        for label, result in channels:
            ok, msg = result
            print(f"{'✅' if ok else '⏭️ '} {label}: {msg}")
        return 0

    if args.mode == "digest":
        emoji = {"ok": "✅", "warn": "⚠️", "fail": "🚨"}.get(overall, "ℹ️")
        title = f"{emoji} pi-plex Daily Health Digest — {overall.upper()}"
        text = format_plain_text(title, checks, host, ts)
        html_body = format_html(title, checks, host, ts)

        ok_mail, msg_mail = send_email(env, title, text, html_body)
        print(f"Email: {msg_mail}")
        # Always send to dedicated Discord digest channel if configured; otherwise fallback when email isn't configured
        if env.get("DISCORD_DIGEST_WEBHOOK_URL", "").strip():
            _, msg_disc = send_discord(env, title, text, "DISCORD_DIGEST_WEBHOOK_URL")
            print(f"Discord digest: {msg_disc}")
        elif not ok_mail or overall != "ok":
            _, msg_ntfy = send_ntfy(
                env,
                title,
                text,
                priority="high" if overall == "fail" else "default",
                tags="warning" if overall != "ok" else "white_check_mark",
            )
            _, msg_disc = send_discord(env, title, text, "DISCORD_WEBHOOK_URL")
            print(f"Push fallback: {msg_ntfy} | {msg_disc}")
        ping_healthchecks(env, overall == "fail", text)
        return 0

    # args.mode == "check" (15-min deduplicated watchdog)
    state_path = Path(args.state_file)
    prev_failing = load_state(state_path)
    newly_failing, recovered, current_failing = diff_alert_state(prev_failing, checks)
    save_state(state_path, current_failing)

    full_text = format_plain_text(f"pi-plex Watchdog ({overall.upper()})", checks, host, ts)
    ping_healthchecks(env, overall == "fail", full_text)

    if newly_failing:
        names = ", ".join(c.name for c in newly_failing)
        title = f"🚨 pi-plex ALERT: {names}"
        text = format_plain_text(title, newly_failing, host, ts)
        html_body = format_html(title, checks, host, ts)
        send_ntfy(env, title, text, priority="urgent", tags="rotating_light")
        send_discord(env, title, text)
        send_email(env, title, format_plain_text(title, checks, host, ts), html_body)
        print(f"Sent failure alert for: {names}")

    if recovered:
        names = ", ".join(c.name for c in recovered)
        title = f"✅ pi-plex RECOVERED: {names}"
        text = format_plain_text(title, recovered, host, ts)
        html_body = format_html(title, checks, host, ts)
        send_ntfy(env, title, text, priority="default", tags="white_check_mark")
        send_discord(env, title, text)
        if not env.get("NTFY_URL") and not env.get("DISCORD_WEBHOOK_URL"):
            send_email(env, title, text, html_body)
        print(f"Sent recovery notice for: {names}")

    return 0


if __name__ == "__main__":
    sys.exit(main())
