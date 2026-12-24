import hashlib
import json

import pandas as pd
import pytest

import release
from conftest import WATER, tables


class Reply:
    def __init__(self, body=b"", files=None):
        self.body, self.files = body, files

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def raise_for_status(self):
        pass

    def json(self):
        return self.files

    def iter_content(self, size):
        yield self.body


def test_only_the_docket_asked_for_is_kept_and_counted(released, cache):
    folder = released / WATER / "release"
    rows = pd.read_parquet(folder / "comments.parquet")
    assert set(rows.docket_id) == {WATER} and len(rows) == 4
    info = json.loads((folder / "manifest.json").read_text())
    assert info["rows"]["comments"] == 4 and info["rows"]["claims"] == 2
    assert info["revision"] == release.REVISION and "CC BY" in info["license"]
    assert set(info["rows"]) == set(tables()) - {"dockets"}


def test_an_unknown_docket_is_reported_not_written(cache, tmp_path, capsys):
    args = ["--docket", "NOPE-1", "--cache", str(cache), "--out", str(tmp_path / "x")]
    assert release.main(args) == 1
    assert "not in the release" in capsys.readouterr().err
    assert not (tmp_path / "x").exists()


def test_cutting_needs_a_download(tmp_path):
    assert release.main(["--docket", WATER, "--cache", str(tmp_path / "none")]) == 1


def test_without_fetch_files_are_listed_and_none_is_downloaded(tmp_path, monkeypatch, capsys):
    calls = []

    def get(url, **kwargs):
        calls.append(url)
        return Reply(files=[{"type": "file", "path": "x/a.parquet", "size": 10, "lfs": None}])

    monkeypatch.setattr(release.requests, "get", get)
    assert release.main(["--cache", str(tmp_path)]) == 0
    assert all("/api/datasets/" in u for u in calls)
    assert "dry run" in capsys.readouterr().out and not list(tmp_path.iterdir())


@pytest.mark.parametrize(
    "sha, ok", [(hashlib.sha256(b"data").hexdigest(), True), ("0" * 64, False)]
)
def test_a_download_is_kept_only_when_its_hash_is_right(tmp_path, monkeypatch, sha, ok):
    monkeypatch.setattr(release.requests, "get", lambda *a, **k: Reply(b"data"))
    file = {"path": "t/a.parquet", "size": 4, "sha256": sha}
    if ok:
        assert release.download(file, tmp_path).read_bytes() == b"data"
        monkeypatch.setattr(release.requests, "get", None)  # a second call would fail
        release.download(file, tmp_path)
    else:
        with pytest.raises(RuntimeError, match="does not match"):
            release.download(file, tmp_path)
        assert not list((tmp_path / "t").iterdir())
