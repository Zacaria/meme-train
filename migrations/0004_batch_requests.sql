PRAGMA defer_foreign_keys = true;

CREATE TABLE batch_requests (
  id TEXT PRIMARY KEY,
  theme TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','fulfilled')),
  requested_at TEXT NOT NULL,
  fulfilled_at TEXT,
  batch_id TEXT,
  webhook TEXT
);
CREATE INDEX batch_requests_status_requested_at ON batch_requests(status, requested_at);

CREATE TABLE batches_new (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  request_id TEXT UNIQUE REFERENCES batch_requests(id),
  created_at TEXT NOT NULL
);
INSERT INTO batches_new (id, date, request_id, created_at)
SELECT date, date, NULL, created_at FROM batches;

CREATE TABLE items_new (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES batches_new(id),
  position INTEGER NOT NULL,
  title TEXT NOT NULL,
  caption TEXT NOT NULL,
  source_url TEXT NOT NULL,
  content_type TEXT NOT NULL
);
INSERT INTO items_new (id, batch_id, position, title, caption, source_url, content_type)
SELECT id, date, position, title, caption, source_url, content_type FROM items;
-- Rebuild the referencing table too: D1 checks deferred DROP violations at
-- transaction commit even when the replacement table has the same keys.
CREATE TABLE judgments_new (
  item_id TEXT PRIMARY KEY REFERENCES items_new(id),
  verdict TEXT NOT NULL CHECK (verdict IN ('nope', 'funny', 'funny_postable')),
  comment TEXT NOT NULL DEFAULT '',
  judged_at TEXT NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  used_at TEXT
);
INSERT INTO judgments_new (item_id, verdict, comment, judged_at, tags, used_at)
SELECT item_id, verdict, comment, judged_at, tags, used_at FROM judgments;
DROP TABLE judgments;
DROP TABLE items;
DROP TABLE batches;
ALTER TABLE batches_new RENAME TO batches;
ALTER TABLE items_new RENAME TO items;
ALTER TABLE judgments_new RENAME TO judgments;
CREATE INDEX items_batch_id ON items(batch_id, position);
CREATE INDEX judgments_judged_at ON judgments(judged_at);
