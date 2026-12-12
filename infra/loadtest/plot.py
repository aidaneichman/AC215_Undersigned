"""Plot replicas, CPU and latency from one run of run.sh, and write summary.txt.
Usage: python plot.py results/<time>"""

import csv
import sys
from pathlib import Path


def rows(path):
    with open(path) as f:
        return list(csv.DictReader(f))


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def summarize(out: Path) -> dict:
    rep = rows(out / "replicas.csv")
    stats = {r["Name"]: r for r in rows(out / "locust_stats.csv")}
    total = stats["Aggregated"]
    live = sorted(float(r["seconds"]) * 1000 for r in rows(out / "live.csv"))
    return {
        "requests": int(total["Request Count"]),
        "failures": int(total["Failure Count"]),
        "rps": round(float(total["Requests/s"]), 1),
        "p50_ms": num(total["50%"]),
        "p95_ms": num(total["95%"]),
        "p99_ms": num(total["99%"]),
        "replicas_min": min(int(r["ready"]) for r in rep),
        "replicas_max": max(int(r["ready"]) for r in rep),
        "cpu_max_percent": max((num(r["cpu_percent"]) or 0) for r in rep),
        "live_site_checks": len(live),
        "live_site_median_ms": round(live[len(live) // 2]),
        "live_site_max_ms": round(live[-1]),
        "per_endpoint_p95_ms": {k: num(v["95%"]) for k, v in stats.items() if k != "Aggregated"},
    }


def plot(out: Path) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    rep = rows(out / "replicas.csv")
    t0 = int(rep[0]["time"])
    hist = [r for r in rows(out / "locust_stats_history.csv") if r["Name"] == "Aggregated"]

    fig, (a, b, c) = plt.subplots(3, 1, figsize=(8, 7), sharex=True)
    m = [(int(r["time"]) - t0) / 60 for r in rep]
    a.step(m, [int(r["desired"]) for r in rep], where="post", label="desired", color="black")
    a.step(m, [int(r["ready"]) for r in rep], where="post", label="ready", color="gray", ls="--")
    a.set_yticks(range(max(int(r["desired"]) for r in rep) + 2))
    a.set_ylabel("pods")
    a.legend(loc="upper right", frameon=False)
    b.plot(m, [num(r["cpu_percent"]) for r in rep], color="black")
    b.axhline(60, color="gray", ls=":", lw=1)
    b.set_ylabel("CPU, % of request")
    h = [(int(r["Timestamp"]) - t0) / 60 for r in hist]
    c.plot(h, [num(r["50%"]) for r in hist], color="gray", label="median")
    c.plot(h, [num(r["95%"]) for r in hist], color="black", label="95th percentile")
    c.set_ylabel("latency, ms")
    c.set_xlabel("minutes")
    c.legend(loc="upper right", frameon=False)
    users = c.twinx()
    users.plot(h, [num(r["User Count"]) for r in hist], color="gray", ls=":", lw=1)
    users.set_ylabel("simulated users")
    for ax in (a, b, c):
        ax.spines[["top", "right"]].set_visible(False)
    users.spines[["top"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(out / "scaling.png", dpi=150)


if __name__ == "__main__":
    out = Path(sys.argv[1])
    s = summarize(out)
    (out / "summary.txt").write_text("\n".join(f"{k}: {v}" for k, v in s.items()) + "\n")
    print((out / "summary.txt").read_text())
    plot(out)
