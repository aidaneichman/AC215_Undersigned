"""One rule's files, to and from the bucket, so a build job needs no disk of its own.

DATA_BUCKET names the place, laid out like the local data folder, for example
gs://ac215-undersigned-data/oversight/data. pull() before the run brings back whatever an earlier run
finished (the model replies are cached per topic, so a build resumes instead of paying twice). push()
after each step sends what is new or changed. Nothing is ever deleted from the bucket.
"""

from __future__ import annotations

import base64
import hashlib
from pathlib import Path


def folders(docket: str) -> list[str]:
    """The folders that hold one docket, relative to the data folder."""
    derived = [f"derived/{kind}/{docket}" for kind in ("responses", "letters", "outcomes")]
    return [f"raw/{docket}", f"raw/federal_register/{docket}", *derived]


def _md5(path: Path) -> str:
    return base64.b64encode(hashlib.md5(path.read_bytes(), usedforsecurity=False).digest()).decode()


class Bucket:
    def __init__(self, url: str, data_dir: Path, client=None):
        if not url.startswith("gs://"):
            raise ValueError(f"DATA_BUCKET must start with gs://, got {url!r}")
        name, _, prefix = url[len("gs://") :].strip("/").partition("/")
        if client is None:
            from google.cloud import storage

            client = storage.Client()
        self.client, self.name, self.prefix, self.data = client, name, prefix, data_dir

    def _remote(self, folder: str) -> dict[str, object]:
        """Relative path -> blob, for one folder. The trailing slash keeps EPA-X-1 out of EPA-X-10."""
        base = f"{self.prefix}/" if self.prefix else ""
        return {b.name[len(base) :]: b for b in self.client.list_blobs(self.name, prefix=f"{base}{folder}/")
                if not b.name.endswith("/")}  # fmt: skip

    def pull(self, docket: str) -> int:
        n = 0
        for folder in folders(docket):
            for rel, blob in self._remote(folder).items():
                path = self.data / rel
                if path.exists() and _md5(path) == blob.md5_hash:
                    continue
                path.parent.mkdir(parents=True, exist_ok=True)
                blob.download_to_filename(str(path))
                n += 1
        return n

    def push(self, docket: str) -> int:
        n = 0
        bucket = self.client.bucket(self.name)
        base = f"{self.prefix}/" if self.prefix else ""
        for folder in folders(docket):
            there = self._remote(folder)
            for path in sorted((self.data / folder).rglob("*")):
                if not path.is_file() or path.suffix in (".tmp", ".part"):
                    continue
                rel = path.relative_to(self.data).as_posix()
                if rel in there and there[rel].md5_hash == _md5(path):
                    continue
                bucket.blob(base + rel).upload_from_filename(str(path))
                n += 1
        return n
