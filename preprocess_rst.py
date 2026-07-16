#!/usr/bin/env python3
"""
Leichtgewichtiger Vorverarbeitungsschritt für TYPO3-typisiertes reST,
bevor Pandoc übernimmt.

Pandocs nativer RST-Reader kennt generisches reST, aber nicht die
TYPO3/phpDocumentor-spezifischen Rollen und Direktiven (:ref:, :issue:,
.. index::, .. rst-class::, ...). Diese werden hier auf reines,
Pandoc-verdauliches reST bzw. Klartext abgebildet, statt sie als
Kraut-und-Rüben-Reste im Markdown-Ergebnis zu belassen.

Konservativ gehalten: lieber eine Direktive zu wenig behandeln (Pandoc
lässt sie dann meist als Fließtext stehen) als durch zu aggressive
Regex-Ersetzung Inhalte zu verlieren.
"""
import re
import shutil
import sys
from pathlib import Path

# :ref:`Anzeigetext <label>` oder :ref:`label` -> Anzeigetext bzw. label
REF_ROLE = re.compile(r":ref:`([^`<]+)(?:\s*<[^>]+>)?`")
# :issue:`12345` -> "issue #12345"
ISSUE_ROLE = re.compile(r":issue:`(\d+)`")
# :t3-issue:`# Forge...` grob analog
FORGE_ISSUE_ROLE = re.compile(r":forge:`(\d+)`")
# .. index:: ... Blöcke (reine Suchindex-Metadaten, kein sichtbarer Inhalt)
INDEX_DIRECTIVE = re.compile(r"^\.\. index::.*(\n[ \t]+.*)*\n?", re.MULTILINE)
# .. rst-class:: irgendwas (nur Styling-Hinweis für den HTML-Renderer)
RST_CLASS_DIRECTIVE = re.compile(r"^\.\. rst-class::.*\n(\n[ \t]+.*)*\n?", re.MULTILINE)


def clean_text(text: str) -> str:
    text = REF_ROLE.sub(r"\1", text)
    text = ISSUE_ROLE.sub(r"issue #\1", text)
    text = FORGE_ISSUE_ROLE.sub(r"Forge #\1", text)
    text = INDEX_DIRECTIVE.sub("", text)
    text = RST_CLASS_DIRECTIVE.sub("", text)
    return text


def main(src_dir: str, dst_dir: str) -> None:
    src, dst = Path(src_dir), Path(dst_dir)
    if dst.exists():
        shutil.rmtree(dst)

    for path in src.rglob("*"):
        rel = path.relative_to(src)
        target = dst / rel
        if path.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        if path.suffix == ".rst":
            raw = path.read_text(encoding="utf-8", errors="ignore")
            target.write_text(clean_text(raw), encoding="utf-8")
        else:
            shutil.copy2(path, target)


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print("Usage: preprocess_rst.py <src_dir> <dst_dir>")
        sys.exit(1)
    main(sys.argv[1], sys.argv[2])
