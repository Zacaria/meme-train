-- Channels a ↗ meme targets. `id` is the slug the API exposes; the name is free to rename.
CREATE TABLE channels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  position INTEGER NOT NULL
);
INSERT INTO channels (id, name, position) VALUES ('linkedin', 'LinkedIn', 0), ('x', 'X', 1);

-- One row per (↗ meme, channel); used_at is set once a post for that channel used the meme.
CREATE TABLE judgment_channels (
  item_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  used_at TEXT,
  PRIMARY KEY (item_id, channel)
);

-- Memes judged ↗ before channels existed were LinkedIn memes; their used marks carry over.
INSERT INTO judgment_channels (item_id, channel, used_at)
  SELECT item_id, 'linkedin', used_at FROM judgments WHERE verdict = 'funny_postable' OR used_at IS NOT NULL;
ALTER TABLE judgments DROP COLUMN used_at;
