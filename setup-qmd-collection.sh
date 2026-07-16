#!/usr/bin/env bash
# Legt eine qmd-Collection für die konvertierte TYPO3-Doku an und setzt
# einen Context-Baum, der die Changelog-Versionshierarchie widerspiegelt,
# damit der Reranker Versionsdisambiguierung "geschenkt" bekommt.
set -euo pipefail

COLLECTION_NAME="typo3-core-docs"
DOC_DIR="$(pwd)/typo3-docs-md"

if [ ! -d "$DOC_DIR" ]; then
  echo "Fehler: $DOC_DIR nicht gefunden. Zuerst convert-rst-to-md.sh ausführen." >&2
  exit 1
fi

# Re-runnable: bestehende Collection (samt Contexts) vorab entfernen, damit
# ein erneuter Lauf keine Alt-Contexts stehen lässt.
qmd collection remove "$COLLECTION_NAME" 2>/dev/null || true

qmd collection add "$DOC_DIR" --name "$COLLECTION_NAME" --mask "**/*.md"

qmd context add "qmd://$COLLECTION_NAME" \
  "TYPO3 Core Changelog und API-Dokumentation, konvertiert aus reST"

# Context pro real existierender Changelog-Serie. Wichtig: qmd normalisiert
# Pfade auf lowercase und Punkt->Bindestrich (z.B. Changelog/13.2 wird zu
# changelog/13-2). Die Context-URI muss diese Normalform treffen, sonst
# hängt der Context an einem leeren Pfad und disambiguiert nichts. Statt
# hartcodierter Suffixe (die .1-.5 und .4.x-Serien verfehlten) werden hier
# alle tatsächlich vorhandenen Serien-Verzeichnisse abgedeckt.
find "$DOC_DIR/Changelog" -mindepth 1 -maxdepth 1 -type d | sort | while read -r seriesdir; do
  series="$(basename "$seriesdir")"                                    # z.B. 13.2 oder 10.4.x
  major="${series%%.*}"                                                 # z.B. 13
  norm="$(printf '%s' "$series" | tr '[:upper:]' '[:lower:]' | tr '.' '-')"  # z.B. 13-2
  qmd context add "qmd://$COLLECTION_NAME/changelog/$norm" \
    "TYPO3 v$major Changelog-Einträge (Serie $series)"
done

echo "==> Generiere Embeddings"
qmd embed

echo "==> Fertig. Beispielabfragen:"
echo "    qmd query \"deprecation ContentObjectRenderer\" -c $COLLECTION_NAME"
echo "    qmd query \"breaking change TYPO3 v15\" -c $COLLECTION_NAME --explain"
echo ""
echo "Als HTTP-MCP-Server für dauerhaften Einsatz (z.B. eingebettet in typo3-dev-mcp):"
echo "    qmd mcp --http --daemon"
