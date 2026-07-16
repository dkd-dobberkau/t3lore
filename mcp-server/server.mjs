#!/usr/bin/env node
/**
 * t3lore MCP-Server
 *
 * Exponiert eine Suche über die konvertierte TYPO3-Core-Doku und liefert
 * pro Treffer die PROVENIENZ mit: Version/Serie, Quell-Commit, sha256 und
 * Lizenz -- verknüpft aus dem datapackage.json. Das ist der eigentliche
 * Mehrwert gegenüber `qmd mcp`: Fundstelle *und* nachweisbare Herkunft in
 * einer Antwort.
 *
 * Die "kleine Suche" selbst läuft über die qmd-CLI (dasselbe Binary, das
 * den Index gebaut hat -> kein Versions-/Schema-Risiko). Der Server ist
 * ein dünner Wrapper, der das JSON von `qmd query --json` mit der
 * Integritäts-/Provenienzschicht joint.
 *
 * Konfiguration via Env:
 *   QMD_COLLECTION    Collection-Name (Default: typo3-core-docs)
 *   QMD_DATAPACKAGE   Pfad zu datapackage.json
 *                     (Default: ../typo3-docs-md/datapackage.json relativ zu dieser Datei)
 *   QMD_BIN           qmd-Binary (Default: qmd aus PATH)
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));

const COLLECTION = process.env.QMD_COLLECTION || "typo3-core-docs";
const QMD_BIN = process.env.QMD_BIN || "qmd";
const DATAPACKAGE =
  process.env.QMD_DATAPACKAGE ||
  resolve(HERE, "..", "typo3-docs-md", "datapackage.json");

/**
 * Normalisiert einen datapackage-Pfad auf die qmd-Form: lowercase und
 * Punkt->Bindestrich in allen Segmenten, aber die .md-Endung bleibt.
 * So wird "Changelog/9.0/Breaking-X.md" -> "changelog/9-0/breaking-x.md",
 * exakt wie qmd die file-URI führt.
 */
function qmdKey(path) {
  const lower = path.toLowerCase();
  if (lower.endsWith(".md")) {
    return lower.slice(0, -3).replaceAll(".", "-") + ".md";
  }
  return lower.replaceAll(".", "-");
}

/** Serie/Version aus einem Changelog-Pfad ableiten, z.B. changelog/14-2 -> "14.2". */
function seriesFromPath(relpath) {
  const m = relpath.match(/(?:^|\/)changelog\/(\d+)(?:-(\d+))?(?:-x)?(?:\/|$)/);
  if (!m) return null;
  return m[2] ? `${m[1]}.${m[2]}` : m[1];
}

// --- Provenienzschicht aus datapackage.json laden -------------------------
let pkg;
try {
  pkg = JSON.parse(readFileSync(DATAPACKAGE, "utf-8"));
} catch (err) {
  console.error(
    `[t3lore-mcp] datapackage.json nicht lesbar (${DATAPACKAGE}): ${err.message}\n` +
      `Setze QMD_DATAPACKAGE oder erzeuge es via generate-datapackage.py.`,
  );
  process.exit(1);
}

const GLOBAL_PROV = {
  source_commit: pkg.custom?.source_commit ?? "unknown",
  source_commit_date: pkg.custom?.source_commit_date ?? "unknown",
  licence: pkg.licenses?.[0]?.name ?? "unknown",
  package_version: pkg.version ?? "unknown",
};

// Lookup: normalisierter Pfad -> { hash, bytes, path }
const RESOURCE_BY_KEY = new Map();
for (const r of pkg.resources ?? []) {
  RESOURCE_BY_KEY.set(qmdKey(r.path), r);
}
console.error(
  `[t3lore-mcp] ${RESOURCE_BY_KEY.size} Ressourcen aus datapackage.json geladen ` +
    `(commit ${GLOBAL_PROV.source_commit.slice(0, 12)}, ${GLOBAL_PROV.licence}).`,
);

// --- qmd-Suche + Provenienz-Join -----------------------------------------
async function searchWithProvenance({ query, version, limit, fast }) {
  const sub = fast ? "search" : "query";
  // Bei gesetztem Version-Filter mehr Kandidaten von qmd holen, damit das
  // nachgelagerte Filtern auf die Serie genug Material hat (sonst sieht es
  // nur die Top-N der Gesamtrangliste). Ohne Filter reicht limit direkt.
  const n = version ? Math.max(60, limit * 8) : Math.max(limit, 8);
  const args = [sub, query, "-c", COLLECTION, "-n", String(n), "--json"];
  const { stdout } = await execFileAsync(QMD_BIN, args, {
    maxBuffer: 32 * 1024 * 1024,
  });

  let hits = JSON.parse(stdout || "[]");
  if (!Array.isArray(hits)) hits = hits.results ?? [];

  const results = [];
  for (const h of hits) {
    // file: "qmd://<collection>/<relpath>" -> relpath (bereits normalisiert)
    const relpath = String(h.file || "").replace(/^qmd:\/\/[^/]+\//, "");
    const series = seriesFromPath(relpath);

    if (version) {
      const v = version.toLowerCase().replaceAll(".", "-");
      const ok =
        relpath.startsWith(`changelog/${v}/`) ||
        relpath.startsWith(`changelog/${v}-`);
      if (!ok) continue;
    }

    const resource = RESOURCE_BY_KEY.get(relpath) || null;
    results.push({
      title: h.title ?? null,
      score: h.score ?? null,
      path: relpath,
      excerpt: (h.snippet ?? "").trim() || null,
      provenance: {
        series,
        source_commit: GLOBAL_PROV.source_commit,
        source_commit_date: GLOBAL_PROV.source_commit_date,
        sha256: resource ? resource.hash : null,
        bytes: resource ? resource.bytes : null,
        licence: GLOBAL_PROV.licence,
        // Attribution gemäß CC BY 4.0: TYPO3-Contributors, docs.typo3.org
        attribution: "TYPO3 Documentation Contributors (docs.typo3.org)",
      },
    });
    if (results.length >= limit) break;
  }
  return results;
}

// --- MCP-Server -----------------------------------------------------------
const server = new McpServer({ name: "t3lore", version: "0.1.0" });

server.registerTool(
  "search_typo3_docs",
  {
    title: "TYPO3-Core-Doku durchsuchen (mit Provenienz)",
    description:
      "Durchsucht die konvertierte TYPO3-Core-Dokumentation (Changelog + API) " +
      "per Hybrid-Suche und liefert je Treffer die Herkunft: Serie/Version, " +
      "Quell-Commit, sha256-Hash und Lizenz (CC BY 4.0). Für Deprecations, " +
      "Breaking Changes, Features und API-Fragen zu TYPO3.",
    inputSchema: {
      query: z.string().describe("Suchbegriff / Frage, z.B. 'deprecation ContentObjectRenderer'"),
      version: z
        .string()
        .optional()
        .describe("Auf eine Changelog-Serie einschränken, z.B. '15' oder '14.2'"),
      limit: z.number().int().min(1).max(25).optional().describe("Max. Treffer (Default 8)"),
      fast: z
        .boolean()
        .optional()
        .describe("true = reine BM25-Suche (schnell, ohne LLM-Expansion/Reranking)"),
    },
  },
  async ({ query, version, limit = 8, fast = false }) => {
    try {
      const results = await searchWithProvenance({ query, version, limit, fast });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                query,
                collection: COLLECTION,
                count: results.length,
                package_version: GLOBAL_PROV.package_version,
                results,
              },
              null,
              2,
            ),
          },
        ],
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: `Suche fehlgeschlagen: ${err.message}` }],
      };
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("[t3lore-mcp] bereit (stdio).");
