CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
INSERT INTO settings (key, value) VALUES
  ('quick_comments', '["Trop 9GAG pour LinkedIn","Déjà vu","Pas compris"]');

ALTER TABLE judgments ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
