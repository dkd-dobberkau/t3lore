/**
 * Gemeinsame Such- + Provenienz-Logik für t3lore.
 *
 * Dependency-frei (nur node-Builtins) -- damit sowohl der MCP-Server
 * (server.mjs) als auch das Web-UI (../web/serve.mjs) dieselbe Suche und
 * denselben Provenienz-Join nutzen, ohne den qmd-Aufruf zu duplizieren.
 *
 * Die "kleine Suche" läuft über die qmd-CLI (dasselbe Binary, das den
 * Index gebaut hat -> kein Versions-/Schema-Risiko). Jeder Treffer wird
 * mit der Integritäts-/Provenienzschicht aus datapackage.json verknüpft.
 *
 * Env-Konfiguration:
 *   QMD_COLLECTION    Default: typo3-core-docs
 *   QMD_DATAPACKAGE   Default: ../typo3-docs-md/datapackage.json (relativ zu dieser Datei)
 *   QMD_BIN           Default: qmd (aus PATH)
 */
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));

export const COLLECTION = process.env.QMD_COLLECTION || "typo3-core-docs";
export const QMD_BIN = process.env.QMD_BIN || "qmd";
export const DATAPACKAGE =
  process.env.QMD_DATAPACKAGE ||
  resolve(HERE, "..", "typo3-docs-md", "datapackage.json");

/**
 * Normalisiert einen datapackage-Pfad auf die qmd-Form: lowercase und
 * Punkt->Bindestrich in allen Segmenten, aber die .md-Endung bleibt.
 * "Changelog/9.0/Breaking-X.md" -> "changelog/9-0/breaking-x.md".
 */
export function qmdKey(path) {
  const lower = path.toLowerCase();
  if (lower.endsWith(".md")) {
    return lower.slice(0, -3).replaceAll(".", "-") + ".md";
  }
  return lower.replaceAll(".", "-");
}

/** Serie/Version aus einem Changelog-Pfad ableiten, z.B. changelog/14-2 -> "14.2". */
export function seriesFromPath(relpath) {
  const m = relpath.match(/(?:^|\/)changelog\/(\d+)(?:-(\d+))?(?:-x)?(?:\/|$)/);
  if (!m) return null;
  return m[2] ? `${m[1]}.${m[2]}` : m[1];
}

/**
 * Lädt die Provenienzschicht aus datapackage.json.
 * Wirft mit klarer Meldung, wenn die Datei fehlt/kaputt ist.
 * @returns {{ global: object, byKey: Map<string, object> }}
 */
export function loadProvenance(datapackagePath = DATAPACKAGE) {
  let pkg;
  try {
    pkg = JSON.parse(readFileSync(datapackagePath, "utf-8"));
  } catch (err) {
    throw new Error(
      `datapackage.json nicht lesbar (${datapackagePath}): ${err.message}. ` +
        `Setze QMD_DATAPACKAGE oder erzeuge es via generate-datapackage.py.`,
    );
  }
  const global = {
    source_commit: pkg.custom?.source_commit ?? "unknown",
    source_commit_date: pkg.custom?.source_commit_date ?? "unknown",
    licence: pkg.licenses?.[0]?.name ?? "unknown",
    package_version: pkg.version ?? "unknown",
  };
  const byKey = new Map();
  for (const r of pkg.resources ?? []) {
    byKey.set(qmdKey(r.path), r);
  }
  return { global, byKey };
}

/**
 * Führt die qmd-Suche aus und joint jeden Treffer mit der Provenienz.
 * @param {{global:object, byKey:Map}} prov  Ergebnis von loadProvenance()
 * @param {{query:string, version?:string, limit?:number, fast?:boolean}} opts
 * @returns {Promise<object[]>}
 */
export async function searchWithProvenance(prov, { query, version, limit = 8, fast = false }) {
  const sub = fast ? "search" : "query";
  // Bei gesetztem Version-Filter mehr Kandidaten holen, damit das
  // nachgelagerte Filtern auf die Serie genug Material hat.
  const n = version ? Math.max(60, limit * 8) : Math.max(limit, 8);
  const args = [sub, query, "-c", COLLECTION, "-n", String(n), "--json"];
  const { stdout } = await execFileAsync(QMD_BIN, args, {
    maxBuffer: 32 * 1024 * 1024,
  });

  let hits = JSON.parse(stdout || "[]");
  if (!Array.isArray(hits)) hits = hits.results ?? [];

  const results = [];
  for (const h of hits) {
    const relpath = String(h.file || "").replace(/^qmd:\/\/[^/]+\//, "");
    const series = seriesFromPath(relpath);

    if (version) {
      const v = version.toLowerCase().replaceAll(".", "-");
      const ok =
        relpath.startsWith(`changelog/${v}/`) ||
        relpath.startsWith(`changelog/${v}-`);
      if (!ok) continue;
    }

    const resource = prov.byKey.get(relpath) || null;
    results.push({
      title: h.title ?? null,
      score: h.score ?? null,
      path: relpath,
      excerpt: (h.snippet ?? "").trim() || null,
      provenance: {
        series,
        source_commit: prov.global.source_commit,
        source_commit_date: prov.global.source_commit_date,
        sha256: resource ? resource.hash : null,
        bytes: resource ? resource.bytes : null,
        licence: prov.global.licence,
        attribution: "TYPO3 Documentation Contributors (docs.typo3.org)",
      },
    });
    if (results.length >= limit) break;
  }
  return results;
}
