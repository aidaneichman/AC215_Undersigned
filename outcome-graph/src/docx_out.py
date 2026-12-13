"""A Word document from plain paragraphs, with the standard library only.

A .docx is a zip of a few XML files. Oversight needs headings, paragraphs and quotes, and the live
image is sometimes updated by copying src/ onto it without installing packages, so this writes them
directly instead of adding python-docx.

    docx(title, [("h1", "..."), ("p", "..."), ("quote", "..."), ("note", "...")]) -> bytes
"""

from __future__ import annotations

import io
import re
import zipfile
from datetime import UTC, datetime
from xml.sax.saxutils import escape

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
STYLE = {"title": "Title", "h1": "Heading1", "h2": "Heading2", "h3": "Heading3", "p": "Normal", "quote": "Quote", "note": "Note"}
_CONTROL = re.compile(r"[^\t\n\x20-퟿-�\U00010000-\U0010ffff]")  # characters XML 1.0 does not allow

CONTENT_TYPES = f"""{HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>"""
RELS = f"""{HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>"""
DOC_RELS = f"""{HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>"""


def _style(id_: str, name: str, ppr: str, rpr: str, base: str = "Normal") -> str:
    based = f'<w:basedOn w:val="{base}"/>' if id_ != "Normal" else ""
    default = ' w:default="1"' if id_ == "Normal" else ""
    return (f'<w:style w:type="paragraph"{default} w:styleId="{id_}"><w:name w:val="{name}"/>{based}'
            f"<w:next w:val=\"Normal\"/><w:qFormat/><w:pPr>{ppr}</w:pPr><w:rPr>{rpr}</w:rPr></w:style>")  # fmt: skip


def _heading(n: int, size: int) -> str:
    return _style(f"Heading{n}", f"heading {n}", f'<w:keepNext/><w:spacing w:before="{320 - 60 * n}" w:after="80"/><w:outlineLvl w:val="{n - 1}"/>',
                  f'<w:b/><w:sz w:val="{size}"/>')  # fmt: skip


STYLES = f"""{HEAD}<w:styles {W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
<w:sz w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault></w:docDefaults>
{_style("Normal", "Normal", '<w:spacing w:after="140" w:line="276" w:lineRule="auto"/>', "")}
{_style("Title", "Title", '<w:spacing w:after="60"/>', '<w:b/><w:sz w:val="40"/>')}
{_heading(1, 32)}{_heading(2, 26)}{_heading(3, 22)}
{_style("Quote", "Quote", '<w:ind w:left="360" w:right="360"/>', "<w:i/>")}
{_style("Note", "Note", '<w:spacing w:after="160"/>', '<w:color w:val="595959"/><w:sz w:val="20"/>')}</w:styles>"""


def _paragraph(kind: str, text: str) -> str:
    lines = escape(_CONTROL.sub("", text.replace("\r\n", "\n"))).split("\n")
    runs = "<w:br/>".join(f'<w:t xml:space="preserve">{x}</w:t>' for x in lines)
    return f'<w:p><w:pPr><w:pStyle w:val="{STYLE[kind]}"/></w:pPr><w:r>{runs}</w:r></w:p>'


def text_blocks(text: str) -> list[tuple[str, str]]:
    """Paragraphs of typed text: a blank line starts a new one."""
    return [("p", p.strip("\n")) for p in re.split(r"\n\s*\n", text.replace("\r\n", "\n")) if p.strip()]


def docx(title: str, blocks: list[tuple[str, str]]) -> bytes:
    body = "".join(_paragraph(k, t) for k, t in [("title", title), *blocks])
    page = '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>'
    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    core = (f'{HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
            'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
            f'<dc:title>{escape(_CONTROL.sub("", title))}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">{now}</dcterms:created></cp:coreProperties>')  # fmt: skip
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, part in (("[Content_Types].xml", CONTENT_TYPES), ("_rels/.rels", RELS), ("word/document.xml", f"{HEAD}<w:document {W}><w:body>{body}{page}</w:body></w:document>"),
                           ("word/_rels/document.xml.rels", DOC_RELS), ("word/styles.xml", STYLES), ("docProps/core.xml", core)):  # fmt: skip
            z.writestr(name, part)
    return out.getvalue()
