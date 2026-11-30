CREATE TABLE account_signins (
  user_id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);
CREATE INDEX account_signins_recent ON account_signins(last_seen DESC, user_id);
