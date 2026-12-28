PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS lexicon (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gloss TEXT NOT NULL,
  phonemic TEXT NOT NULL,
  script_form TEXT,
  pos TEXT NOT NULL DEFAULT 'unknown',
  is_override INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL DEFAULT 'manual',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_lexicon_gloss ON lexicon(gloss);
CREATE INDEX IF NOT EXISTS idx_lexicon_phonemic ON lexicon(phonemic);

CREATE TABLE IF NOT EXISTS cypher_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_type TEXT NOT NULL,
  pattern TEXT NOT NULL,
  replacement TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  enabled INTEGER NOT NULL DEFAULT 1,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS ortho_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phonemic_seq TEXT NOT NULL,
  script_seq TEXT NOT NULL,
  context_left TEXT,
  context_right TEXT,
  priority INTEGER NOT NULL DEFAULT 100,
  direction TEXT NOT NULL DEFAULT 'both',
  glyph_url TEXT
);

CREATE TABLE IF NOT EXISTS corpus (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  raw_script TEXT,
  phonemic TEXT,
  interlinear_gloss TEXT,
  english TEXT NOT NULL,
  needs_review INTEGER NOT NULL DEFAULT 0,
  review_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS grammar_spec (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  spec_json TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
