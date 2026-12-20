-- Copywriter posts, their visual versions (PNG in R2 under visuals/<id>.png) and requests left for an agent.
CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  source_id TEXT UNIQUE,
  title TEXT,
  text TEXT NOT NULL,
  channel TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'draft',
  visual_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  validated_at TEXT
);

CREATE TABLE post_visuals (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  template TEXT NOT NULL,
  ratio TEXT NOT NULL,
  data TEXT NOT NULL,
  instruction TEXT,
  origin TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (post_id, version)
);

CREATE TABLE visual_requests (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  template TEXT NOT NULL,
  ratio TEXT NOT NULL,
  instruction TEXT NOT NULL,
  visual_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_at TEXT NOT NULL,
  done_at TEXT,
  done_visual_id TEXT
);
