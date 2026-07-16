#!/usr/bin/env node
/**
 * t3lore Web-UI
 *
 * Kleines, dependency-freies Web-Interface zur qmd-Suche über die
 * TYPO3-Core-Doku -- mit Provenienz pro Treffer. Nutzt dieselbe Such-/
 * Join-Logik wie der MCP-Server (../mcp-server/qmd-search.mjs), damit es
 * keine zweite Wahrheit gibt.
 *
 * Start:   node web/serve.mjs      (oder: bun web/serve.mjs)
 * Env:     PORT (Default 7373), zusätzlich QMD_* siehe qmd-search.mjs
 *
 * Endpunkte:
 *   GET /                       Suchseite (HTML)
 *   GET /api/search?q=&version=&limit=&fast=   Ergebnisse als JSON
 */
import { createServer } from "node:http";
import {
  COLLECTION,
  loadProvenance,
  searchWithProvenance,
} from "../mcp-server/qmd-search.mjs";

const PORT = Number(process.env.PORT) || 7373;

let prov;
try {
  prov = loadProvenance();
} catch (err) {
  console.error(`[t3lore-web] ${err.message}`);
  process.exit(1);
}

const PAGE = /* html */ `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>t3lore — TYPO3-Doku-Suche</title>
<style>
  :root { color-scheme: light dark; --fg:#1a1a1a; --muted:#666; --bg:#fff;
    --card:#f6f6f7; --border:#e2e2e4; --accent:#ff8700; --link:#0b66c3; }
  @media (prefers-color-scheme: dark) {
    :root { --fg:#e8e8e8; --muted:#9a9a9a; --bg:#16171a; --card:#212327;
      --border:#33353a; --link:#5aa9ff; } }
  * { box-sizing: border-box; }
  body { margin:0; font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;
    color:var(--fg); background:var(--bg); }
  header { padding:24px 20px 8px; max-width:820px; margin:0 auto; }
  h1 { font-size:20px; margin:0 0 2px; }
  h1 span { color:var(--accent); }
  .sub { color:var(--muted); font-size:13px; margin:0 0 16px; }
  form { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
  input[type=search] { flex:1 1 260px; padding:10px 12px; font-size:15px;
    border:1px solid var(--border); border-radius:8px; background:var(--bg); color:var(--fg); }
  input[type=text] { width:90px; padding:10px 12px; border:1px solid var(--border);
    border-radius:8px; background:var(--bg); color:var(--fg); }
  label.chk { display:flex; align-items:center; gap:6px; color:var(--muted); font-size:13px; }
  button { padding:10px 18px; font-size:15px; border:0; border-radius:8px;
    background:var(--accent); color:#111; font-weight:600; cursor:pointer; }
  button:disabled { opacity:.5; cursor:default; }
  main { max-width:820px; margin:0 auto; padding:12px 20px 60px; }
  .meta { color:var(--muted); font-size:13px; margin:12px 0; }
  .hit { background:var(--card); border:1px solid var(--border); border-radius:10px;
    padding:14px 16px; margin:10px 0; }
  .hit h2 { font-size:16px; margin:0 0 4px; }
  .hit .path { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12px;
    color:var(--muted); word-break:break-all; }
  .hit .excerpt { white-space:pre-wrap; font-size:13px; margin:8px 0; color:var(--fg); }
  .prov { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
  .tag { font-size:11px; padding:2px 8px; border-radius:20px; border:1px solid var(--border);
    color:var(--muted); font-family:ui-monospace,monospace; }
  .tag.series { color:var(--accent); border-color:var(--accent); }
  .score { float:right; font-size:12px; color:var(--muted); }
  .empty { color:var(--muted); padding:24px 0; }
  a { color:var(--link); }
</style>
</head>
<body>
<header>
  <h1>t3<span>lore</span> — TYPO3-Doku-Suche</h1>
  <p class="sub">Hybrid-Suche über <code id="coll"></code> · jeder Treffer mit Provenienz (Commit · sha256 · Lizenz)</p>
  <form id="f">
    <input type="search" id="q" name="q" placeholder="z.B. deprecation ContentObjectRenderer" autofocus>
    <input type="text" id="version" name="version" placeholder="Version">
    <label class="chk"><input type="checkbox" id="fast"> BM25 (schnell)</label>
    <button id="go" type="submit">Suchen</button>
  </form>
</header>
<main>
  <div class="meta" id="meta"></div>
  <div id="results"></div>
</main>
<script>
  const coll = document.getElementById('coll');
  const f = document.getElementById('f'), go = document.getElementById('go');
  const metaEl = document.getElementById('meta'), resEl = document.getElementById('results');
  fetch('/api/meta').then(r=>r.json()).then(m=>{ coll.textContent = m.collection; });

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = document.getElementById('q').value.trim();
    if (!q) return;
    const version = document.getElementById('version').value.trim();
    const fast = document.getElementById('fast').checked;
    go.disabled = true; metaEl.textContent = 'Suche…'; resEl.innerHTML = '';
    try {
      const u = new URL('/api/search', location.origin);
      u.searchParams.set('q', q);
      if (version) u.searchParams.set('version', version);
      if (fast) u.searchParams.set('fast', '1');
      const t0 = performance.now();
      const r = await fetch(u);
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || r.statusText);
      const ms = Math.round(performance.now() - t0);
      metaEl.textContent = data.count + ' Treffer · ' + ms + ' ms · Paket-Version ' + data.package_version;
      render(data.results);
    } catch (err) {
      metaEl.textContent = ''; resEl.innerHTML = '';
      const d = document.createElement('div'); d.className = 'empty';
      d.textContent = 'Fehler: ' + err.message; resEl.appendChild(d);
    } finally { go.disabled = false; }
  });

  function tag(cls, text) {
    const s = document.createElement('span'); s.className = 'tag ' + cls; s.textContent = text; return s;
  }
  function render(results) {
    resEl.innerHTML = '';
    if (!results.length) {
      const d = document.createElement('div'); d.className = 'empty';
      d.textContent = 'Keine Treffer.'; resEl.appendChild(d); return;
    }
    for (const r of results) {
      const card = document.createElement('div'); card.className = 'hit';
      const score = document.createElement('span'); score.className = 'score';
      score.textContent = r.score != null ? Math.round(r.score * 100) + '%' : '';
      const h = document.createElement('h2'); h.textContent = r.title || r.path;
      const path = document.createElement('div'); path.className = 'path'; path.textContent = r.path;
      card.append(score, h, path);
      if (r.excerpt) { const ex = document.createElement('div'); ex.className = 'excerpt'; ex.textContent = r.excerpt; card.append(ex); }
      const p = r.provenance, prov = document.createElement('div'); prov.className = 'prov';
      if (p.series) prov.append(tag('series', 'v' + p.series));
      prov.append(tag('', 'commit ' + (p.source_commit||'').slice(0,12)));
      if (p.sha256) prov.append(tag('', p.sha256.slice(0, 17) + '…'));
      prov.append(tag('', p.licence));
      card.append(prov);
      resEl.append(card);
    }
  }
</script>
</body>
</html>`;

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
  });
  res.end(body);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === "/" || url.pathname === "/index.html") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(PAGE);
    return;
  }

  if (url.pathname === "/api/meta") {
    sendJson(res, 200, {
      collection: COLLECTION,
      package_version: prov.global.package_version,
      resources: prov.byKey.size,
    });
    return;
  }

  if (url.pathname === "/api/search") {
    const query = (url.searchParams.get("q") || "").trim();
    if (!query) return sendJson(res, 400, { error: "Parameter 'q' fehlt." });
    const version = url.searchParams.get("version") || undefined;
    const fast = ["1", "true", "yes"].includes(url.searchParams.get("fast") || "");
    let limit = parseInt(url.searchParams.get("limit") || "8", 10);
    if (!Number.isFinite(limit)) limit = 8;
    limit = Math.min(25, Math.max(1, limit));
    try {
      const results = await searchWithProvenance(prov, { query, version, limit, fast });
      sendJson(res, 200, {
        query,
        collection: COLLECTION,
        count: results.length,
        package_version: prov.global.package_version,
        results,
      });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
    return;
  }

  sendJson(res, 404, { error: "not found" });
});

server.listen(PORT, () => {
  console.error(
    `[t3lore-web] http://localhost:${PORT}  ` +
      `(Collection ${COLLECTION}, ${prov.byKey.size} Ressourcen, ` +
      `commit ${prov.global.source_commit.slice(0, 12)})`,
  );
});
