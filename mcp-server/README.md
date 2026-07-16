# t3lore MCP-Server

Zwei Wege, die TYPO3-Doku-Suche als MCP-Server bereitzustellen.

## Option A — qmds eingebauter MCP-Server (kein Code)

qmd ist selbst ein MCP-Server. Der Index enthält die Collection
`typo3-core-docs` bereits (siehe `../setup-qmd-collection.sh`), also genügt
die Registrierung:

```bash
# Claude Code (stdio)
claude mcp add typo3-docs -- qmd mcp

# oder dauerhaft als geteilter HTTP-Daemon
qmd mcp --http --daemon
```

Liefert Volltext + Vektor + Reranking über die Collection — aber **nur den
Treffer, keine Provenienz**.

## Option B — dieser Server: Suche **mit Provenienz**

`server.mjs` ist ein dünner Wrapper: er ruft dieselbe qmd-CLI auf (die den
Index gebaut hat — kein Versions-/Schema-Risiko) und verknüpft jeden Treffer
mit der Integritäts-/Provenienzschicht aus `datapackage.json`. Der Agent
bekommt Fundstelle **und** nachweisbare Herkunft in einer Antwort.

### Tool

`search_typo3_docs(query, version?, limit?, fast?)`

| Parameter | Zweck |
|-----------|-------|
| `query`   | Suchbegriff / Frage (Pflicht) |
| `version` | Auf eine Changelog-Serie einschränken, z.B. `"15"` oder `"14.2"` |
| `limit`   | Max. Treffer (Default 8) |
| `fast`    | `true` = reine BM25-Suche (schnell, ohne LLM-Expansion/Reranking) |

Antwort pro Treffer:

```json
{
  "title": "Deprecation: #109286 - Explicit request handling in PageRenderer",
  "score": 0.96,
  "path": "changelog/14-2/deprecation-109286-....md",
  "excerpt": "...",
  "provenance": {
    "series": "14.2",
    "source_commit": "74d4b01914ce...",
    "source_commit_date": "2026-07-16T...",
    "sha256": "sha256:a14b3b...",
    "bytes": 2094,
    "licence": "CC-BY-4.0",
    "attribution": "TYPO3 Documentation Contributors (docs.typo3.org)"
  }
}
```

### Installation & Registrierung

```bash
cd mcp-server
bun install                 # oder: npm install

# Claude Code (stdio) — läuft mit node oder bun:
claude mcp add t3lore -- node /ABSOLUTER/PFAD/mcp-server/server.mjs
```

### Konfiguration (Env)

| Variable | Default | Zweck |
|----------|---------|-------|
| `QMD_COLLECTION`  | `typo3-core-docs` | qmd-Collection |
| `QMD_DATAPACKAGE` | `../typo3-docs-md/datapackage.json` | Provenienzquelle |
| `QMD_BIN`         | `qmd` (aus PATH) | qmd-Binary |

### Voraussetzungen

- `qmd` (indizierte Collection vorhanden — siehe Haupt-README)
- `datapackage.json` erzeugt (`generate-datapackage.py`)
- node ≥ 18 **oder** bun

> Hinweis: `version` filtert die Rangliste nach; bei sehr generischen
> Suchbegriffen kann eine Serie außerhalb der Kandidatenliegen liegen. Für
> präzise Serien-Treffer den Suchbegriff spezifisch halten oder `fast`
> weglassen (Hybrid-Suche mit Expansion rankt breiter).
