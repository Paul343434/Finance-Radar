CREATE TABLE account_profiles (
  user_id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL,
  preferences TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
