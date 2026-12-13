"""The load test may only read: no sign-in, no model calls, no writes."""

import csv
import io
from pathlib import Path

from loadtest import paths
from loadtest.guard import verdict, watch
from loadtest.plot import summarize

ALLOWED = {"/api/search", "/api/graph", "/api/stakeholders", "/api/dockets", "/api/health", "/",
           "/rule/PFAS"}  # fmt: skip
BANNED = ("auth", "sign", "ask", "coach", "iris", "agent", "chat", "speak", "draft", "event",
          "team", "me", "rules", "left")  # fmt: skip


def test_only_known_read_only_paths():
    assert {name for _, name, _ in paths.REQUESTS} == ALLOWED
    for _, name, path in paths.REQUESTS:
        parts = path.split("?")[0].strip("/").split("/")
        assert not set(parts) & set(BANNED), path


def test_locustfile_only_sends_gets():
    src = Path("loadtest/locustfile.py").read_text()
    for verb in ("post", "put", "patch", "delete"):
        assert f"client.{verb}" not in src


def test_summary(tmp_path):
    with open(tmp_path / "replicas.csv", "w") as f:
        f.write("time,cpu_percent,desired,ready\n0,5,2,2\n10,90,4,2\n20,70,4,4\n")
    cols = ["Type", "Name", "Request Count", "Failure Count", "Requests/s", "50%", "95%", "99%"]
    with open(tmp_path / "locust_stats.csv", "w") as f:
        w = csv.writer(f)
        w.writerow(cols)
        w.writerow(["GET", "/api/search", 90, 0, 3.0, 40, 200, 300])
        w.writerow(["", "Aggregated", 100, 1, 3.33, 35, 180, 290])
    (tmp_path / "live.csv").write_text("time,status,seconds\n0,200,0.1\n5,200,0.3\n9,200,0.2\n")
    s = summarize(tmp_path)
    assert (s["live_site_median_ms"], s["live_site_max_ms"]) == (200, 300)
    assert (s["requests"], s["failures"], s["rps"]) == (100, 1, 3.3)
    assert (s["replicas_min"], s["replicas_max"], s["cpu_max_percent"]) == (2, 4, 90)
    assert s["per_endpoint_p95_ms"] == {"/api/search": 200}


def test_guard_stops_on_the_first_bad_reply_from_the_live_site():
    assert verdict(200, 0.2) is None
    assert verdict(500, 0.2) and verdict(None, 0.2) and verdict(200, 2.5)

    def down():
        raise OSError

    for bad in (lambda: 503, down):
        replies, stopped = [lambda: 200, lambda: 200, bad], []
        watch(lambda r=replies: r.pop(0)(), stopped.append, io.StringIO(), sleep=lambda _: None)
        assert len(stopped) == 1 and not replies
