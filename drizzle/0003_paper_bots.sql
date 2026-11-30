CREATE TABLE paper_bots (
  user_id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  pair TEXT NOT NULL,
  buy_at REAL NOT NULL,
  sell_at REAL NOT NULL,
  budget REAL NOT NULL,
  units REAL NOT NULL DEFAULT 0,
  entry_cost REAL NOT NULL DEFAULT 0,
  realized REAL NOT NULL DEFAULT 0,
  cycles INTEGER NOT NULL DEFAULT 0,
  last_price REAL,
  note TEXT NOT NULL DEFAULT '',
  checked_at TEXT
);
CREATE INDEX paper_bots_due ON paper_bots(enabled, checked_at);
