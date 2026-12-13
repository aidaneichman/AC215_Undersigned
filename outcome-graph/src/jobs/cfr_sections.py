"""Writes src/cfr_sections.json: the sections and paragraphs of 40 CFR parts 141 and 142, so that a
citation in a staff response can be checked (response_checks.py). Source: the eCFR's public pages, as
they stood before and after the lead and copper rule. Run again after a rule changes the numbering:

    uv run python src/jobs/cfr_sections.py
"""

from __future__ import annotations

import json
import re
import time
from pathlib import Path
from urllib.parse import unquote

import httpx

URL = "https://www.ecfr.gov/api/renderer/v1/content/enhanced/{date}/title-40?part={part}"
PARTS = ("141", "142")
DATES = ("2024-01-01", "2025-01-01")
OUT = Path(__file__).resolve().parents[1] / "cfr_sections.json"
PARA = re.compile(r'id="p-(14[12]\.\d+)((?:\([A-Za-z0-9]{1,5}\))+)"')
SECTION = re.compile(r'class="section" id="(14[12]\.\d+)"')


def read(html: str) -> dict[str, set[str]]:
    out: dict[str, set[str]] = {s: set() for s in SECTION.findall(html)}
    for sec, para in PARA.findall(re.sub(r'id="[^"]*"', lambda m: unquote(m[0]), html)):
        if sec in out:
            out[sec].add(para)
    return out


def fetch(url: str, tries: int = 4) -> str:
    for n in range(tries):
        r = httpx.get(url, timeout=120, follow_redirects=True)
        if r.status_code == 200:
            return r.text
        time.sleep(10 * (n + 1))
    raise RuntimeError(f"{url}: {r.status_code}")


def main() -> None:
    sections: dict[str, set[str]] = {}
    for date in DATES:
        for part in PARTS:
            for sec, paras in read(fetch(URL.format(date=date, part=part))).items():
                sections.setdefault(sec, set()).update(paras)
    key = lambda s: [int(x) for x in s.split(".")]
    data = {"source": "eCFR, title 40", "as_of": list(DATES), "parts": list(PARTS),
            "sections": {s: sorted(sections[s]) for s in sorted(sections, key=key)}}  # fmt: skip
    OUT.write_text(json.dumps(data, separators=(",", ":")).replace('],"', '],\n"') + "\n")
    print(f"{len(sections)} sections, {sum(map(len, sections.values()))} paragraphs -> {OUT}")


if __name__ == "__main__":
    main()
