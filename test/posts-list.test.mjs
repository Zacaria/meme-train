import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { registerHooks } from "node:module";
import { readFileSync, readdirSync } from "node:fs";

// Rendering is not exercised by these read-only routes; Node cannot import Worker font/Wasm modules.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "./render.js")
      return { url: "data:text/javascript,export function renderPng(){}", shortCircuit: true };
    return next(specifier, context);
  },
});
const { default: worker } = await import("../src/index.js");

function fixture() {
  const db = new DatabaseSync(":memory:");
  const migrations = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(migrations)
    .filter((f) => f.endsWith(".sql"))
    .sort())
    db.exec(readFileSync(new URL(file, migrations), "utf8"));
  let queries = 0;
  const DB = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      let args = [];
      return {
        bind(...values) {
          args = values;
          return this;
        },
        async first() {
          queries++;
          return stmt.get(...args) ?? null;
        },
        async all() {
          queries++;
          return { results: stmt.all(...args).map((row) => ({ ...row })) };
        },
      };
    },
  };
  return { db, env: { DB, ALLOW_NO_ACCESS: "1" }, count: () => queries };
}

async function get(f, path) {
  const before = f.count();
  const res = await worker.fetch(new Request(`http://localhost${path}`), f.env);
  return { status: res.status, body: await res.json(), queries: f.count() - before };
}

function addPost(db, id, state, time, visual = null) {
  db.prepare(
    "INSERT INTO posts (id, source_id, title, text, channel, state, visual_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(id, `source-${id}`, null, `text-${id}`, "x", state, visual, time, time);
}

test("post listings retain representations and use a constant number of queries", async () => {
  const f = fixture();
  const { db } = f;
  const empty = await get(f, "/api/posts");
  assert.deepEqual(empty.body.posts, []);
  addPost(db, "b", "draft", "2026-01-02", "v2");
  const small = await get(f, "/api/posts");
  addPost(db, "a", "pending_buffer", "2026-01-02", "v1");
  addPost(db, "c", "in_buffer", "2026-01-01");
  db.exec(
    "INSERT INTO batches (id, date, created_at) VALUES ('batch', '2026-01-01', '2026-01-01')",
  );
  db.exec(
    "INSERT INTO items (id, batch_id, position, title, caption, source_url, content_type, lang) VALUES ('item', 'batch', 0, '', '', 'https://example.com/image.png', 'image/png', 'en')",
  );
  const visual = db.prepare(
    "INSERT INTO post_visuals (id, post_id, version, template, ratio, data, instruction, origin, created_at, reason) VALUES (?, ?, ?, 'meme', '16:9', ?, NULL, 'agent', ?, NULL)",
  );
  visual.run("v2", "b", 2, JSON.stringify({ image_item_id: "item" }), "2026-01-02");
  visual.run("v0", "b", 1, JSON.stringify({ top: "le chat" }), "2026-01-01");
  visual.run("v1", "a", 1, JSON.stringify({ top: "le chat" }), "2026-01-01");
  const request = db.prepare(
    "INSERT INTO visual_requests (id, post_id, template, ratio, instruction, status, requested_at, done_visual_id) VALUES (?, 'b', 'meme', '16:9', ?, ?, ?, ?)",
  );
  request.run("r2", "second", "done", "2026-01-02", "v2");
  request.run("r1", "first", "pending", "2026-01-01", null);
  const api = await get(f, "/api/posts");
  assert.equal(api.status, 200);
  assert.deepEqual(
    api.body.posts.map((p) => p.id),
    ["a", "b", "c"],
  );
  const [a, b, c] = api.body.posts;
  assert.equal(a.visual_lang, "fr");
  assert.equal(b.visual_lang, "en");
  assert.equal(c.visual_lang, null);
  assert.equal(c.image_url, null);
  assert.deepEqual(c.visuals, []);
  assert.deepEqual(c.requests, []);
  assert.deepEqual(b, {
    id: "b",
    source_id: "source-b",
    title: null,
    text: "text-b",
    channel: "x",
    state: "draft",
    visual_id: "v2",
    created_at: "2026-01-02",
    updated_at: "2026-01-02",
    validated_at: null,
    visual_lang: "en",
    image_url: "https://meme-train.havesomecode.io/api/visuals/v2.png",
    visuals: [
      {
        id: "v0",
        version: 1,
        template: "meme",
        ratio: "16:9",
        data: { top: "le chat" },
        instruction: null,
        origin: "agent",
        reason: null,
        created_at: "2026-01-01",
        image_url: "https://meme-train.havesomecode.io/api/visuals/v0.png",
      },
      {
        id: "v2",
        version: 2,
        template: "meme",
        ratio: "16:9",
        data: { image_item_id: "item" },
        instruction: null,
        origin: "agent",
        reason: null,
        created_at: "2026-01-02",
        image_url: "https://meme-train.havesomecode.io/api/visuals/v2.png",
      },
    ],
    requests: [
      {
        id: "r1",
        template: "meme",
        ratio: "16:9",
        instruction: "first",
        status: "pending",
        requested_at: "2026-01-01",
        done_visual_id: null,
      },
      {
        id: "r2",
        template: "meme",
        ratio: "16:9",
        instruction: "second",
        status: "done",
        requested_at: "2026-01-02",
        done_visual_id: "v2",
      },
    ],
  });
  const me = await get(f, "/me/posts");
  const localize = (p) => ({
    ...p,
    image_url: p.image_url?.replace("https://meme-train.havesomecode.io/api", "") ?? null,
    visuals: p.visuals.map((v) => ({
      ...v,
      image_url: v.image_url.replace("https://meme-train.havesomecode.io/api", ""),
    })),
  });
  assert.deepEqual(me.body.posts, api.body.posts.map(localize));
  for (const state of ["draft", "pending_buffer", "in_buffer"]) {
    for (const path of ["/api/posts", "/me/posts"]) {
      const filtered = await get(f, `${path}?state=${state}`);
      assert.deepEqual(
        filtered.body.posts,
        (path.startsWith("/api") ? api.body.posts : me.body.posts).filter((p) => p.state === state),
      );
    }
  }
  assert.equal((await get(f, "/api/posts?state=bad")).status, 400);
  assert.equal((await get(f, "/me/posts?state=")).status, 400);
  assert.equal(api.queries, small.queries, "query count must not grow with post count");
  for (let i = 0; i < 120; i++) addPost(db, `extra-${i}`, "draft", "2025-01-01");
  const large = await get(f, "/me/posts?state=draft");
  assert.equal(large.body.posts.length, 121);
  assert.equal(large.queries, small.queries);
});
