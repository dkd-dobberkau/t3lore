# TYPO3-Doku als qmd-Suchindex mit OKF-Provenienzschicht

Proof of Concept für die Pipeline: reST (TYPO3-Core-Doku) → Markdown →
qmd-Suchindex → Data-Package-Manifest als Provenienzschicht.

## Voraussetzungen

| Tool | Zweck | Installation |
|------|-------|--------------|
| **bash** | Ausführung der `*.sh`-Skripte | vorinstalliert (macOS/Linux) |
| **git ≥ 2.25** | Sparse-Checkout im Cone-Mode | `brew install git` / Paketmanager |
| **pandoc** | reST → GitHub-Flavored-Markdown | `brew install pandoc` |
| **python3** | Preprocessing + Manifest | vorinstalliert; **nur Standardbibliothek**, kein `pip install` nötig |
| **qmd ≥ 2.1** | Hybrid-Suchindex (BM25 + Vektor + Reranking) | `bun add -g @tobilu/qmd` (benötigt [bun](https://bun.sh)) |

Zusätzlich nötig:

- **Netzwerkzugang** — `convert-rst-to-md.sh` klont `github.com/typo3/typo3`
  (Sparse-Checkout, nur `Documentation/`); `qmd embed` lädt beim ersten
  Lauf das Embedding-Modell `embeddinggemma-300M` von Hugging Face.
- **Speicher/Zeit** — ~3800 Markdown-Dateien; das Embedding dauerte im Test
  ca. 4 Minuten (einmalig, danach nach Content-Hash gecacht).

Seiteneffekt beachten: qmd schreibt in einen **globalen** Index unter
`~/.cache/qmd/` (`qmd status` zeigt alle Collections). Die hier angelegte
Collection `typo3-core-docs` erscheint also neben eventuellen anderen
qmd-Collections desselben Nutzers.

## Ablauf

```bash
chmod +x convert-rst-to-md.sh setup-qmd-collection.sh generate-datapackage.py

# 1. TYPO3-Core-Doku holen und konvertieren
./convert-rst-to-md.sh
# -> ./typo3-docs-work   (sparse Git-Checkout, reST)
# -> ./typo3-docs-md     (konvertiertes Markdown + .source-commit/.source-date)

# 2. qmd-Collection anlegen, Context-Baum setzen, embedden
./setup-qmd-collection.sh

# 3. Provenienz-Manifest erzeugen
python3 generate-datapackage.py ./typo3-docs-md ./typo3-docs-md/datapackage.json
```

## Warum diese Reihenfolge

**Konvertierung statt direktem RST-Support in qmd:** qmd ist bewusst auf
Markdown fokussiert (BM25 + Vektor + Reranking, alles lokal). TYPO3s
reST-Dialekt enthält phpDocumentor-spezifische Direktiven und Rollen
(`:ref:`, `:issue:`, `.. index::`), die Pandocs generischer RST-Reader
nicht kennt. `preprocess_rst.py` normalisiert diese vor der eigentlichen
Pandoc-Konvertierung, damit im Markdown keine Regie-Reste übrig bleiben.

**Context-Baum statt einer flachen Collection:** qmds `context add`
Mechanismus liefert dem LLM-Reranker Disambiguierungshinweise pro Pfad.
Die TYPO3-Changelog-Struktur (v7 bis v15, parallel gepflegt) profitiert
davon direkt: eine Anfrage zu einer Deprecation trifft so bevorzugt die
richtige Versionslinie statt eines historischen Altartikels.

**datapackage.json als eigener Schritt, nicht Teil des Suchindex:** Der
qmd-Index (`~/.cache/qmd/index.sqlite`) ist ein Arbeitsartefakt, keine
Quelle der Wahrheit. Das Data-Package-Manifest hält fest, aus welchem
Commit welcher Snapshot entstand, unter welcher Lizenz (CC BY 4.0, wie
auf docs.typo3.org ausgewiesen) und mit welchem Konvertierungswerkzeug.
Das ist exakt das Prinzip von cms-provenance.org, hier auf Dokumentation
als eigene Content-Klasse angewendet: der Suchindex ist reproduzierbar,
weil seine Herkunft explizit gemacht ist.

## Anschluss an typo3-dev-mcp

Statt qmd als separaten Prozess neben typo3-dev-mcp laufen zu lassen,
lässt sich `@tobilu/qmd` als Library einbinden (`createStore()` +
`store.search()`), sodass die Retrieval-Funktion direkt innerhalb des
eigenen MCP-Servers läuft. Ein Agent, der an TYPO3-Core-Code arbeitet,
bekäme dann in derselben Anfrage sowohl die relevante Doku-Stelle als
auch deren Provenienz (Version, Commit, Lizenz) zurück, ohne einen
zweiten MCP-Server verwalten zu müssen. Für einen eigenständigen Betrieb
eignet sich stattdessen `qmd mcp --http --daemon` als dauerhafter,
gemeinsam genutzter Server.

Ein lauffähiger MCP-Server liegt unter [`mcp-server/`](mcp-server/): er
verknüpft jeden Suchtreffer mit seiner Provenienz (Serie, Commit, sha256,
Lizenz) aus `datapackage.json` — Fundstelle und Herkunft in einer Antwort.
Siehe [`mcp-server/README.md`](mcp-server/README.md) für Registrierung
(Option A: qmds eingebauter Server ohne Code, Option B: dieser Wrapper mit
Provenienz).

## Web-UI

Für die Abfrage im Browser (statt via MCP-Agent) liegt unter
[`web/`](web/) ein kleines, dependency-freies Interface:

```bash
node web/serve.mjs        # -> http://localhost:7373
```

Suchseite + JSON-API, jeder Treffer mit Provenienz. Teilt die Such-/
Join-Logik mit dem MCP-Server (`mcp-server/qmd-search.mjs`). Details in
[`web/README.md`](web/README.md).

## Nächste Schritte, falls gewünscht

- Preprocessing um weitere TYPO3-Direktiven erweitern (`.. deprecated::`,
  `.. versionadded::` sauber in Markdown-Callouts überführen statt nur
  durchzureichen)
- Pipeline auf Extension-Repos (EXT:solr, EXT:seo etc.) ausweiten, je
  eigene Collection mit eigenem Context

## Integritätsprüfung

`datapackage.json` führt pro Ressource `hash` (`sha256:…`) und `bytes`.
Damit lässt sich ein Snapshot gegen das Manifest verifizieren, z.B.:

```bash
python3 - <<'PY'
import hashlib, json
from pathlib import Path
base = Path("typo3-docs-md")
pkg = json.loads((base / "datapackage.json").read_text())
bad = []
for r in pkg["resources"]:
    p = base / r["path"]
    got = "sha256:" + hashlib.sha256(p.read_bytes()).hexdigest()
    if got != r["hash"] or p.stat().st_size != r["bytes"]:
        bad.append(r["path"])
print("OK" if not bad else f"ABWEICHUNG bei {len(bad)} Dateien: {bad[:5]}")
PY
```
