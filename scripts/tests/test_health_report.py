import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SCRIPT_PATH = Path(__file__).resolve().parent.parent / "health-report.py"
spec = importlib.util.spec_from_file_location("health_report", SCRIPT_PATH)
assert spec and spec.loader
hr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hr)


class TestHealthReport(unittest.TestCase):
    def test_diff_alert_state_deduplicates_and_detects_recovery(self):
        checks_fail = [
            hr.CheckResult("network_wifi", "Wi-Fi", "fail", "NO IPv4", ["Lease dropped"]),
            hr.CheckResult("storage", "Drive", "ok", "1.7 TB free", []),
        ]
        # First failure triggers alert
        newly, recovered, current = hr.diff_alert_state(set(), checks_fail)
        self.assertEqual([c.id for c in newly], ["network_wifi"])
        self.assertEqual(recovered, [])
        self.assertEqual(current, {"network_wifi"})

        # Second run with same failure does NOT re-alert (no spam)
        newly2, recovered2, current2 = hr.diff_alert_state(current, checks_fail)
        self.assertEqual(newly2, [])
        self.assertEqual(recovered2, [])
        self.assertEqual(current2, {"network_wifi"})

        # Once Wi-Fi recovers, emits recovery event
        checks_ok = [
            hr.CheckResult("network_wifi", "Wi-Fi", "ok", "wlan0=192.168.4.29/22", []),
            hr.CheckResult("storage", "Drive", "ok", "1.7 TB free", []),
        ]
        newly3, recovered3, current3 = hr.diff_alert_state(current2, checks_ok)
        self.assertEqual(newly3, [])
        self.assertEqual([c.id for c in recovered3], ["network_wifi"])
        self.assertEqual(current3, set())

    def test_state_and_env_file_roundtrip(self):
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "state.json"
            hr.save_state(p, {"storage", "tailscale"})
            self.assertEqual(hr.load_state(p), {"storage", "tailscale"})

            env_file = Path(td) / ".env"
            env_file.write_text('# comment\nSMTP_HOST="smtp.gmail.com"\nNTFY_URL=piplex-test\n')
            parsed = hr.load_env_file(env_file)
            self.assertEqual(parsed["SMTP_HOST"], "smtp.gmail.com")
            self.assertEqual(parsed["NTFY_URL"], "piplex-test")

    def test_formatters_and_html_escaping(self):
        checks = [
            hr.CheckResult("arr_health", "Arr <Check>", "warn", "1 alert", ["Bad <script> msg"]),
        ]
        txt = hr.format_plain_text("Digest", checks, "raspberrypi", "2026-12-15 08:00")
        self.assertIn("[WARN] Arr <Check>: 1 alert", txt)
        self.assertIn("Bad <script> msg", txt)

        html_out = hr.format_html("Digest", checks, "raspberrypi", "2026-12-15 08:00")
        self.assertIn("Arr &lt;Check&gt;", html_out)
        self.assertNotIn("<script>", html_out)

    def test_arr_health_detects_warnings_and_unmonitored_series(self):
        def fake_http_json(url, headers=None, timeout=6):
            if ":7878/api/v3/health" in url:
                return True, [], None
            if ":7878/api/v3/queue" in url:
                return True, {"records": []}, None
            if ":8989/api/v3/health" in url:
                return True, [{"type": "warning", "message": "Indexer failed"}], None
            if ":8989/api/v3/queue" in url:
                return True, {
                    "records": [
                        {
                            "id": 1,
                            "downloadId": "HASH1",
                            "title": "Sample.S01",
                            "trackedDownloadStatus": "warning",
                            "statusMessages": [{"messages": ["Stalled"]}],
                        },
                        {
                            "id": 2,
                            "downloadId": "HASH1",
                            "title": "Sample.S01",
                            "trackedDownloadStatus": "warning",
                            "statusMessages": [{"messages": ["Stalled"]}],
                        },
                    ]
                }, None
            if ":8989/api/v3/series" in url:
                return True, [
                    {
                        "title": "Unmonitored Show",
                        "monitored": False,
                        "statistics": {"episodeFileCount": 0},
                    }
                ], None
            if ":9696/api/v1/health" in url:
                return True, [], None
            return False, None, "unexpected"

        with patch.object(hr, "http_json", side_effect=fake_http_json):
            res = hr.check_arr_health_and_queue(
                {
                    "RADARR_API_KEY": "r",
                    "SONARR_API_KEY": "s",
                    "PROWLARR_API_KEY": "p",
                }
            )
            self.assertEqual(res.status, "warn")
            joined = "\n".join(res.details)
            self.assertIn("Indexer failed", joined)
            self.assertIn("Stalled", joined)
            self.assertIn("Unmonitored Show", joined)
            # Duplicate downloadId should only appear once
            self.assertEqual(joined.count("Sample.S01"), 1)

    def test_discord_digest_channel_routing(self):
        called_urls: list[str] = []

        class FakeResp:
            status = 204
            def __enter__(self): return self
            def __exit__(self, *args): pass

        def fake_urlopen(req, timeout=10):
            called_urls.append(req.full_url)
            return FakeResp()

        env = {
            "DISCORD_WEBHOOK_URL": "https://discord.com/api/webhooks/alerts",
            "DISCORD_DIGEST_WEBHOOK_URL": "https://discord.com/api/webhooks/digest",
        }
        with patch.object(hr.urllib.request, "urlopen", side_effect=fake_urlopen):
            ok1, _ = hr.send_discord(env, "Alert", "body", "DISCORD_WEBHOOK_URL")
            ok2, _ = hr.send_discord(env, "Digest", "body", "DISCORD_DIGEST_WEBHOOK_URL")
            self.assertTrue(ok1)
            self.assertTrue(ok2)
            self.assertEqual(
                called_urls,
                [
                    "https://discord.com/api/webhooks/alerts",
                    "https://discord.com/api/webhooks/digest",
                ],
            )


if __name__ == "__main__":
    unittest.main()
