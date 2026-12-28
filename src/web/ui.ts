export function renderWorkbenchHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Conlang Workbench</title>
<style>
  :root {
    --bg: #f6f7f9;
    --surface: #ffffff;
    --surface-2: #f0f2f5;
    --border: #d9dee7;
    --text: #1c2430;
    --muted: #5f6c80;
    --accent: #2563eb;
    --accent-hover: #1d4ed8;
    --ok: #0f766e;
    --ok-bg: #e6f6f4;
    --warn: #b45309;
    --warn-bg: #fef3c7;
    --danger: #b91c1c;
    --danger-bg: #fee2e2;
    --radius: 8px;
    --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;

    /* Constituent role palette */
    --role-verb-bg: #dbeafe; --role-verb-fg: #1e40af; --role-verb-bd: #93c5fd;
    --role-adv-bg: #ccfbf1;  --role-adv-fg: #115e59;  --role-adv-bd: #5eead4;
    --role-pron-bg: #d1fae5; --role-pron-fg: #065f46; --role-pron-bd: #6ee7b7;
    --role-cop-bg: #ffe4e6;  --role-cop-fg: #9f1239;  --role-cop-bd: #fda4af;
    --role-art-bg: #fef3c7;  --role-art-fg: #92400e;  --role-art-bd: #fcd34d;
    --role-noun-bg: #ede9fe; --role-noun-fg: #5b21b6; --role-noun-bd: #c4b5fd;
    --role-adj-bg: #ffedd5;  --role-adj-fg: #9a3412;  --role-adj-bd: #fdba74;
    --role-prep-bg: #e0f2fe; --role-prep-fg: #075985; --role-prep-bd: #7dd3fc;
    --role-aux-bg: #f1f5f9;  --role-aux-fg: #475569;  --role-aux-bd: #cbd5e1;
    --role-deg-bg: #fae8ff;  --role-deg-fg: #86198f;  --role-deg-bd: #f0abfc;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.45;
  }
  header {
    position: sticky;
    top: 0;
    z-index: 20;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    padding: 12px 20px;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .brand h1 {
    margin: 0;
    font-size: 1.1rem;
    font-weight: 700;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.78rem;
    font-weight: 600;
    padding: 3px 10px;
    border-radius: 999px;
    border: 1px solid transparent;
  }
  .badge.ok { background: var(--ok-bg); color: var(--ok); border-color: #99e2d8; }
  .badge.warn { background: var(--warn-bg); color: var(--warn); border-color: #fcd34d; }
  .badge.danger { background: var(--danger-bg); color: var(--danger); border-color: #fca5a5; }
  .badge.neutral { background: var(--surface-2); color: var(--muted); border-color: var(--border); }
  .header-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  button {
    font: inherit;
    font-size: 0.85rem;
    font-weight: 500;
    padding: 6px 12px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
  }
  button:hover { background: var(--surface-2); }
  button.primary {
    background: var(--accent);
    color: #fff;
    border-color: var(--accent);
  }
  button.primary:hover { background: var(--accent-hover); }
  button.danger {
    color: var(--danger);
    border-color: #f3b5b5;
  }
  button.danger:hover { background: var(--danger-bg); }
  button.small { padding: 3px 8px; font-size: 0.78rem; }
  button:disabled { opacity: 0.55; cursor: not-allowed; }
  nav {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 8px 20px 0;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }
  nav button {
    border: none;
    border-bottom: 2px solid transparent;
    border-radius: 6px 6px 0 0;
    padding: 8px 14px;
    background: transparent;
    color: var(--muted);
  }
  nav button.active {
    color: var(--accent);
    border-bottom-color: var(--accent);
    font-weight: 600;
  }
  main {
    max-width: 1240px;
    margin: 0 auto;
    padding: 20px;
  }
  .panel { display: none; }
  .panel.active { display: block; }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 16px;
    margin-bottom: 16px;
  }
  .card h2 {
    margin: 0 0 12px;
    font-size: 1rem;
  }
  .card h3 {
    margin: 14px 0 8px;
    font-size: 0.9rem;
    color: var(--muted);
  }
  .grid-2 {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: 16px;
  }
  .grid-3 {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 12px;
  }
  .form-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: flex-end;
    margin-bottom: 10px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 120px;
    flex: 1;
  }
  .field.narrow { flex: 0 0 110px; min-width: 90px; }
  .field.check { flex: 0 0 auto; flex-direction: row; align-items: center; gap: 6px; padding-bottom: 6px; }
  label {
    font-size: 0.78rem;
    font-weight: 600;
    color: var(--muted);
  }
  input, select, textarea {
    font: inherit;
    font-size: 0.88rem;
    padding: 6px 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text);
  }
  textarea { font-family: var(--mono); width: 100%; min-height: 70px; resize: vertical; }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.86rem;
  }
  th, td {
    text-align: left;
    padding: 8px 10px;
    border-bottom: 1px solid var(--border);
    vertical-align: top;
  }
  th {
    font-size: 0.76rem;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--muted);
    background: var(--surface-2);
  }
  .mono { font-family: var(--mono); }
  .table-wrap { overflow-x: auto; }
  .output-box {
    margin-top: 10px;
    padding: 10px 12px;
    border-radius: 6px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    font-family: var(--mono);
    font-size: 0.84rem;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .sync-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 4px;
    font-size: 0.78rem;
    color: var(--muted);
  }
  .toast {
    position: fixed;
    right: 20px;
    bottom: 20px;
    z-index: 50;
    padding: 10px 14px;
    border-radius: 8px;
    font-size: 0.85rem;
    font-weight: 500;
    background: var(--text);
    color: #fff;
    box-shadow: 0 8px 24px rgba(0,0,0,0.18);
    display: none;
  }
  .toast.error { background: var(--danger); }
  .toast.ok { background: var(--ok); }
  .token-box {
    display: none;
    align-items: center;
    gap: 6px;
  }
  .token-box.show { display: inline-flex; }
  .token-box input { width: 150px; padding: 4px 8px; font-size: 0.8rem; }
  .muted { color: var(--muted); font-size: 0.84rem; }
  .actions-cell { white-space: nowrap; display: flex; gap: 4px; }
  .sync-chip { font-size: 0.74rem; padding: 2px 7px; border-radius: 999px; background: var(--warn-bg); color: var(--warn); }

  /* Live regex-debugger translation styles */
  .live-input {
    font-size: 1.08rem;
    padding: 10px 12px;
    border: 2px solid var(--border);
    transition: border-color 0.15s;
  }
  .live-input:focus { outline: none; border-color: var(--accent); }
  .preset-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
    align-items: center;
  }
  .preset-btn {
    font-size: 0.78rem;
    padding: 3px 9px;
    border-radius: 999px;
    background: var(--surface-2);
    border: 1px solid var(--border);
    color: var(--text);
  }
  .preset-btn:hover { border-color: var(--accent); color: var(--accent); background: #eff6ff; }

  .headline-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 12px;
    margin-top: 4px;
  }
  .headline-box {
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 10px 14px;
  }
  .headline-box .label {
    font-size: 0.72rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
    margin-bottom: 4px;
  }
  .headline-box .val {
    font-size: 1.25rem;
    font-weight: 700;
    word-break: break-word;
  }
  .headline-box .val.mono { font-family: var(--mono); font-weight: 600; font-size: 1.12rem; }
  .headline-box .val.gloss { font-size: 0.98rem; font-weight: 500; color: #334155; }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 12px 0 6px;
  }
  .layer-card {
    border: 1px solid var(--border);
    border-radius: 8px;
    margin-bottom: 12px;
    overflow: hidden;
    background: var(--surface);
  }
  .layer-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    background: var(--surface-2);
    border-bottom: 1px solid var(--border);
  }
  .layer-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.86rem;
    font-weight: 700;
  }
  .layer-num {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border-radius: 999px;
    background: var(--text);
    color: #fff;
    font-size: 0.74rem;
    font-weight: 700;
  }
  .layer-body { padding: 12px; }

  .token-stream {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: stretch;
  }
  .tok {
    display: inline-flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px 10px;
    border-radius: 7px;
    border: 1.5px solid var(--border);
    cursor: default;
    transition: transform 0.1s, box-shadow 0.12s, opacity 0.12s;
    min-width: 52px;
  }
  .tok .tok-word { font-weight: 700; font-size: 0.96rem; line-height: 1.25; }
  .tok .tok-meta { font-size: 0.68rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; opacity: 0.82; }
  .tok .tok-sub { font-size: 0.7rem; opacity: 0.85; font-family: var(--mono); }
  .tok.dimmed { opacity: 0.35; }
  .tok.highlighted { transform: translateY(-2px); box-shadow: 0 0 0 2.5px #111827, 0 4px 10px rgba(0,0,0,0.12); z-index: 2; }

  .role-verb      { background: var(--role-verb-bg); color: var(--role-verb-fg); border-color: var(--role-verb-bd); }
  .role-adverb    { background: var(--role-adv-bg);  color: var(--role-adv-fg);  border-color: var(--role-adv-bd); }
  .role-pronoun   { background: var(--role-pron-bg); color: var(--role-pron-fg); border-color: var(--role-pron-bd); }
  .role-copula    { background: var(--role-cop-bg);  color: var(--role-cop-fg);  border-color: var(--role-cop-bd); }
  .role-article   { background: var(--role-art-bg);  color: var(--role-art-fg);  border-color: var(--role-art-bd); }
  .role-noun      { background: var(--role-noun-bg); color: var(--role-noun-fg); border-color: var(--role-noun-bd); }
  .role-adjective { background: var(--role-adj-bg);  color: var(--role-adj-fg);  border-color: var(--role-adj-bd); }
  .role-preposition { background: var(--role-prep-bg); color: var(--role-prep-fg); border-color: var(--role-prep-bd); }
  .role-auxiliary { background: var(--role-aux-bg);  color: var(--role-aux-fg);  border-color: var(--role-aux-bd); border-style: dashed; }
  .role-degree    { background: var(--role-deg-bg);  color: var(--role-deg-fg);  border-color: var(--role-deg-bd); }
  .role-other     { background: var(--surface-2);    color: var(--text);         border-color: var(--border); }

  .rule-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.74rem;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 999px;
    background: #eef2ff;
    color: #3730a3;
    border: 1px solid #c7d2fe;
  }
  .rewrite-pill {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 5px 10px;
    border-radius: 6px;
    background: #fdf4ff;
    border: 1px solid #e9d5ff;
    font-size: 0.82rem;
    margin: 0 8px 6px 0;
  }
  .rewrite-pill code { font-family: var(--mono); font-weight: 700; }

  .word-trace-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
    gap: 10px;
  }
  .word-trace-card {
    border: 1.5px solid var(--border);
    border-radius: 8px;
    padding: 9px 11px;
    background: #fcfcfd;
    transition: box-shadow 0.12s, opacity 0.12s;
  }
  .word-trace-card.dimmed { opacity: 0.35; }
  .word-trace-card.highlighted { box-shadow: 0 0 0 2.5px #111827; }
  .word-trace-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;
  }
  .source-tag {
    font-size: 0.68rem;
    font-weight: 700;
    text-transform: uppercase;
    padding: 1px 6px;
    border-radius: 4px;
  }
  .source-manual { background: #dcfce7; color: #166534; }
  .source-grammar { background: #ffe4e6; color: #9f1239; }
  .source-cypher { background: #fef3c7; color: #92400e; }

  /* Inline regex-style character span highlight strip */
  .span-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    align-items: center;
    font-family: var(--mono);
    font-size: 0.94rem;
    padding: 6px 8px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 6px;
  }
  .cspan {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    padding: 2px 5px;
    border-radius: 4px;
    line-height: 1.2;
    font-weight: 700;
  }
  .cspan-match {
    background: #fef08a;
    color: #713f12;
    border: 1px solid #eab308;
  }
  .cspan-affix {
    background: #fbcfe8;
    color: #831843;
    border: 1px solid #ec4899;
  }
  .cspan-regex {
    background: #bfdbfe;
    color: #1e3a8a;
    border: 1px solid #3b82f6;
  }
  .cspan-ortho {
    background: #a7f3d0;
    color: #064e3b;
    border: 1px solid #10b981;
  }
  .cspan-pass {
    background: transparent;
    color: var(--muted);
    border: 1px solid transparent;
    font-weight: 500;
  }
  .cspan .cspan-rule {
    font-size: 0.62rem;
    font-weight: 600;
    opacity: 0.85;
    margin-top: 1px;
  }
</style>
</head>
<body>
<header>
  <div>
    <div class="brand">
      <h1>Conlang Workbench</h1>
      <span id="sync-badge" class="badge neutral">Checking baseline...</span>
      <span id="auth-badge" class="badge neutral" style="display:none"></span>
    </div>
    <div id="sync-details" class="sync-bar"></div>
  </div>
  <div class="header-actions">
    <div id="token-box" class="token-box">
      <input id="token-input" type="password" placeholder="CONLANG_TOKEN" />
      <button id="token-save" class="small">Unlock</button>
    </div>
    <button id="btn-refresh">Refresh</button>
    <button id="btn-reset" class="danger">Reset DB to Seeds</button>
    <button id="btn-persist" class="primary">Persist to Seeds</button>
  </div>
</header>

<nav id="tabs">
  <button data-tab="playground" class="active">Live Translator</button>
  <button data-tab="lexicon">Lexicon</button>
  <button data-tab="ortho">Orthography</button>
  <button data-tab="cypher">Cypher</button>
  <button data-tab="grammar">Grammar</button>
  <button data-tab="corpus">Corpus</button>
  <button data-tab="checks">Checks</button>
</nav>

<main>
  <!-- Live Translator & Playground -->
  <section id="panel-playground" class="panel active">
    <div class="card">
      <div class="form-row" style="align-items:flex-end;">
        <div class="field" style="flex:3; min-width:260px;">
          <label for="live-input">English sentence (translates live with rule-layer trace)</label>
          <input id="live-input" class="live-input" value="Do you want the red ball?" placeholder="Type an English sentence..." />
        </div>
        <div class="field narrow" style="flex:0 0 185px;">
          <label for="live-mood">Mood</label>
          <select id="live-mood" style="padding:9px 8px;">
            <option value="auto">Auto-detect</option>
            <option value="declarative">Declarative (∅)</option>
            <option value="interrogative">Interrogative (eb)</option>
            <option value="subjunctive">Subjunctive (at)</option>
          </select>
        </div>
        <button id="live-run" class="primary" style="padding:9px 16px;">Trace</button>
      </div>
      <div class="preset-row">
        <span class="muted" style="font-size:0.78rem; font-weight:600;">Examples:</span>
        <button type="button" class="preset-btn" data-preset="I want the red ball" data-mood="auto">I want the red ball</button>
        <button type="button" class="preset-btn" data-preset="Do you want the red ball?" data-mood="auto">Do you want the red ball?</button>
        <button type="button" class="preset-btn" data-preset="I want the red ball" data-mood="subjunctive">Subjunctive: I want the red ball</button>
        <button type="button" class="preset-btn" data-preset="I quickly see the more cold moon" data-mood="auto">I quickly see the more cold moon</button>
        <button type="button" class="preset-btn" data-preset="You help the most special friend" data-mood="auto">You help the most special friend</button>
      </div>

      <div id="live-error" class="output-box" style="display:none; color:var(--danger); background:var(--danger-bg);"></div>

      <div class="headline-grid" style="margin-top:14px;">
        <div class="headline-box">
          <div class="label">Gan Surface</div>
          <div id="live-surface" class="val">—</div>
        </div>
        <div class="headline-box">
          <div class="label">Orthography Script</div>
          <div id="live-script" class="val mono">—</div>
        </div>
        <div class="headline-box">
          <div class="label">Interlinear Gloss</div>
          <div id="live-gloss" class="val gloss">—</div>
        </div>
      </div>

      <div class="legend" aria-label="Constituent color legend">
        <span class="badge role-verb">VERB</span>
        <span class="badge role-adverb">ADVERB</span>
        <span class="badge role-pronoun">PRONOUN</span>
        <span class="badge role-copula">COPULA</span>
        <span class="badge role-article">ARTICLE</span>
        <span class="badge role-noun">NOUN</span>
        <span class="badge role-adjective">ADJECTIVE / DEG</span>
        <span class="badge role-preposition">PREP</span>
        <span class="badge role-auxiliary">STRIPPED AUX</span>
      </div>
      <div class="muted" style="font-size:0.76rem; margin-bottom:10px;">Tip: hover any token chip to trace that word across all 5 layers.</div>

      <div id="live-layers"></div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h2>Orthography Encode / Decode</h2>
        <div class="form-row">
          <div class="field">
            <label for="ortho-enc-in">Phonemic text</label>
            <input id="ortho-enc-in" placeholder="suna" value="suna" />
          </div>
          <button id="ortho-enc-btn" class="primary">Encode</button>
        </div>
        <div id="ortho-enc-out" class="output-box">—</div>
        <div class="form-row" style="margin-top:12px;">
          <div class="field">
            <label for="ortho-dec-in">Script text</label>
            <input id="ortho-dec-in" placeholder="sυnα" value="sυnα" />
          </div>
          <button id="ortho-dec-btn">Decode</button>
        </div>
        <div id="ortho-dec-out" class="output-box">—</div>
      </div>

      <div class="card">
        <h2>Cypher Generator Preview</h2>
        <div class="form-row">
          <div class="field">
            <label for="cypher-prev-in">Input gloss / stem</label>
            <input id="cypher-prev-in" placeholder="walking" value="walking" />
          </div>
          <button id="cypher-prev-btn">Generate</button>
        </div>
        <div id="cypher-prev-out" class="output-box">—</div>
      </div>
    </div>
  </section>

  <!-- Lexicon -->
  <section id="panel-lexicon" class="panel">
    <div class="card">
      <h2 id="lex-form-title">Add Lexicon Entry</h2>
      <form id="lex-form">
        <input type="hidden" id="lex-id" />
        <div class="form-row">
          <div class="field">
            <label for="lex-gloss">Gloss</label>
            <input id="lex-gloss" required placeholder="star" />
          </div>
          <div class="field">
            <label for="lex-phonemic">Phonemic</label>
            <input id="lex-phonemic" required placeholder="tala" />
          </div>
          <div class="field">
            <label for="lex-script">Script Override (optional)</label>
            <input id="lex-script" placeholder="(auto from ortho)" />
          </div>
          <div class="field narrow">
            <label for="lex-pos">POS</label>
            <input id="lex-pos" value="noun" />
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="lex-notes">Notes</label>
            <input id="lex-notes" placeholder="Optional notes" />
          </div>
          <div class="field narrow">
            <label for="lex-source">Source</label>
            <input id="lex-source" value="manual" />
          </div>
          <div class="field check">
            <input id="lex-override" type="checkbox" checked />
            <label for="lex-override">Override</label>
          </div>
          <button type="submit" class="primary" id="lex-save">Add Entry</button>
          <button type="button" id="lex-cancel" style="display:none">Cancel</button>
        </div>
      </form>
    </div>

    <div class="card">
      <div class="form-row" style="justify-content: space-between; align-items: center;">
        <h2 style="margin:0;">Lexicon Entries</h2>
        <div style="display:flex; gap:8px;">
          <input id="lex-search" placeholder="Search gloss/phonemic/notes..." />
          <input id="lex-pos-filter" placeholder="Filter POS" style="width:120px;" />
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Gloss</th>
              <th>Phonemic</th>
              <th>Script</th>
              <th>POS</th>
              <th>Source</th>
              <th>Notes</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="lex-tbody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- Orthography -->
  <section id="panel-ortho" class="panel">
    <div class="card">
      <h2 id="ortho-form-title">Add Orthography Rule</h2>
      <form id="ortho-form">
        <input type="hidden" id="ortho-id" />
        <div class="form-row">
          <div class="field">
            <label for="ortho-phon">Phonemic Seq</label>
            <input id="ortho-phon" required placeholder="sh" />
          </div>
          <div class="field">
            <label for="ortho-scr">Script Seq</label>
            <input id="ortho-scr" required placeholder="ʃ" />
          </div>
          <div class="field">
            <label for="ortho-left">Context Left (regex)</label>
            <input id="ortho-left" placeholder="optional" />
          </div>
          <div class="field">
            <label for="ortho-right">Context Right (regex)</label>
            <input id="ortho-right" placeholder="optional" />
          </div>
          <div class="field narrow">
            <label for="ortho-prio">Priority</label>
            <input id="ortho-prio" type="number" value="100" />
          </div>
          <div class="field narrow">
            <label for="ortho-dir">Direction</label>
            <select id="ortho-dir">
              <option value="both">both</option>
              <option value="encode">encode</option>
              <option value="decode">decode</option>
            </select>
          </div>
          <button type="submit" class="primary" id="ortho-save">Add Rule</button>
          <button type="button" id="ortho-cancel" style="display:none">Cancel</button>
        </div>
      </form>
    </div>
    <div class="card">
      <h2>Orthography Rules</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Priority</th>
              <th>Phonemic</th>
              <th>Script</th>
              <th>Left Context</th>
              <th>Right Context</th>
              <th>Direction</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="ortho-tbody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- Cypher -->
  <section id="panel-cypher" class="panel">
    <div class="card">
      <h2 id="cypher-form-title">Add Cypher Rule</h2>
      <form id="cypher-form">
        <input type="hidden" id="cypher-id" />
        <div class="form-row">
          <div class="field narrow">
            <label for="cypher-type">Type</label>
            <select id="cypher-type">
              <option value="char_map">char_map</option>
              <option value="prefix">prefix</option>
              <option value="suffix">suffix</option>
              <option value="sound_change">sound_change</option>
            </select>
          </div>
          <div class="field">
            <label for="cypher-pattern">Pattern</label>
            <input id="cypher-pattern" placeholder="e.g. a (blank for unconditional)" />
          </div>
          <div class="field">
            <label for="cypher-replacement">Replacement</label>
            <input id="cypher-replacement" placeholder="e.g. o" />
          </div>
          <div class="field narrow">
            <label for="cypher-prio">Priority</label>
            <input id="cypher-prio" type="number" value="100" />
          </div>
          <div class="field check">
            <input id="cypher-enabled" type="checkbox" checked />
            <label for="cypher-enabled">Enabled</label>
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="cypher-notes">Notes</label>
            <input id="cypher-notes" placeholder="Optional notes" />
          </div>
          <button type="submit" class="primary" id="cypher-save">Add Rule</button>
          <button type="button" id="cypher-cancel" style="display:none">Cancel</button>
        </div>
      </form>
    </div>
    <div class="card">
      <h2>Cypher Rules</h2>
      <p class="muted" style="margin-top:0;">Equal-priority <code>char_map</code> rules apply simultaneously in a single pass. <code>prefix</code>/<code>suffix</code> rules match their pattern on the word edge.</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Priority</th>
              <th>Type</th>
              <th>Pattern</th>
              <th>Replacement</th>
              <th>Enabled</th>
              <th>Notes</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="cypher-tbody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- Grammar -->
  <section id="panel-grammar" class="panel">
    <div class="card">
      <h2>Grammar Specification</h2>
      <p class="muted">Edits save directly to SQLite (<code>grammar_spec</code>) and immediately affect the Live Translator. Use <strong>Persist to Seeds</strong> to write back to <code>data/seed/grammar.seed.json</code>.</p>
      <div class="form-row">
        <div class="field">
          <label for="gram-order">Word Order (comma-separated)</label>
          <input id="gram-order" placeholder="verb, subject, object" />
        </div>
        <div class="field">
          <label for="gram-slots">Affix Slots (comma-separated)</label>
          <input id="gram-slots" placeholder="prefix, stem, suffix" />
        </div>
      </div>

      <h3>Modifiers</h3>
      <div class="grid-2">
        <div class="field">
          <label for="gram-adv-pos">Adverb Position</label>
          <select id="gram-adv-pos">
            <option value="after_verb">after_verb</option>
            <option value="before_verb">before_verb</option>
            <option value="clause_final">clause_final</option>
          </select>
        </div>
        <div class="field">
          <label for="gram-adj-pos">Adjective Position</label>
          <select id="gram-adj-pos">
            <option value="after_noun">after_noun</option>
            <option value="before_noun">before_noun</option>
          </select>
        </div>
      </div>

      <h3>Articles</h3>
      <div class="grid-3">
        <div class="field">
          <label for="gram-art-def">Definite Article ("the")</label>
          <input id="gram-art-def" placeholder="se (blank to omit)" />
        </div>
        <div class="field">
          <label for="gram-art-indef">Indefinite Article ("a/an")</label>
          <input id="gram-art-indef" placeholder="(blank to omit)" />
        </div>
        <div class="field">
          <label for="gram-art-pos">Article Position</label>
          <select id="gram-art-pos">
            <option value="before_noun">before_noun</option>
            <option value="after_noun">after_noun</option>
          </select>
        </div>
      </div>

      <h3>Mood Copulas</h3>
      <div class="grid-3">
        <div class="field">
          <label for="gram-cop-pos">Copula Position</label>
          <select id="gram-cop-pos">
            <option value="after_subject">after_subject</option>
            <option value="clause_initial">clause_initial</option>
            <option value="clause_final">clause_final</option>
          </select>
        </div>
        <div class="field">
          <label for="gram-cop-decl">Declarative (blank = omitted)</label>
          <input id="gram-cop-decl" placeholder="(omitted)" />
        </div>
        <div class="field">
          <label for="gram-cop-int">Interrogative</label>
          <input id="gram-cop-int" placeholder="eb" />
        </div>
        <div class="field">
          <label for="gram-cop-subj">Subjunctive</label>
          <input id="gram-cop-subj" placeholder="at" />
        </div>
      </div>

      <h3>Degree Prefixes</h3>
      <div class="grid-2">
        <div class="field">
          <label for="gram-deg-comp">Comparative Prefix ("more")</label>
          <input id="gram-deg-comp" placeholder="tso-" />
        </div>
        <div class="field">
          <label for="gram-deg-sup">Superlative Prefix ("most")</label>
          <input id="gram-deg-sup" placeholder="tsola-" />
        </div>
      </div>

      <div class="field" style="margin:14px 0 10px;">
        <label for="gram-agreement">Agreement Rules (JSON array of <code>{"feature": "...", "targets": ["..."]}</code>)</label>
        <textarea id="gram-agreement" rows="4"></textarea>
      </div>
      <button id="gram-save" class="primary">Save Grammar</button>
    </div>
  </section>

  <!-- Corpus -->
  <section id="panel-corpus" class="panel">
    <div class="card">
      <h2 id="corpus-form-title">Add Corpus Entry</h2>
      <form id="corpus-form">
        <input type="hidden" id="corpus-id" />
        <div class="form-row">
          <div class="field">
            <label for="corpus-en">English</label>
            <input id="corpus-en" required placeholder="the sun sees the moon" />
          </div>
          <div class="field">
            <label for="corpus-phon">Phonemic</label>
            <input id="corpus-phon" placeholder="suna mira luna" />
          </div>
          <div class="field">
            <label for="corpus-script">Raw Script</label>
            <input id="corpus-script" placeholder="optional" />
          </div>
          <div class="field">
            <label for="corpus-gloss">Interlinear Gloss</label>
            <input id="corpus-gloss" placeholder="sun see moon" />
          </div>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="corpus-reason">Review Reason (optional)</label>
            <input id="corpus-reason" placeholder="optional" />
          </div>
          <div class="field check">
            <input id="corpus-review" type="checkbox" />
            <label for="corpus-review">Needs Review</label>
          </div>
          <button type="submit" class="primary" id="corpus-save">Add Entry</button>
          <button type="button" id="corpus-cancel" style="display:none">Cancel</button>
        </div>
      </form>
    </div>
    <div class="card">
      <h2>Corpus Entries</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>English</th>
              <th>Phonemic</th>
              <th>Raw Script</th>
              <th>Interlinear Gloss</th>
              <th>Review</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="corpus-tbody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <!-- Checks -->
  <section id="panel-checks" class="panel">
    <div class="card">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <h2 style="margin:0;">Consistency Checks</h2>
        <button id="checks-refresh">Run Checks</button>
      </div>
      <p id="checks-summary" class="muted" style="margin-top:8px;">—</p>
      <h3>Round-Trip Issues</h3>
      <div id="checks-roundtrip" class="output-box">None</div>
      <h3>Homograph Collisions</h3>
      <div id="checks-collisions" class="output-box">None</div>
      <h3>Corpus Items Needing Review</h3>
      <div id="checks-corpus" class="output-box">None</div>
    </div>
  </section>
</main>

<div id="toast" class="toast"></div>

<script>
(() => {
  const TOKEN_KEY = 'conlang_workbench_token';
  const state = {
    meta: { authRequired: false, authenticated: true },
    lexicon: [],
    orthoRules: [],
    cypherRules: [],
    corpus: [],
    grammar: { wordOrder: [], affixSlots: [], agreementRules: [] },
    sync: null
  };

  const $ = id => document.getElementById(id);
  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, String(v));
    }
    for (const child of children) {
      if (child != null) node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  let toastTimer;
  function toast(msg, kind = 'ok') {
    const t = $('toast');
    t.textContent = msg;
    t.className = 'toast ' + kind;
    t.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.style.display = 'none'; }, 3200);
  }

  function getToken() { return localStorage.getItem(TOKEN_KEY) || ''; }
  function authHeaders() {
    const t = getToken();
    return t ? { 'X-Conlang-Token': t } : {};
  }

  async function api(path, options = {}) {
    const headers = Object.assign(
      { 'Content-Type': 'application/json' },
      authHeaders(),
      options.headers || {}
    );
    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.error || ('Request failed: ' + res.status);
      throw new Error(msg);
    }
    return data;
  }

  function roleClass(role) {
    const allowed = new Set(['verb', 'adverb', 'pronoun', 'copula', 'article', 'noun', 'adjective', 'preposition', 'auxiliary', 'degree']);
    return 'role-' + (allowed.has(role) ? role : 'other');
  }

  function bindCrossLayerHover(root) {
    const items = root.querySelectorAll('[data-token-id]');
    items.forEach(item => {
      item.addEventListener('mouseenter', () => {
        const id = item.getAttribute('data-token-id');
        items.forEach(other => {
          if (other.getAttribute('data-token-id') === id) {
            other.classList.add('highlighted');
            other.classList.remove('dimmed');
          } else {
            other.classList.add('dimmed');
            other.classList.remove('highlighted');
          }
        });
      });
      item.addEventListener('mouseleave', () => {
        items.forEach(other => other.classList.remove('highlighted', 'dimmed'));
      });
    });
  }

  function renderCharSpan(inText, outText, cls, ruleLabel) {
    const children = [el('span', { text: inText || '∅' })];
    if (ruleLabel) children.push(el('span', { class: 'cspan-rule', text: ruleLabel }));
    const node = el('span', { class: 'cspan ' + cls }, children);
    if (outText && ruleLabel) node.title = inText + ' → ' + outText + ' (' + ruleLabel + ')';
    return node;
  }

  function renderLiveTranslation(res) {
    $('live-error').style.display = 'none';
    $('live-surface').textContent = res.surface || '—';
    $('live-script').textContent = res.script || '—';
    $('live-gloss').textContent = res.interlinearGloss || '—';

    const container = $('live-layers');
    container.innerHTML = '';

    // Layer 1: Input Parse & Mood
    const moodBadgeClass = res.mood === 'interrogative' ? 'warn' : res.mood === 'subjunctive' ? 'danger' : 'ok';
    const l1Tokens = el('div', { class: 'token-stream' }, res.layer1.tokens.map(t =>
      el('div', {
        class: 'tok ' + roleClass(t.pos),
        'data-token-id': t.id,
        title: t.lexiconHit ? ('Lexicon hit (' + t.lexiconPos + ')') : ('Inferred POS: ' + t.pos)
      }, [
        el('span', { class: 'tok-word', text: t.raw }),
        el('span', { class: 'tok-meta', text: t.pos + (t.lexiconHit ? ' · lex' : ' · inf') })
      ])
    ));
    container.appendChild(el('div', { class: 'layer-card' }, [
      el('div', { class: 'layer-head' }, [
        el('div', { class: 'layer-title' }, [el('span', { class: 'layer-num', text: '1' }), 'Input Parse & Mood Detection']),
        el('span', { class: 'badge ' + moodBadgeClass, text: 'Mood: ' + res.mood.toUpperCase() + ' — ' + res.moodReason })
      ]),
      el('div', { class: 'layer-body' }, [res.layer1.tokens.length ? l1Tokens : el('span', { class: 'muted', text: 'Type words above to begin tracing.' })])
    ]));

    // Layer 2: Morphology & Degree Rewrites
    const l2Body = [];
    if (res.layer2.events.length) {
      l2Body.push(el('div', { style: 'margin-bottom:8px;' }, res.layer2.events.map(ev =>
        el('span', { class: 'rewrite-pill', title: ev.description }, [
          el('code', { text: ev.before }),
          el('span', { text: '⇒' }),
          el('code', { text: ev.after }),
          el('span', { class: 'muted', style: 'font-size:0.74rem;', text: '(' + ev.rule + ')' })
        ])
      )));
    } else {
      l2Body.push(el('div', { class: 'muted', text: 'No morphological rewrites triggered for this sentence.', style: 'font-size:0.82rem;margin-bottom:6px;' }));
    }
    l2Body.push(el('div', { class: 'token-stream' }, res.layer2.tokens.map(t =>
      el('div', { class: 'tok ' + roleClass(t.pos), 'data-token-id': t.id }, [
        el('span', { class: 'tok-word', text: t.degreePrefix ? (t.degreePrefix + t.raw) : t.raw }),
        el('span', { class: 'tok-meta', text: t.degree ? t.degree : t.pos })
      ])
    )));
    container.appendChild(el('div', { class: 'layer-card' }, [
      el('div', { class: 'layer-head' }, [
        el('div', { class: 'layer-title' }, [el('span', { class: 'layer-num', text: '2' }), 'Morphology & Degree Rewrites']),
        el('span', { class: 'muted', style: 'font-size:0.76rem;', text: res.layer2.events.length + ' rewrite(s)' })
      ]),
      el('div', { class: 'layer-body' }, l2Body)
    ]));

    // Layer 3: Syntactic Reordering
    const l3Rules = el('div', { style: 'display:flex;flex-wrap:wrap;gap:5px;' }, res.layer3.activeRules.map(r =>
      el('span', { class: 'rule-chip', text: r })
    ));
    const l3Tokens = el('div', { class: 'token-stream' }, res.layer3.tokens.map(t =>
      el('div', { class: 'tok ' + roleClass(t.pos), 'data-token-id': t.id, title: t.ruleNote || t.slot || '' }, [
        el('span', { class: 'tok-word', text: t.pos === 'article' || t.pos === 'copula' ? t.lookupGloss : (t.degreePrefix ? t.degreePrefix + t.raw : t.raw) }),
        el('span', { class: 'tok-meta', text: t.slot || t.pos }),
        t.ruleNote ? el('span', { class: 'tok-sub', text: t.ruleNote }) : null
      ])
    ));
    container.appendChild(el('div', { class: 'layer-card' }, [
      el('div', { class: 'layer-head' }, [
        el('div', { class: 'layer-title' }, [el('span', { class: 'layer-num', text: '3' }), 'Syntactic Reordering']),
        l3Rules
      ]),
      el('div', { class: 'layer-body' }, [l3Tokens])
    ]));

    // Layer 4: Lexical & Cypher Character Trace
    const l4Cards = el('div', { class: 'word-trace-grid' }, res.layer4.tokens.map(tok => {
      const top = el('div', { class: 'word-trace-top' }, [
        el('span', { class: 'badge ' + roleClass(tok.role), text: tok.slot, style: 'padding:1px 7px;font-size:0.7rem;' }),
        el('span', { class: 'source-tag source-' + tok.source, text: tok.source })
      ]);
      const bodyNodes = [];
      if (tok.source === 'cypher' && tok.cypherTrace && tok.cypherTrace.tiers.length) {
        bodyNodes.push(el('div', { class: 'muted', style: 'font-size:0.74rem;margin-bottom:4px;', text: tok.baseInput + ' → ' + tok.phonemic }));
        tok.cypherTrace.tiers.forEach((tier, tierIdx) => {
          const stripChildren = [];
          if (tierIdx === 0 && tok.degreePrefix) {
            stripChildren.push(renderCharSpan(tok.degreePrefix, tok.degreePrefix, 'cspan-affix', 'deg'));
          }
          for (const s of tier.spans) {
            if (s.rule) {
              const cls = s.rule.ruleType === 'prefix' || s.rule.ruleType === 'suffix' ? 'cspan-affix' : 'cspan-match';
              const lbl = s.rule.ruleType === 'suffix' ? 'suf→' + s.outputText : s.rule.ruleType === 'prefix' ? 'pre→' + s.outputText : '→' + s.outputText;
              stripChildren.push(renderCharSpan(s.inputText, s.outputText, cls, lbl));
            } else {
              stripChildren.push(renderCharSpan(s.inputText, s.outputText, 'cspan-pass', ''));
            }
          }
          if (tok.cypherTrace.tiers.length > 1) {
            bodyNodes.push(el('div', { class: 'muted', style: 'font-size:0.68rem;margin:3px 0 2px;', text: 'Tier p' + tier.priority + ': ' + tier.input + ' → ' + tier.output }));
          }
          bodyNodes.push(el('div', { class: 'span-strip', style: tierIdx > 0 ? 'margin-top:2px;' : '' }, stripChildren));
          for (const sc of tier.soundChanges) {
            const scSpans = sc.spans.map(s => s.rule
              ? renderCharSpan(s.inputText, s.outputText, 'cspan-regex', '/' + sc.rule.pattern + '/→' + s.outputText)
              : renderCharSpan(s.inputText, s.outputText, 'cspan-pass', '')
            );
            bodyNodes.push(el('div', { class: 'span-strip', style: 'margin-top:4px;' }, scSpans));
          }
        });
      } else {
        bodyNodes.push(el('div', { class: 'mono', style: 'font-size:0.95rem;font-weight:700;' }, [
          (tok.displayGloss || tok.gloss) + ' → ' + tok.phonemic
        ]));
        if (tok.degreePrefix) {
          bodyNodes.push(el('div', { class: 'span-strip', style: 'margin-top:4px;' }, [
            renderCharSpan(tok.degreePrefix, tok.degreePrefix, 'cspan-affix', 'degree'),
            renderCharSpan(tok.basePhonemic, tok.basePhonemic, 'cspan-pass', 'lexicon')
          ]));
        }
      }
      return el('div', { class: 'word-trace-card', 'data-token-id': tok.tokenId }, [top, ...bodyNodes]);
    }));
    container.appendChild(el('div', { class: 'layer-card' }, [
      el('div', { class: 'layer-head' }, [
        el('div', { class: 'layer-title' }, [el('span', { class: 'layer-num', text: '4' }), 'Lexical & Cypher Resolution Trace']),
        el('span', { class: 'muted', style: 'font-size:0.76rem;', text: 'Yellow = simultaneous char_map · Pink = affix · Blue = sound_change' })
      ]),
      el('div', { class: 'layer-body' }, [l4Cards])
    ]));

    // Layer 5: Orthography Span Trace
    const orthoSpans = el('div', { class: 'span-strip' }, res.layer5.spans.map(s => {
      if (s.rule) {
        return renderCharSpan(s.phonemicText, s.scriptText, 'cspan-ortho', '→' + s.scriptText);
      }
      return renderCharSpan(s.phonemicText === ' ' ? '␣' : s.phonemicText, s.scriptText, 'cspan-pass', '');
    }));
    const l5Body = [orthoSpans];
    if (res.layer5.warnings.length) {
      l5Body.push(el('div', { class: 'muted', style: 'color:var(--warn);margin-top:6px;font-size:0.8rem;', text: res.layer5.warnings.join(' ') }));
    }
    container.appendChild(el('div', { class: 'layer-card' }, [
      el('div', { class: 'layer-head' }, [
        el('div', { class: 'layer-title' }, [el('span', { class: 'layer-num', text: '5' }), 'Orthography Character Trace']),
        el('span', { class: 'muted', style: 'font-size:0.76rem;', text: 'Green = ortho_rules match' })
      ]),
      el('div', { class: 'layer-body' }, l5Body)
    ]));

    bindCrossLayerHover(container);
  }

  let liveTimer;
  async function runLiveTranslation() {
    const text = $('live-input').value;
    const mood = $('live-mood').value;
    try {
      const res = await api('/api/translate/live', {
        method: 'POST',
        body: JSON.stringify({ text, mood })
      });
      renderLiveTranslation(res);
    } catch (err) {
      $('live-error').textContent = err.message;
      $('live-error').style.display = 'block';
    }
  }
  function scheduleLiveTranslation() {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => { runLiveTranslation(); }, 120);
  }

  function renderAuth() {
    const badge = $('auth-badge');
    const box = $('token-box');
    if (!state.meta.authRequired) {
      badge.style.display = 'none';
      box.classList.remove('show');
      return;
    }
    badge.style.display = 'inline-flex';
    box.classList.add('show');
    if (state.meta.authenticated) {
      badge.className = 'badge ok';
      badge.textContent = 'Unlocked';
    } else {
      badge.className = 'badge warn';
      badge.textContent = 'Read-only (token required)';
    }
  }

  function renderSync() {
    const s = state.sync;
    const badge = $('sync-badge');
    const details = $('sync-details');
    details.innerHTML = '';
    if (!s) return;
    if (s.inSync) {
      badge.className = 'badge ok';
      badge.textContent = 'Baseline in sync';
      details.textContent = 'SQLite matches data/seed/*.seed.json across all 5 domains.';
      return;
    }
    badge.className = 'badge warn';
    badge.textContent = 'Unsaved baseline changes';
    const labels = {
      lexicon: 'Lexicon',
      orthoRules: 'Orthography',
      cypherRules: 'Cypher',
      grammar: 'Grammar',
      corpus: 'Corpus'
    };
    for (const [key, label] of Object.entries(labels)) {
      const d = s.domains[key];
      if (!d || d.inSync) continue;
      const text = key === 'grammar'
        ? label + ': modified'
        : label + ': +' + d.added + ' / -' + d.removed;
      details.appendChild(el('span', { class: 'sync-chip', text }));
    }
  }

  function renderLexicon() {
    const tbody = $('lex-tbody');
    tbody.innerHTML = '';
    for (const row of state.lexicon) {
      const scriptText = row.scriptForm ?? row.computedScript ?? '';
      const warns = (row.orthoWarnings || []);
      const scriptCell = el('td', { class: 'mono' }, [
        scriptText,
        row.scriptForm ? el('span', { class: 'badge neutral', text: 'override', style: 'margin-left:6px;font-size:0.7rem;padding:1px 6px;' }) : null,
        warns.length ? el('div', { class: 'muted', text: warns.join(' '), style: 'color:#b45309;font-size:0.74rem;' }) : null
      ]);
      tbody.appendChild(el('tr', {}, [
        el('td', { text: row.gloss }),
        el('td', { class: 'mono', text: row.phonemic }),
        scriptCell,
        el('td', { text: row.pos }),
        el('td', { text: row.source + (row.isOverride ? '' : ' (base)') }),
        el('td', { text: row.notes || '' }),
        el('td', { class: 'actions-cell' }, [
          el('button', { class: 'small', text: 'Edit', onclick: () => editLex(row) }),
          el('button', { class: 'small danger', text: 'Delete', onclick: () => delLex(row.id) })
        ])
      ]));
    }
  }

  function renderOrtho() {
    const tbody = $('ortho-tbody');
    tbody.innerHTML = '';
    for (const r of state.orthoRules) {
      tbody.appendChild(el('tr', {}, [
        el('td', { class: 'mono', text: String(r.priority) }),
        el('td', { class: 'mono', text: r.phonemicSeq }),
        el('td', { class: 'mono', text: r.scriptSeq }),
        el('td', { class: 'mono', text: r.contextLeft || '' }),
        el('td', { class: 'mono', text: r.contextRight || '' }),
        el('td', { text: r.direction }),
        el('td', { class: 'actions-cell' }, [
          el('button', { class: 'small', text: 'Edit', onclick: () => editOrtho(r) }),
          el('button', { class: 'small danger', text: 'Delete', onclick: () => delOrtho(r.id) })
        ])
      ]));
    }
  }

  function renderCypher() {
    const tbody = $('cypher-tbody');
    tbody.innerHTML = '';
    for (const r of state.cypherRules) {
      tbody.appendChild(el('tr', {}, [
        el('td', { class: 'mono', text: String(r.priority) }),
        el('td', { class: 'mono', text: r.ruleType }),
        el('td', { class: 'mono', text: r.pattern }),
        el('td', { class: 'mono', text: r.replacement }),
        el('td', { text: r.enabled ? 'yes' : 'no' }),
        el('td', { text: r.notes || '' }),
        el('td', { class: 'actions-cell' }, [
          el('button', { class: 'small', text: 'Edit', onclick: () => editCypher(r) }),
          el('button', { class: 'small danger', text: 'Delete', onclick: () => delCypher(r.id) })
        ])
      ]));
    }
  }

  function renderGrammar() {
    const g = state.grammar || {};
    $('gram-order').value = (g.wordOrder || []).join(', ');
    $('gram-slots').value = (g.affixSlots || []).join(', ');
    $('gram-adv-pos').value = g.modifiers?.adverbPosition || 'after_verb';
    $('gram-adj-pos').value = g.modifiers?.adjectivePosition || 'after_noun';
    $('gram-art-def').value = g.articles?.definite ?? '';
    $('gram-art-indef').value = g.articles?.indefinite ?? '';
    $('gram-art-pos').value = g.articles?.position || 'before_noun';
    $('gram-cop-pos').value = g.moodCopulas?.position || 'after_subject';
    $('gram-cop-decl').value = g.moodCopulas?.declarative ?? '';
    $('gram-cop-int').value = g.moodCopulas?.interrogative ?? '';
    $('gram-cop-subj').value = g.moodCopulas?.subjunctive ?? '';
    $('gram-deg-comp').value = g.degree?.comparativePrefix ?? 'tso-';
    $('gram-deg-sup').value = g.degree?.superlativePrefix ?? 'tsola-';
    $('gram-agreement').value = JSON.stringify(g.agreementRules || [], null, 2);
  }

  function renderCorpus() {
    const tbody = $('corpus-tbody');
    tbody.innerHTML = '';
    for (const c of state.corpus) {
      const reviewCell = c.needsReview
        ? el('td', {}, [el('span', { class: 'badge warn', text: c.reviewReason || 'Needs review' })])
        : el('td', { class: 'muted', text: 'ok' });
      tbody.appendChild(el('tr', {}, [
        el('td', { text: c.english }),
        el('td', { class: 'mono', text: c.phonemic || '' }),
        el('td', { class: 'mono', text: c.rawScript || '' }),
        el('td', { class: 'mono', text: c.interlinearGloss || '' }),
        reviewCell,
        el('td', { class: 'actions-cell' }, [
          el('button', { class: 'small', text: 'Edit', onclick: () => editCorpus(c) }),
          el('button', { class: 'small danger', text: 'Delete', onclick: () => delCorpus(c.id) })
        ])
      ]));
    }
  }

  async function loadLexicon() {
    const params = new URLSearchParams();
    const q = $('lex-search').value.trim();
    const p = $('lex-pos-filter').value.trim();
    if (q) params.set('search', q);
    if (p) params.set('pos', p);
    const qs = params.toString();
    state.lexicon = await api('/api/lexicon' + (qs ? '?' + qs : ''));
    renderLexicon();
  }

  async function loadSync() {
    state.sync = await api('/api/seeds/status');
    renderSync();
  }

  async function loadChecks() {
    const report = await api('/api/check');
    $('checks-summary').textContent =
      'Checked ' + report.checkedCount + ' lexicon entries — ' +
      report.roundTripIssues.length + ' round-trip issue(s), ' +
      report.collisions.length + ' collision(s).';
    $('checks-roundtrip').textContent = report.roundTripIssues.length
      ? report.roundTripIssues.map(i => i.gloss + ' (' + i.phonemic + '): ' + i.script + ' -> ' + (i.decoded.join(', ') || '(none)')).join('\\n')
      : 'None';
    $('checks-collisions').textContent = report.collisions.length
      ? report.collisions.map(c => c.script + ' -> ' + c.phonemes.join(', ')).join('\\n')
      : 'None';
    const flagged = state.corpus.filter(c => c.needsReview);
    $('checks-corpus').textContent = flagged.length
      ? flagged.map(c => '#' + c.id + ' ' + c.english + ': ' + (c.reviewReason || 'flagged')).join('\\n')
      : 'None';
  }

  async function refreshAll() {
    try {
      const [meta, sync, ortho, cypher, grammar, corpus] = await Promise.all([
        api('/api/meta'),
        api('/api/seeds/status'),
        api('/api/ortho-rules'),
        api('/api/cypher-rules'),
        api('/api/grammar'),
        api('/api/corpus')
      ]);
      state.meta = meta;
      state.sync = sync;
      state.orthoRules = ortho;
      state.cypherRules = cypher;
      state.grammar = grammar;
      state.corpus = corpus;
      renderAuth();
      renderSync();
      renderOrtho();
      renderCypher();
      renderGrammar();
      renderCorpus();
      await loadLexicon();
      await loadChecks();
      await runLiveTranslation();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  // Tabs
  $('tabs').addEventListener('click', e => {
    const btn = e.target.closest('button[data-tab]');
    if (!btn) return;
    document.querySelectorAll('#tabs button').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    $('panel-' + btn.dataset.tab).classList.add('active');
    if (btn.dataset.tab === 'checks') loadChecks().catch(err => toast(err.message, 'error'));
  });

  // Token unlock
  $('token-input').value = getToken();
  $('token-save').addEventListener('click', async () => {
    localStorage.setItem(TOKEN_KEY, $('token-input').value.trim());
    state.meta = await api('/api/meta');
    renderAuth();
    toast(state.meta.authenticated ? 'Token accepted' : 'Invalid token', state.meta.authenticated ? 'ok' : 'error');
  });

  // Global actions
  $('btn-refresh').addEventListener('click', () => refreshAll().then(() => toast('Refreshed')));
  $('btn-persist').addEventListener('click', async () => {
    try {
      const res = await api('/api/seeds/persist', { method: 'POST', body: '{}' });
      state.sync = res.status;
      renderSync();
      toast('Persisted baseline to ' + res.files.length + ' seed files');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  $('btn-reset').addEventListener('click', async () => {
    if (!confirm('Reset the SQLite database to data/seed/*.seed.json? Unpersisted DB edits will be lost.')) return;
    try {
      await api('/api/seeds/reset', { method: 'POST', body: '{}' });
      await refreshAll();
      toast('Database reset to seed baseline');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Live translator wiring
  $('live-input').addEventListener('input', scheduleLiveTranslation);
  $('live-mood').addEventListener('change', () => runLiveTranslation());
  $('live-run').addEventListener('click', () => runLiveTranslation());
  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      $('live-input').value = btn.getAttribute('data-preset') || '';
      $('live-mood').value = btn.getAttribute('data-mood') || 'auto';
      runLiveTranslation();
    });
  });

  // Ortho & Cypher playgrounds
  $('ortho-enc-btn').addEventListener('click', async () => {
    try {
      const res = await api('/api/ortho/encode', { method: 'POST', body: JSON.stringify({ text: $('ortho-enc-in').value }) });
      $('ortho-enc-out').textContent = JSON.stringify(res, null, 2);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  $('ortho-dec-btn').addEventListener('click', async () => {
    try {
      const res = await api('/api/ortho/decode', { method: 'POST', body: JSON.stringify({ text: $('ortho-dec-in').value }) });
      $('ortho-dec-out').textContent = JSON.stringify(res, null, 2);
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  $('cypher-prev-btn').addEventListener('click', async () => {
    try {
      const res = await api('/api/cypher/preview', { method: 'POST', body: JSON.stringify({ input: $('cypher-prev-in').value }) });
      $('cypher-prev-out').textContent = res.output;
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // Lexicon CRUD
  function resetLexForm() {
    $('lex-id').value = '';
    $('lex-gloss').value = '';
    $('lex-phonemic').value = '';
    $('lex-script').value = '';
    $('lex-pos').value = 'noun';
    $('lex-notes').value = '';
    $('lex-source').value = 'manual';
    $('lex-override').checked = true;
    $('lex-form-title').textContent = 'Add Lexicon Entry';
    $('lex-save').textContent = 'Add Entry';
    $('lex-cancel').style.display = 'none';
  }
  function editLex(row) {
    $('lex-id').value = String(row.id);
    $('lex-gloss').value = row.gloss;
    $('lex-phonemic').value = row.phonemic;
    $('lex-script').value = row.scriptForm || '';
    $('lex-pos').value = row.pos;
    $('lex-notes').value = row.notes || '';
    $('lex-source').value = row.source;
    $('lex-override').checked = row.isOverride;
    $('lex-form-title').textContent = 'Edit Lexicon Entry #' + row.id;
    $('lex-save').textContent = 'Update Entry';
    $('lex-cancel').style.display = 'inline-block';
  }
  async function delLex(id) {
    if (!confirm('Delete lexicon entry #' + id + '?')) return;
    try {
      await api('/api/lexicon/' + id, { method: 'DELETE' });
      await loadLexicon();
      await loadSync();
      await runLiveTranslation();
      toast('Deleted lexicon entry');
    } catch (err) { toast(err.message, 'error'); }
  }
  $('lex-cancel').addEventListener('click', resetLexForm);
  $('lex-search').addEventListener('input', () => loadLexicon().catch(() => {}));
  $('lex-pos-filter').addEventListener('input', () => loadLexicon().catch(() => {}));
  $('lex-form').addEventListener('submit', async e => {
    e.preventDefault();
    const id = $('lex-id').value;
    const body = {
      gloss: $('lex-gloss').value.trim(),
      phonemic: $('lex-phonemic').value.trim(),
      scriptForm: $('lex-script').value.trim() || null,
      pos: $('lex-pos').value.trim() || 'unknown',
      notes: $('lex-notes').value.trim() || null,
      source: $('lex-source').value.trim() || 'manual',
      isOverride: $('lex-override').checked
    };
    try {
      await api(id ? '/api/lexicon/' + id : '/api/lexicon', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
      resetLexForm();
      await loadLexicon();
      await loadSync();
      await runLiveTranslation();
      toast(id ? 'Updated lexicon entry' : 'Added lexicon entry');
    } catch (err) { toast(err.message, 'error'); }
  });

  // Ortho CRUD
  function resetOrthoForm() {
    $('ortho-id').value = '';
    $('ortho-phon').value = '';
    $('ortho-scr').value = '';
    $('ortho-left').value = '';
    $('ortho-right').value = '';
    $('ortho-prio').value = '100';
    $('ortho-dir').value = 'both';
    $('ortho-form-title').textContent = 'Add Orthography Rule';
    $('ortho-save').textContent = 'Add Rule';
    $('ortho-cancel').style.display = 'none';
  }
  function editOrtho(r) {
    $('ortho-id').value = String(r.id);
    $('ortho-phon').value = r.phonemicSeq;
    $('ortho-scr').value = r.scriptSeq;
    $('ortho-left').value = r.contextLeft || '';
    $('ortho-right').value = r.contextRight || '';
    $('ortho-prio').value = String(r.priority);
    $('ortho-dir').value = r.direction;
    $('ortho-form-title').textContent = 'Edit Orthography Rule #' + r.id;
    $('ortho-save').textContent = 'Update Rule';
    $('ortho-cancel').style.display = 'inline-block';
  }
  async function delOrtho(id) {
    if (!confirm('Delete orthography rule #' + id + '?')) return;
    try {
      await api('/api/ortho-rules/' + id, { method: 'DELETE' });
      state.orthoRules = await api('/api/ortho-rules');
      renderOrtho();
      await loadLexicon();
      await loadSync();
      await runLiveTranslation();
      toast('Deleted orthography rule');
    } catch (err) { toast(err.message, 'error'); }
  }
  $('ortho-cancel').addEventListener('click', resetOrthoForm);
  $('ortho-form').addEventListener('submit', async e => {
    e.preventDefault();
    const id = $('ortho-id').value;
    const body = {
      phonemicSeq: $('ortho-phon').value,
      scriptSeq: $('ortho-scr').value,
      contextLeft: $('ortho-left').value || null,
      contextRight: $('ortho-right').value || null,
      priority: Number($('ortho-prio').value || 100),
      direction: $('ortho-dir').value
    };
    try {
      await api(id ? '/api/ortho-rules/' + id : '/api/ortho-rules', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
      resetOrthoForm();
      state.orthoRules = await api('/api/ortho-rules');
      renderOrtho();
      await loadLexicon();
      await loadSync();
      await runLiveTranslation();
      toast(id ? 'Updated orthography rule' : 'Added orthography rule');
    } catch (err) { toast(err.message, 'error'); }
  });

  // Cypher CRUD
  function resetCypherForm() {
    $('cypher-id').value = '';
    $('cypher-type').value = 'char_map';
    $('cypher-pattern').value = '';
    $('cypher-replacement').value = '';
    $('cypher-prio').value = '100';
    $('cypher-enabled').checked = true;
    $('cypher-notes').value = '';
    $('cypher-form-title').textContent = 'Add Cypher Rule';
    $('cypher-save').textContent = 'Add Rule';
    $('cypher-cancel').style.display = 'none';
  }
  function editCypher(r) {
    $('cypher-id').value = String(r.id);
    $('cypher-type').value = r.ruleType;
    $('cypher-pattern').value = r.pattern;
    $('cypher-replacement').value = r.replacement;
    $('cypher-prio').value = String(r.priority);
    $('cypher-enabled').checked = r.enabled;
    $('cypher-notes').value = r.notes || '';
    $('cypher-form-title').textContent = 'Edit Cypher Rule #' + r.id;
    $('cypher-save').textContent = 'Update Rule';
    $('cypher-cancel').style.display = 'inline-block';
  }
  async function delCypher(id) {
    if (!confirm('Delete cypher rule #' + id + '?')) return;
    try {
      await api('/api/cypher-rules/' + id, { method: 'DELETE' });
      state.cypherRules = await api('/api/cypher-rules');
      renderCypher();
      await loadSync();
      await runLiveTranslation();
      toast('Deleted cypher rule');
    } catch (err) { toast(err.message, 'error'); }
  }
  $('cypher-cancel').addEventListener('click', resetCypherForm);
  $('cypher-form').addEventListener('submit', async e => {
    e.preventDefault();
    const id = $('cypher-id').value;
    const body = {
      ruleType: $('cypher-type').value,
      pattern: $('cypher-pattern').value,
      replacement: $('cypher-replacement').value,
      priority: Number($('cypher-prio').value || 100),
      enabled: $('cypher-enabled').checked,
      notes: $('cypher-notes').value.trim() || null
    };
    try {
      await api(id ? '/api/cypher-rules/' + id : '/api/cypher-rules', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
      resetCypherForm();
      state.cypherRules = await api('/api/cypher-rules');
      renderCypher();
      await loadSync();
      await runLiveTranslation();
      toast(id ? 'Updated cypher rule' : 'Added cypher rule');
    } catch (err) { toast(err.message, 'error'); }
  });

  // Grammar
  $('gram-save').addEventListener('click', async () => {
    try {
      const splitList = v => v.split(',').map(s => s.trim()).filter(Boolean);
      const nullable = v => { const t = v.trim(); return t.length ? t : null; };
      const agreementRules = JSON.parse($('gram-agreement').value || '[]');
      const body = {
        wordOrder: splitList($('gram-order').value),
        affixSlots: splitList($('gram-slots').value),
        agreementRules,
        modifiers: {
          adverbPosition: $('gram-adv-pos').value,
          adjectivePosition: $('gram-adj-pos').value
        },
        articles: {
          definite: nullable($('gram-art-def').value),
          indefinite: nullable($('gram-art-indef').value),
          position: $('gram-art-pos').value
        },
        moodCopulas: {
          position: $('gram-cop-pos').value,
          declarative: nullable($('gram-cop-decl').value),
          interrogative: nullable($('gram-cop-int').value),
          subjunctive: nullable($('gram-cop-subj').value)
        },
        degree: {
          comparativePrefix: $('gram-deg-comp').value,
          superlativePrefix: $('gram-deg-sup').value
        }
      };
      state.grammar = await api('/api/grammar', { method: 'PUT', body: JSON.stringify(body) });
      renderGrammar();
      await loadSync();
      await runLiveTranslation();
      toast('Saved grammar specification');
    } catch (err) { toast(err.message, 'error'); }
  });

  // Corpus CRUD
  function resetCorpusForm() {
    $('corpus-id').value = '';
    $('corpus-en').value = '';
    $('corpus-phon').value = '';
    $('corpus-script').value = '';
    $('corpus-gloss').value = '';
    $('corpus-reason').value = '';
    $('corpus-review').checked = false;
    $('corpus-form-title').textContent = 'Add Corpus Entry';
    $('corpus-save').textContent = 'Add Entry';
    $('corpus-cancel').style.display = 'none';
  }
  function editCorpus(c) {
    $('corpus-id').value = String(c.id);
    $('corpus-en').value = c.english;
    $('corpus-phon').value = c.phonemic || '';
    $('corpus-script').value = c.rawScript || '';
    $('corpus-gloss').value = c.interlinearGloss || '';
    $('corpus-reason').value = c.reviewReason || '';
    $('corpus-review').checked = c.needsReview;
    $('corpus-form-title').textContent = 'Edit Corpus Entry #' + c.id;
    $('corpus-save').textContent = 'Update Entry';
    $('corpus-cancel').style.display = 'inline-block';
  }
  async function delCorpus(id) {
    if (!confirm('Delete corpus entry #' + id + '?')) return;
    try {
      await api('/api/corpus/' + id, { method: 'DELETE' });
      state.corpus = await api('/api/corpus');
      renderCorpus();
      await loadSync();
      toast('Deleted corpus entry');
    } catch (err) { toast(err.message, 'error'); }
  }
  $('corpus-cancel').addEventListener('click', resetCorpusForm);
  $('corpus-form').addEventListener('submit', async e => {
    e.preventDefault();
    const id = $('corpus-id').value;
    const body = {
      english: $('corpus-en').value.trim(),
      phonemic: $('corpus-phon').value.trim() || null,
      rawScript: $('corpus-script').value.trim() || null,
      interlinearGloss: $('corpus-gloss').value.trim() || null,
      reviewReason: $('corpus-reason').value.trim() || null,
      needsReview: $('corpus-review').checked
    };
    try {
      await api(id ? '/api/corpus/' + id : '/api/corpus', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
      resetCorpusForm();
      state.corpus = await api('/api/corpus');
      renderCorpus();
      await loadSync();
      toast(id ? 'Updated corpus entry' : 'Added corpus entry');
    } catch (err) { toast(err.message, 'error'); }
  });

  $('checks-refresh').addEventListener('click', () => loadChecks().then(() => toast('Checks updated')).catch(err => toast(err.message, 'error')));

  refreshAll();
})();
</script>
</body>
</html>`;
}
