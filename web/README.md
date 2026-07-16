# t3lore Web-UI

Kleines, dependency-freies Web-Interface zur qmd-Suche über die
TYPO3-Core-Doku — jeder Treffer mit Provenienz (Serie · Commit · sha256 ·
Lizenz). Nutzt dieselbe Such-/Join-Logik wie der MCP-Server
(`../mcp-server/qmd-search.mjs`), keine zweite Wahrheit.

## Start

```bash
node web/serve.mjs        # oder: bun web/serve.mjs
# -> http://localhost:7373
```

Keine Installation nötig — nur node-Builtins. Voraussetzung: indizierte
qmd-Collection (siehe Haupt-README) und `datapackage.json`.

## Konfiguration (Env)

| Variable | Default | Zweck |
|----------|---------|-------|
| `PORT`            | `7373` | HTTP-Port |
| `QMD_COLLECTION`  | `typo3-core-docs` | qmd-Collection |
| `QMD_DATAPACKAGE` | `../typo3-docs-md/datapackage.json` | Provenienzquelle |
| `QMD_BIN`         | `qmd` (aus PATH) | qmd-Binary |

## Endpunkte

| Route | Zweck |
|-------|-------|
| `GET /` | Suchseite (HTML) |
| `GET /api/meta` | Collection-Info (Version, Ressourcenzahl) |
| `GET /api/search?q=&version=&limit=&fast=` | Ergebnisse als JSON (mit Provenienz) |

Query-Parameter: `q` (Pflicht), `version` (z.B. `15` oder `14.2`),
`limit` (1–25, Default 8), `fast=1` (BM25 statt Hybrid).
