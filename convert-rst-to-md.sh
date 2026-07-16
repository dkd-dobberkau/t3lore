#!/usr/bin/env bash
# Holt die TYPO3-Core-Dokumentation (reST) per sparse checkout und
# konvertiert sie mit Pandoc nach Markdown, damit qmd sie indizieren kann.
#
# Voraussetzungen: git (>=2.25), pandoc, python3 (Stdlib).
# Fuer den Gesamt-Workflow zusaetzlich qmd (>=2.1) -> siehe README.md.
set -euo pipefail

TYPO3_REPO="https://github.com/typo3/typo3.git"
DOC_PATH="typo3/sysext/core/Documentation"
BRANCH="main"

WORKDIR="$(pwd)/typo3-docs-work"
OUTPUT_DIR="$(pwd)/typo3-docs-md"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

mkdir -p "$OUTPUT_DIR"

echo "==> Sparse-checkout TYPO3 core documentation (${BRANCH})"
if [ ! -d "$WORKDIR/.git" ]; then
  git clone --filter=blob:none --no-checkout --depth 1 --branch "$BRANCH" "$TYPO3_REPO" "$WORKDIR"
  git -C "$WORKDIR" sparse-checkout init --cone
  git -C "$WORKDIR" sparse-checkout set "$DOC_PATH"
  git -C "$WORKDIR" checkout "$BRANCH"
else
  git -C "$WORKDIR" pull --ff-only
fi

COMMIT_HASH=$(git -C "$WORKDIR" rev-parse HEAD)
COMMIT_DATE=$(git -C "$WORKDIR" log -1 --format=%cI)
echo "$COMMIT_HASH" > "$OUTPUT_DIR/.source-commit"
echo "$COMMIT_DATE" > "$OUTPUT_DIR/.source-date"
echo "    Commit: $COMMIT_HASH ($COMMIT_DATE)"

CLEAN_DIR="$WORKDIR/${DOC_PATH}-clean"
echo "==> Vorverarbeitung TYPO3-spezifischer reST-Direktiven/-Rollen"
python3 "$SCRIPT_DIR/preprocess_rst.py" "$WORKDIR/$DOC_PATH" "$CLEAN_DIR"

echo "==> Konvertiere reST -> Markdown via Pandoc"
find "$CLEAN_DIR" -name '*.rst' | while read -r rstfile; do
  relpath="${rstfile#"$CLEAN_DIR"/}"
  mdfile="$OUTPUT_DIR/${relpath%.rst}.md"
  mkdir -p "$(dirname "$mdfile")"
  if ! pandoc -f rst -t gfm --wrap=none -o "$mdfile" "$rstfile" 2>/dev/null; then
    echo "    WARN: pandoc konnte $relpath nicht konvertieren, wird übersprungen"
    rm -f "$mdfile"
  fi
done

FILE_COUNT=$(find "$OUTPUT_DIR" -name '*.md' | wc -l)
echo "==> Fertig. $FILE_COUNT Markdown-Dateien in: $OUTPUT_DIR"
