import type { DatabaseSync } from 'node:sqlite'

// Append only. Each entry moves the schema up one version; never edit one that has shipped.
export const MIGRATIONS: string[] = [
  `
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  CREATE TABLE window_bounds (
    display_key TEXT NOT NULL,
    window_id TEXT NOT NULL,
    bounds TEXT NOT NULL,
    full_screen INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (display_key, window_id)
  );

  CREATE TABLE custom_themes (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    tokens TEXT NOT NULL
  );

  CREATE TABLE command_history (
    id INTEGER PRIMARY KEY,
    text TEXT NOT NULL,
    ran_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  CREATE TABLE symbols (
    symbol TEXT PRIMARY KEY,
    name TEXT,
    exchange TEXT,
    type TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE daily_bars (
    symbol TEXT NOT NULL,
    date TEXT NOT NULL,
    open REAL NOT NULL,
    high REAL NOT NULL,
    low REAL NOT NULL,
    close REAL NOT NULL,
    volume REAL NOT NULL,
    PRIMARY KEY (symbol, date)
  ) WITHOUT ROWID;

  CREATE TABLE fetch_log (
    source TEXT NOT NULL,
    key TEXT NOT NULL,
    fetched_at TEXT NOT NULL,
    PRIMARY KEY (source, key)
  );
  `,
  // Alert rules and the log of their firings. Times are milliseconds since the epoch, as in
  // AlertRule and AlertFiring. The log has no foreign key: it keeps the firings of rules deleted
  // since.
  `
  CREATE TABLE alert_rules (
    id TEXT PRIMARY KEY,
    symbol TEXT NOT NULL,
    condition TEXT NOT NULL CHECK (condition IN ('above', 'below')),
    level REAL NOT NULL CHECK (level > 0),
    price TEXT NOT NULL CHECK (price IN ('last', 'mid')),
    once INTEGER NOT NULL,
    active INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    note TEXT
  );

  CREATE TABLE alert_log (
    id INTEGER PRIMARY KEY,
    rule_id TEXT NOT NULL,
    symbol TEXT NOT NULL,
    condition TEXT NOT NULL,
    level REAL NOT NULL,
    price REAL NOT NULL,
    fired_at INTEGER NOT NULL
  );
  `,
  // The Library's macros and templates, and the research conversations. Times are milliseconds
  // since the epoch. An item's body is its kind's fields as JSON (steps and parameters, a chart,
  // or a module and layout); a message's blocks are ResearchBlock[] as JSON. session_id is the
  // Agent SDK session a conversation continues, when it has one.
  `
  CREATE TABLE library_items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('macro', 'chart', 'layout')),
    description TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE research_conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    session_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE research_messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL REFERENCES research_conversations (id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    blocks TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX research_messages_by_conversation ON research_messages (conversation_id, created_at);
  `
]

export function migrate(db: DatabaseSync): number {
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as {
    user_version: number
  }
  if (current > MIGRATIONS.length) {
    throw new Error(
      `The database is from a newer version of Alyson (schema ${current}, this version knows ${MIGRATIONS.length})`
    )
  }
  for (let version = current; version < MIGRATIONS.length; version++) {
    db.exec('BEGIN')
    try {
      db.exec(MIGRATIONS[version])
      db.exec(`PRAGMA user_version = ${version + 1}`)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  return MIGRATIONS.length
}
