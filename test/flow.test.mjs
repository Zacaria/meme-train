// End-to-end flow against a local `wrangler dev` (Access check skipped on localhost only).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const IMAGE = "https://i.imgflip.com/1ur9b0.jpg";
const state = mkdtempSync(join(tmpdir(), "meme-train-"));
let dev;

before(async () => {
  execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "meme-train", "--local", "--persist-to", state], { stdio: "ignore" });
  dev = spawn("npx", ["wrangler", "dev", "--port", String(PORT), "--persist-to", state, "--var", "ALLOW_NO_ACCESS:1", "--local-upstream", `localhost:${PORT}`], { stdio: "ignore", detached: true });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(BASE + "/me/queue")).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("wrangler dev did not start");
});

after(() => { try { process.kill(-dev.pid); } catch {} });

const post = (path, body) => fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("batches stack up, are swiped oldest first and come back as feedback", async () => {
  assert.equal((await post("/api/batches", { date: "2026-12-19", items: [] })).status, 400);

  const items = [
    { image_url: IMAGE, title: "Un", caption: "premier" },
    { image_url: IMAGE, title: "Deux", caption: "second" },
  ];
  const created = await post("/api/batches", { date: "2026-12-19", items });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).items.length, 2);
  assert.equal((await post("/api/batches", { date: "2026-12-19", items })).status, 409);
  assert.equal((await post("/api/batches", { date: "2026-12-18", items: [{ image_url: IMAGE, title: "Hier" }] })).status, 201);

  const queue = await (await fetch(BASE + "/me/queue")).json();
  assert.deepEqual(queue.items.map((i) => i.title), ["Hier", "Un", "Deux"]);
  assert.deepEqual(queue.quick_comments, ["Trop 9GAG pour LinkedIn", "Déjà vu", "Pas compris"]);

  const img = await fetch(BASE + "/img/" + queue.items[0].id);
  assert.equal(img.status, 200);
  assert.match(img.headers.get("content-type"), /^image\//);

  const since = new Date().toISOString();
  const first = queue.items[0].id;
  assert.equal((await post("/me/judgments", { item_id: first, verdict: "lol" })).status, 400);
  const judged = await post("/me/judgments", { item_id: first, verdict: "funny_postable", tags: ["Déjà vu"], comment: "parfait" });
  assert.equal(judged.status, 200);

  const fb = await (await fetch(BASE + "/api/feedback?since=" + encodeURIComponent(since))).json();
  assert.equal(fb.feedback.length, 1);
  assert.equal(fb.feedback[0].verdict, "funny_postable");
  assert.deepEqual(fb.feedback[0].tags, ["Déjà vu"]);
  assert.equal(fb.feedback[0].comment, "parfait");
  assert.equal(fb.feedback[0].image_url, IMAGE);

  assert.deepEqual((await (await fetch(BASE + "/me/queue")).json()).items.map((i) => i.title), ["Un", "Deux"]);

  const saved = await fetch(BASE + "/me/settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ quick_comments: [" Trop long ", "", "Bof"] }) });
  assert.deepEqual(await saved.json(), { quick_comments: ["Trop long", "Bof"] });
  assert.deepEqual((await (await fetch(BASE + "/me/settings")).json()).quick_comments, ["Trop long", "Bof"]);

  for (const date of ["2026-12-19", "2026-12-18"]) {
    assert.equal((await fetch(BASE + "/api/batches/" + date, { method: "DELETE" })).status, 200);
  }
  assert.equal((await fetch(BASE + "/img/" + first)).status, 404);
  assert.deepEqual((await (await fetch(BASE + "/me/queue")).json()).items, []);
});

test("↗ memes land in the to-post list until used, even after a re-judgment", async () => {
  const created = await (await post("/api/batches", { date: "2026-12-17", items: [{ image_url: IMAGE, title: "A", caption: "a" }, { image_url: IMAGE, title: "B" }] })).json();
  const [a, b] = created.items.map((i) => i.id);
  assert.deepEqual((await (await fetch(BASE + "/api/to-post")).json()).items, []);

  await post("/me/judgments", { item_id: a, verdict: "funny_postable", tags: ["Déjà vu"], comment: "top" });
  await post("/me/judgments", { item_id: b, verdict: "funny" });
  assert.equal((await (await fetch(BASE + "/me/queue")).json()).to_post_count, 1);

  const list = (await (await fetch(BASE + "/api/to-post")).json()).items;
  assert.equal(list.length, 1);
  assert.equal(list[0].item_id, a);
  assert.equal(list[0].title, "A");
  assert.equal(list[0].caption, "a");
  assert.deepEqual(list[0].tags, ["Déjà vu"]);
  assert.equal(list[0].comment, "top");
  assert.match(list[0].image_url, /\/api\/img\/.+/);
  assert.equal((await fetch(BASE + "/api/img/" + a)).status, 200);
  assert.equal((await (await fetch(BASE + "/me/to-post")).json()).items[0].image_url, "/img/" + a);

  assert.equal((await fetch(BASE + "/api/to-post/" + b + "/used", { method: "POST" })).status, 404);
  assert.equal((await fetch(BASE + "/api/to-post/" + a + "/used", { method: "POST" })).status, 200);
  assert.deepEqual((await (await fetch(BASE + "/api/to-post")).json()).items, []);

  await post("/me/judgments", { item_id: a, verdict: "funny_postable", comment: "encore" });
  assert.deepEqual((await (await fetch(BASE + "/api/to-post")).json()).items, []);

  // manual removal from the UI uses the same mark
  await post("/me/judgments", { item_id: b, verdict: "funny_postable" });
  assert.equal((await (await fetch(BASE + "/me/to-post")).json()).items.length, 1);
  assert.equal((await fetch(BASE + "/me/to-post/" + b + "/used", { method: "POST" })).status, 200);
  assert.equal((await (await fetch(BASE + "/me/to-post")).json()).items.length, 0);

  assert.equal((await fetch(BASE + "/api/batches/2026-12-17", { method: "DELETE" })).status, 200);
});
