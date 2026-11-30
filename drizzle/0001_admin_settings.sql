CREATE TABLE app_settings (
  setting_key TEXT PRIMARY KEY NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1))
);
