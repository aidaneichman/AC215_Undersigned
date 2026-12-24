"""Hand-made inputs, and a guard: no test may open a network connection."""

import gzip
import socket
from pathlib import Path

import pytest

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
    """A finished snapshot of the water docket, with the index of the whole file."""
    out = tmp_path / "external"
    snapshot.snapshot(bulk, [WATER], out, index=True)
    return out
