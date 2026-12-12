"""Take people's names and contact details out of the two demo bundles. Run it whenever they are repacked:

uv run python demo/scrub.py            # rewrite demo/outcomes.tgz and demo/extras.tgz
uv run python demo/scrub.py --check    # exit 1 if either still holds a person's name or an email
"""

from __future__ import annotations

import io
import json
import sys
import tarfile
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "src"))
import asks_api
import build
import privacy

TEXT = ("text", "text_masked", "excerpt", "response")


def read(path: Path) -> dict[str, bytes]:
    with tarfile.open(path) as t:
        # ._ files are macOS metadata, not data
        return {
            m.name: t.extractfile(m).read()
            for m in t.getmembers()
            if m.isfile() and "/._" not in m.name
        }


def write(path: Path, files: dict[str, bytes]) -> None:
    with tarfile.open(path, "w:gz") as t:
        for name, raw in files.items():
            info = tarfile.TarInfo(name)
            info.size, info.mode = len(raw), 0o644
            t.addfile(info, io.BytesIO(raw))


def dump(obj) -> bytes:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode()


def walk(x, fn):
    if isinstance(x, str):
        return fn(x)
    if isinstance(x, list):
        return [walk(v, fn) for v in x]
    if isinstance(x, dict):
        return {k: walk(v, fn) for k, v in x.items()}
    return x


def people(outcomes: dict[str, bytes], extras: dict[str, bytes]) -> set[str]:
    """Every commenter our classifier reads as a person, from both bundles."""
    found = set()
    for name, raw in outcomes.items():
        if name.endswith("/graph.json"):
            for n in json.loads(raw)["nodes"]:
                if n["kind"] == "org" and privacy.is_person(n["label"], n.get("stakeholder")):
                    found.add(n["label"].strip())
    for name, raw in extras.items():
        if name.endswith("entries.parquet"):
            orgs = pd.read_parquet(io.BytesIO(raw)).organization.dropna().str.strip().unique()
            found |= {o for o in orgs if build.stakeholder(o) == "individual"}
    return {p for p in found if not p.lower().startswith("individual commenter")}


def scrub(outcomes: dict[str, bytes], extras: dict[str, bytes]) -> None:
    rx = privacy.names_pattern(people(outcomes, extras))
    renamed: dict[str, dict[str, str]] = {}
    for name, raw in outcomes.items():
        docket = name.split("/")[0]
        obj = json.loads(raw)
        if name.endswith("/graph.json"):
            renamed[docket] = privacy.hide_people(obj["nodes"])
        outcomes[name] = dump(walk(obj, lambda s: privacy.mask_text(s, rx)))
    for name, raw in extras.items():
        if not name.endswith(".parquet"):
            continue
        d = pd.read_parquet(io.BytesIO(raw))
        letters = "/letters/" in name or "/passages/" in name or "/campaigns/" in name
        if name.endswith("entries.parquet"):
            docket = name.split("/")[-2]
            new = renamed.get(docket, {})
            before = d["excerpt"].copy()
            d["organization"] = d["organization"].map(
                lambda o, new=new: new.get(o.strip(), "Individual commenter" if build.stakeholder(o) == "individual" else o)
                if isinstance(o, str) else o)  # fmt: skip
        for c in [c for c in TEXT if c in d.columns]:
            d[c] = d[c].map(lambda s, end=letters: privacy.mask_text(s, rx, sign_off=end))
        if name.endswith("entries.parquet"):
            rekey(extras, docket, before, d["excerpt"])
        buf = io.BytesIO()
        d.to_parquet(buf, index=False)
        extras[name] = buf.getvalue()


def rekey(extras: dict[str, bytes], docket: str, before, after) -> None:
    """linker.json is keyed by a hash of the excerpt, so a masked excerpt needs its new key."""
    path = next((n for n in extras if n.endswith(f"outcomes/{docket}/linker.json")), None)
    if not path:
        return
    lk = json.loads(extras[path])
    for old, new in zip(before, after):
        if isinstance(old, str) and old != new and (hit := lk["excerpts"].get(asks_api._ekey(old))):
            lk["excerpts"][asks_api._ekey(new)] = hit
    extras[path] = dump(lk)


def leaks(outcomes: dict[str, bytes], extras: dict[str, bytes]) -> list[str]:
    bad = [f"{len(p)} people still named"] if (p := people(outcomes, extras)) else []
    for name, raw in {**outcomes, **extras}.items():
        if name.endswith(".parquet"):
            d = pd.read_parquet(io.BytesIO(raw))
            text = "\n".join("\n".join(d[c].dropna().astype(str)) for c in TEXT if c in d.columns)
        elif "/graph.json" in name or "/details.json" in name:
            text = raw.decode()
        else:
            continue
        if n := len(privacy._EMAIL.findall(text)):
            bad.append(f"{name}: {n} email addresses")
    return bad


def main() -> int:
    o, e = read(HERE / "outcomes.tgz"), read(HERE / "extras.tgz")
    if "--check" not in sys.argv:
        scrub(o, e)
        write(HERE / "outcomes.tgz", o)
        write(HERE / "extras.tgz", e)
    bad = leaks(o, e)
    print("\n".join(bad) or "clean")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
