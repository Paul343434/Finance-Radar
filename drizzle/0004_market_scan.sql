CREATE TABLE market_scan (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  checked_at TEXT NOT NULL,
  payload TEXT NOT NULL
);
