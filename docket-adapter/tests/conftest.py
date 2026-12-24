"""Hand-made inputs, and a guard: no test may open a network connection."""

import gzip
import socket
from pathlib import Path

import pandas as pd
import pytest

import release
import snapshot

FIXTURES = Path(__file__).parent / "fixtures"
WATER = "EPA-HQ-OW-2099-0001"
WINGS = "FAA-2099-0002"


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    def refuse(*args, **kwargs):
        raise AssertionError("a test tried to reach the network")

    monkeypatch.setattr(socket.socket, "connect", refuse)
    monkeypatch.setattr(socket, "getaddrinfo", refuse)


@pytest.fixture
def bulk(tmp_path) -> Path:
    """The bulk file as DOCKET ships it: gzip, with NUL bytes."""
    text = (FIXTURES / "bulk.csv").read_text(encoding="utf-8").replace("{NUL}", "\0")
    assert "\0" in text
    path = tmp_path / "bulk.csv.gz"
    path.write_bytes(gzip.compress(text.encode()))
    return path


@pytest.fixture
def snap(bulk, tmp_path) -> Path:
    """A snapshot of the water docket from the older bulk file."""
    out = tmp_path / "external"
    snapshot.snapshot(bulk, [WATER], out)
    return out


def tables() -> dict[str, pd.DataFrame]:
    """The release's tables, a few made-up rows each, in the shapes release.py downloads."""
    import json

    data = json.loads((FIXTURES / "release.json").read_text(encoding="utf-8"))
    return {name: pd.DataFrame(rows) for name, rows in data.items()}


@pytest.fixture
def cache(tmp_path) -> Path:
    """A finished download."""
    root = tmp_path / "cache"
    for name, frame in tables().items():
        folder = root / release.folder_of(name, "epa")
        folder.mkdir(parents=True)
        frame.to_parquet(folder / "part.parquet", index=False)
    return root


@pytest.fixture
def released(cache, tmp_path) -> Path:
    """The water docket, cut from that download."""
    out = tmp_path / "external"
    release.snapshot(WATER, cache, out)
    return out
