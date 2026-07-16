#!/usr/bin/env node
/**
 * t3lore MCP-Server
 *
 * Exponiert eine Suche über die konvertierte TYPO3-Core-Doku und liefert
 * pro Treffer die PROVENIENZ mit: Version/Serie, Quell-Commit, sha256 und
 * Lizenz -- verknüpft aus dem datapackage.json. Fundstelle *und*
 * nachweisbare Herkunft in einer Antwort.
 *
 * Such-/Join-Logik in qmd-search.mjs (geteilt mit dem Web-UI).
 * Konfiguration via Env: QMD_COLLECTION, QMD_DATAPACKAGE, QMD_BIN.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  COLLECTION,
  loadProvenance,
  searchWithProvenance,
} from "./qmd-search.mjs";

let prov;
try {
  prov = loadProvenance();
} catch (err) {
  console.error(`[t3lore-mcp] ${err.message}`);
  process.exit(1);
}
console.error(
  `[t3lore-mcp] ${prov.byKey.size} Ressourcen geladen ` +
    `(commit ${prov.global.source_commit.slice(0, 12)}, ${prov.global.licence}).`,
);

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
      const results = await searchWithProvenance(prov, { query, version, limit, fast });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                query,
                collection: COLLECTION,
                count: results.length,
                package_version: prov.global.package_version,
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
