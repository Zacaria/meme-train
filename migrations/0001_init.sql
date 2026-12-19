CREATE TABLE batches (
  date TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE items (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL REFERENCES batches(date),
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  caption TEXT NOT NULL,
  source_url TEXT NOT NULL,
  content_type TEXT NOT NULL
);
CREATE INDEX items_date ON items(date, position);

CREATE TABLE judgments (
  item_id TEXT PRIMARY KEY REFERENCES items(id),
  verdict TEXT NOT NULL CHECK (verdict IN ('nope', 'funny', 'funny_postable')),
  comment TEXT NOT NULL DEFAULT '',
  judged_at TEXT NOT NULL
);
CREATE INDEX judgments_judged_at ON judgments(judged_at);
