#!/usr/bin/env python3
"""
Erzeugt ein datapackage.json (Frictionless / OKF Data Package Format), das
den konvertierten TYPO3-Doku-Korpus als zitierfähige, versionsfeste
Ressource beschreibt - die Provenienzschicht oberhalb des qmd-Suchindex,
im Sinne von cms-provenance.org auf Dokumentation als eigene
Content-Klasse angewendet.

Usage:
    generate-datapackage.py <doc_dir> <out_path>

<doc_dir> muss die von convert-rst-to-md.sh erzeugten .source-commit und
.source-date Dateien enthalten.
"""
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path


def sha256_of(path: Path) -> str:
    """SHA-256-Hexdigest einer Datei, chunkweise gelesen (RAM-schonend)."""
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main(doc_dir: str, out_path: str) -> None:
    doc_dir_path = Path(doc_dir)
    commit_file = doc_dir_path / ".source-commit"
    date_file = doc_dir_path / ".source-date"

    source_commit = commit_file.read_text().strip() if commit_file.exists() else "unknown"
    source_date = date_file.read_text().strip() if date_file.exists() else "unknown"

    # Pro Datei: Pfad, Hash und Groesse -- die Integritaetsschicht. Der
    # "sha256:"-Praefix am hash folgt der Frictionless-Konvention (Default
    # waere MD5, daher wird der Algorithmus explizit vorangestellt).
    md_files = sorted(
        (p.relative_to(doc_dir_path).as_posix(), p)
        for p in doc_dir_path.rglob("*.md")
    )

    package = {
        "name": "typo3-core-docs-markdown",
        "title": "TYPO3 Core Documentation (nach Markdown konvertiert)",
        "description": (
            "reST-zu-Markdown-Konvertierung des TYPO3-Core-Changelogs und "
            "der API-Dokumentation, indiziert für lokale Hybrid-Suche via "
            "qmd. Derivat; Originalinhalte von den TYPO3-Contributors."
        ),
        "licenses": [
            {
                "name": "CC-BY-4.0",
                "path": "https://creativecommons.org/licenses/by/4.0/",
                "title": "Creative Commons Attribution 4.0 International",
            }
        ],
        "sources": [
            {
                "title": "TYPO3 Core (typo3/typo3)",
                "path": "https://github.com/typo3/typo3",
            },
            {
                "title": "Gerendert auf docs.typo3.org",
                "path": "https://docs.typo3.org/c/typo3/cms-core/main/en-us/Index.html",
            },
        ],
        "created": datetime.now(timezone.utc).isoformat(),
        "version": source_commit[:12],
        "custom": {
            "source_commit": source_commit,
            "source_commit_date": source_date,
            "conversion_tool": "pandoc (rst -> gfm)",
            "search_index": {
                "engine": "qmd",
                "collection": "typo3-core-docs",
            },
        },
        "resources": [
            {
                "path": name,
                "format": "md",
                "mediatype": "text/markdown",
                "bytes": abs_path.stat().st_size,
                "hash": f"sha256:{sha256_of(abs_path)}",
            }
            for name, abs_path in md_files
        ],
    }

    Path(out_path).write_text(
        json.dumps(package, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    print(f"Geschrieben: {out_path} mit {len(md_files)} Ressourcen (je sha256 + bytes)")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print("Usage: generate-datapackage.py <doc_dir> <out_path>")
        sys.exit(1)
    main(sys.argv[1], sys.argv[2])
