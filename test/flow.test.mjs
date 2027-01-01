// End-to-end flow against a local `wrangler dev` (Access check skipped on localhost only).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { fork, execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";

let BASE;
const IMAGE = "https://i.imgflip.com/1ur9b0.jpg";
const state = mkdtempSync(join(tmpdir(), "meme-train-"));
let dev, hook;
const received = [];
let hookStatus = 204;

before(async () => {
  hook = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    received.push({
      body: Buffer.concat(chunks).toString(),
      signature: req.headers["x-meme-train-signature"],
      hubSignature: req.headers["x-hub-signature-256"],
    });
    res.writeHead(hookStatus).end();
  });
  await new Promise((resolve) => hook.listen(0, "127.0.0.1", resolve));
  execFileSync(
    "npx",
    ["wrangler", "d1", "migrations", "apply", "meme-train", "--local", "--persist-to", state],
    { stdio: "ignore" },
  );
  // Let Wrangler bind the port itself so no other process can take it between probing and startup.
  dev = fork(
    new URL(import.meta.resolve("wrangler")),
    [
      "dev",
      "--port",
      "0",
      "--persist-to",
      state,
      "--var",
      "ALLOW_NO_ACCESS:1",
      "--var",
      `BATCH_REQUEST_WEBHOOK_URL:http://127.0.0.1:${hook.address().port}/hook`,
      "--var",
      "BATCH_REQUEST_WEBHOOK_SECRET:test-secret",
      "--local-upstream",
      "localhost",
    ],
    { silent: true, detached: true },
  );
  let output = "";
  const capture = (chunk) => {
    output = (output + chunk).slice(-8192);
  };
  dev.stdout.on("data", capture);
  dev.stderr.on("data", capture);
  BASE = await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error(`wrangler dev did not start\n${output}`)),
      60_000,
    );
    dev.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    dev.once("close", (code, signal) => {
      clearTimeout(timeout);
      reject(new Error(`wrangler dev exited (${signal ?? code})\n${output}`));
    });
    dev.on("message", (message) => {
      const ready = typeof message === "string" ? JSON.parse(message) : message;
      if (ready.event !== "DEV_SERVER_READY") return;
      clearTimeout(timeout);
      resolve(`http://localhost:${ready.port}`);
    });
  });
});

after(() => {
  if (dev?.pid && dev.exitCode === null && dev.signalCode === null)
    try {
      process.kill(-dev.pid);
    } catch {}
  hook?.close();
});

const post = (path, body) =>
  fetch(BASE + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("channel image versions gate drafts and are deleted with the batch", async () => {
  const fr =
    "https://api.memegen.link/images/wkh/Le_recrutement_de_juniors/Les_bo%C3%AEtes_tech/Pourquoi_on_n'arrive_plus_%C3%A0_trouver_de_seniors_~q.png?font=impact";
  const en =
    "https://api.memegen.link/images/wkh/Junior_hiring/Tech_companies/Why_can't_we_find_any_seniors_~q.png?font=impact";
  const response = await post("/api/batches", { date: "2026-11-30", items: [{ image_url: fr }] });
  assert.equal(response.status, 201);
  const batch = await response.json(),
    id = batch.items[0].id;
  try {
    await post("/me/judgments", { item_id: id, verdict: "funny_postable" });
    const draft = `/api/to-post/${id}/draft`,
      image = `/api/to-post/${id}/image`;
    assert.equal((await post(draft, { channel: "linkedin", text: "bonjour" })).status, 200);
    assert.equal((await post(draft, { channel: "x", text: "hello" })).status, 422);
    assert.equal((await (await fetch(BASE + "/api/to-post/drafts")).json()).drafts.length, 1);
    let item = (await (await fetch(BASE + "/api/to-post")).json()).items[0];
    assert.equal(item.lang, "fr");
    assert.equal(item.images.x, null);
    assert.ok(item.images.linkedin);
    assert.equal((await post(image, { channel: "x", image_url: fr, lang: "en" })).status, 422);
    assert.equal((await post(image, { channel: "x", image_url: en })).status, 200);
    assert.equal((await post(draft, { channel: "x", text: "hello" })).status, 200);
    const drafts = (await (await fetch(BASE + "/api/to-post/drafts")).json()).drafts;
    assert.notEqual(drafts[0].image_url, drafts[1].image_url);
    assert.equal(drafts.find((d) => d.channel === "x").source_url, en);
    item = (await (await fetch(BASE + "/api/to-post")).json()).items[0];
    assert.match(item.images.x, /-en$/);
  } finally {
    assert.equal(
      (await fetch(BASE + `/api/batches/${batch.batch_id}`, { method: "DELETE" })).status,
      200,
    );
  }
  assert.equal((await fetch(BASE + `/api/img/${id}-en`)).status, 404);
});

test("pending count and oldest date follow the swipes", async () => {
  const get = async () => (await fetch(BASE + "/api/pending")).json();
  assert.deepEqual(await get(), { count: 0, oldest_date: null });
  const created = await (
    await post("/api/batches", {
      date: "2026-12-14",
      items: [
        { image_url: IMAGE, title: "P1" },
        { image_url: IMAGE, title: "P2" },
      ],
    })
  ).json();
  assert.deepEqual(await get(), { count: 2, oldest_date: "2026-12-14" });
  await post("/me/judgments", { item_id: created.items[0].id, verdict: "nope" });
  assert.deepEqual(await get(), { count: 1, oldest_date: "2026-12-14" });
  await post("/me/judgments", { item_id: created.items[1].id, verdict: "funny" });
  assert.deepEqual(await get(), { count: 0, oldest_date: null });
  assert.equal((await fetch(BASE + "/api/batches/2026-12-14", { method: "DELETE" })).status, 200);
});

test("request flow and signed webhook", async () => {
  const date = "2026-12-16";
  const items = [{ image_url: IMAGE, title: "À la demande" }];
  assert.equal((await post("/api/batches", { date, items })).status, 201);
  const res = await post("/me/batch-requests", { theme: "  angle dev  " });
  assert.equal(res.status, 201);
  const request = await res.json();
  assert.equal(request.theme, "angle dev");
  assert.equal(request.webhook, "sent");
  const body = JSON.stringify({
    request_id: request.request_id,
    theme: request.theme,
    requested_at: request.requested_at,
  });
  assert.equal(received.at(-1).body, body);
  const expected = "sha256=" + createHmac("sha256", "test-secret").update(body).digest("hex");
  assert.equal(received.at(-1).signature, expected);
  assert.equal(received.at(-1).hubSignature, expected);
  assert.ok(
    (await (await fetch(BASE + "/api/batch-requests?status=pending")).json()).requests.some(
      (r) => r.request_id === request.request_id,
    ),
  );
  const made = await post("/api/batches", { date, request_id: request.request_id, items });
  assert.equal(made.status, 201);
  const batch = await made.json();
  assert.equal(batch.request_id, request.request_id);
  const fulfilled = (
    await (await fetch(BASE + "/api/batch-requests?status=fulfilled")).json()
  ).requests.find((r) => r.request_id === request.request_id);
  assert.equal(fulfilled.batch_id, batch.batch_id);
  assert.ok(
    (await (await fetch(BASE + "/me/batch-requests")).json()).requests.some(
      (r) => r.request_id === request.request_id,
    ),
  );
  assert.equal(
    (await post("/api/batches", { date, request_id: request.request_id, items })).status,
    409,
  );
  assert.equal((await post("/api/batches", { date, request_id: "unknown", items })).status, 404);
  assert.equal((await post("/me/batch-requests", { theme: "x".repeat(501) })).status, 400);
  assert.ok(
    (await (await fetch(BASE + "/me/queue")).json()).items.some((i) => i.id === batch.items[0].id),
  );
  assert.equal(
    (await fetch(BASE + "/api/batches/" + batch.batch_id, { method: "DELETE" })).status,
    200,
  );
  assert.equal(
    (await fetch(BASE + "/api/batches/" + batch.batch_id, { method: "DELETE" })).status,
    404,
  );
  assert.equal(
    (await (await fetch(BASE + "/api/batch-requests?status=fulfilled")).json()).requests.find(
      (r) => r.request_id === request.request_id,
    ).batch_id,
    batch.batch_id,
  );
  assert.equal((await fetch(BASE + "/api/batch-requests?status=invalid")).status, 400);
  assert.equal((await post("/api/batch-requests", { theme: 10 })).status, 400);
  assert.equal((await fetch(BASE + "/api/batches/" + date, { method: "DELETE" })).status, 200);
});

test("redo requests replace the swipe queue item and track postable memes", async () => {
  const get = async (path) => (await fetch(BASE + path)).json();
  const original = await post("/api/batches", {
    date: "2026-12-21",
    items: [
      { image_url: IMAGE, title: "Original" },
      { image_url: IMAGE, title: "À poster" },
    ],
  });
  assert.equal(original.status, 201);
  const batch = await original.json(),
    [id, postable] = batch.items.map((i) => i.id),
    made = [];
  try {
    assert.equal(
      (await post("/me/judgments", { item_id: postable, verdict: "funny_postable" })).status,
      200,
    );
    const path = `/me/items/${id}/redo`;
    assert.equal((await post(path, { instruction: "   " })).status, 400);
    assert.equal((await post("/me/items/unknown/redo", { instruction: "ok" })).status, 404);
    const response = await post(path, { instruction: "  plus   clair\n encore " });
    assert.equal(response.status, 201);
    const request = await response.json();
    assert.equal(request.item_id, id);
    assert.equal(request.theme, "Refaire « Original » : plus clair encore");
    const image_url = `https://meme-train.havesomecode.io/api/img/${id}`;
    assert.equal(
      received.at(-1).body,
      JSON.stringify({
        request_id: request.request_id,
        theme: request.theme,
        requested_at: request.requested_at,
        item_id: id,
        image_url,
      }),
    );
    assert.equal((await post(path, { instruction: "encore" })).status, 409);
    assert.ok(!(await get("/me/queue")).items.some((i) => i.id === id));
    assert.deepEqual(await get("/api/pending"), { count: 0, oldest_date: null });
    assert.ok(!(await get("/api/feedback")).feedback.some((i) => i.item_id === id));
    const row = (await get("/api/batch-requests")).requests.find(
      (r) => r.request_id === request.request_id,
    );
    assert.equal(row.item_id, id);
    assert.equal(row.image_url, image_url);
    const normal = (await get("/api/batch-requests")).requests.find((r) => !r.item_id);
    assert.equal(normal.image_url, null);
    const delivered = await post("/api/batches", {
      date: "2026-12-21",
      request_id: request.request_id,
      items: [{ image_url: IMAGE, title: "Version 2" }],
    });
    assert.equal(delivered.status, 201);
    const version = await delivered.json();
    made.push(version.batch_id);
    const queue = (await get("/me/queue")).items;
    assert.ok(queue.some((i) => i.id === version.items[0].id));
    assert.ok(!queue.some((i) => i.id === id));
    const rp = await post(`/me/items/${postable}/redo`, { instruction: "plus net" });
    assert.equal(rp.status, 201);
    const postRequest = await rp.json();
    assert.equal(
      (await get("/me/to-post")).items.find((i) => i.item_id === postable).redo,
      postRequest.theme,
    );
    const result = await post("/api/batches", {
      date: "2026-12-21",
      request_id: postRequest.request_id,
      items: [{ image_url: IMAGE }],
    });
    assert.equal(result.status, 201);
    made.push((await result.json()).batch_id);
    assert.equal((await get("/me/to-post")).items.find((i) => i.item_id === postable).redo, null);
  } finally {
    for (const batchId of [...made, batch.batch_id])
      assert.equal(
        (await fetch(BASE + `/api/batches/${batchId}`, { method: "DELETE" })).status,
        200,
      );
  }
});

test("failed webhook leaves the API request pending", async () => {
  hookStatus = 503;
  try {
    const response = await post("/api/batch-requests", {});
    assert.equal(response.status, 201);
    const request = await response.json();
    assert.equal(request.theme, "");
    assert.equal(request.webhook, "failed");
    assert.ok(
      (await (await fetch(BASE + "/api/batch-requests?status=pending")).json()).requests.some(
        (r) => r.request_id === request.request_id,
      ),
    );
    const row = execFileSync(
      "npx",
      [
        "wrangler",
        "d1",
        "execute",
        "meme-train",
        "--local",
        "--persist-to",
        state,
        "--json",
        "--command",
        `SELECT webhook FROM batch_requests WHERE id = '${request.request_id}'`,
      ],
      { encoding: "utf8" },
    );
    assert.equal(JSON.parse(row)[0].results[0].webhook, "failed");
  } finally {
    hookStatus = 204;
  }
});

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
  assert.equal(
    (
      await post("/api/batches", {
        date: "2026-12-18",
        items: [{ image_url: IMAGE, title: "Hier" }],
      })
    ).status,
    201,
  );

  const queue = await (await fetch(BASE + "/me/queue")).json();
  assert.deepEqual(
    queue.items.map((i) => i.title),
    ["Hier", "Un", "Deux"],
  );
  assert.deepEqual(queue.quick_comments, ["Trop 9GAG pour LinkedIn", "Déjà vu", "Pas compris"]);

  const img = await fetch(BASE + "/img/" + queue.items[0].id);
  assert.equal(img.status, 200);
  assert.match(img.headers.get("content-type"), /^image\//);

  const since = new Date().toISOString();
  const first = queue.items[0].id;
  assert.equal((await post("/me/judgments", { item_id: first, verdict: "lol" })).status, 400);
  const judged = await post("/me/judgments", {
    item_id: first,
    verdict: "funny_postable",
    tags: ["Déjà vu"],
    comment: "parfait",
  });
  assert.equal(judged.status, 200);

  const fb = await (await fetch(BASE + "/api/feedback?since=" + encodeURIComponent(since))).json();
  assert.equal(fb.feedback.length, 1);
  assert.equal(fb.feedback[0].verdict, "funny_postable");
  assert.deepEqual(fb.feedback[0].tags, ["Déjà vu"]);
  assert.equal(fb.feedback[0].comment, "parfait");
  assert.equal(fb.feedback[0].image_url, IMAGE);

  assert.deepEqual(
    (await (await fetch(BASE + "/me/queue")).json()).items.map((i) => i.title),
    ["Un", "Deux"],
  );

  const saved = await fetch(BASE + "/me/settings", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ quick_comments: [" Trop long ", "", "Bof"] }),
  });
  assert.deepEqual((await saved.json()).quick_comments, ["Trop long", "Bof"]);
  assert.deepEqual((await (await fetch(BASE + "/me/settings")).json()).quick_comments, [
    "Trop long",
    "Bof",
  ]);

  for (const date of ["2026-12-19", "2026-12-18"]) {
    assert.equal((await fetch(BASE + "/api/batches/" + date, { method: "DELETE" })).status, 200);
  }
  assert.equal((await fetch(BASE + "/img/" + first)).status, 404);
  assert.deepEqual((await (await fetch(BASE + "/me/queue")).json()).items, []);
});

test("↗ memes land in the to-post list until used, even after a re-judgment", async () => {
  const created = await (
    await post("/api/batches", {
      date: "2026-12-17",
      items: [
        { image_url: IMAGE, title: "A", caption: "a" },
        { image_url: IMAGE, title: "B" },
      ],
    })
  ).json();
  const [a, b] = created.items.map((i) => i.id);
  assert.deepEqual((await (await fetch(BASE + "/api/to-post")).json()).items, []);

  await post("/me/judgments", {
    item_id: a,
    verdict: "funny_postable",
    tags: ["Déjà vu"],
    comment: "top",
  });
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

test("drafts follow per-channel Buffer state and survive retained channels and re-judgments", async () => {
  const get = async (path) => (await fetch(BASE + path)).json();
  const createdResponse = await post("/api/batches", {
    date: "2026-12-14",
    items: [
      { image_url: IMAGE, title: "Draft", caption: "caption", lang: "fr" },
      { image_url: IMAGE, title: "Not postable" },
      { image_url: IMAGE, title: "LinkedIn only" },
    ],
  });
  assert.equal(createdResponse.status, 201);
  const batch = await createdResponse.json();
  const [id, nonPostable, onlyLi] = batch.items.map((item) => item.id);
  const draft = `/api/to-post/${id}/draft`;
  const buffered = `/api/to-post/${id}/in-buffer`;
  try {
    assert.equal(
      (await post("/me/judgments", { item_id: id, verdict: "funny_postable" })).status,
      200,
    );
    assert.equal(
      (await post("/me/judgments", { item_id: nonPostable, verdict: "funny" })).status,
      200,
    );
    assert.equal(
      (
        await post("/me/judgments", {
          item_id: onlyLi,
          verdict: "funny_postable",
          channels: ["linkedin"],
        })
      ).status,
      200,
    );
    assert.equal((await fetch(BASE + draft, { method: "POST", body: "{" })).status, 400);
    for (const body of [
      null,
      {},
      { channel: " ", text: "ok" },
      { channel: 1, text: "ok" },
      { channel: "x", text: "  " },
      { channel: "x", text: 1 },
    ])
      assert.equal((await post(draft, body)).status, 400);
    for (const body of [null, {}, { channel: " " }, { channel: 1 }])
      assert.equal((await post(buffered, body)).status, 400);
    assert.equal((await fetch(BASE + buffered, { method: "POST", body: "{" })).status, 400);
    assert.equal((await fetch(BASE + "/api/to-post/drafts?state=invalid")).status, 400);
    assert.equal((await fetch(BASE + "/api/to-post/drafts?state=")).status, 400);
    assert.equal(
      (await post(`/api/to-post/${nonPostable}/draft`, { channel: "x", text: "no" })).status,
      404,
    );
    assert.equal(
      (await post(`/api/to-post/${onlyLi}/draft`, { channel: "x", text: "no" })).status,
      404,
    );
    assert.equal((await post(buffered, { channel: "x" })).status, 404);
    const first = await post(draft, { channel: "linkedin", text: "  first  " });
    assert.equal(first.status, 200);
    const saved = await first.json();
    assert.deepEqual(Object.keys(saved).sort(), ["channel", "draft_at", "item_id", "state"]);
    assert.equal(saved.item_id, id);
    assert.equal(saved.channel, "linkedin");
    assert.equal(saved.state, "pending_buffer");
    assert.equal(new Date(saved.draft_at).toISOString(), saved.draft_at);
    assert.deepEqual((await get("/api/to-post/drafts?state=pending_buffer")).drafts, [
      {
        item_id: id,
        channel: "linkedin",
        state: "pending_buffer",
        text: "  first  ",
        draft_at: saved.draft_at,
        date: "2026-12-14",
        batch_id: batch.batch_id,
        title: "Draft",
        caption: "caption",
        image_url: `https://meme-train.havesomecode.io/api/img/${id}`,
        source_url: IMAGE,
      },
    ]);
    assert.equal((await post(draft, { channel: "linkedin", text: "updated" })).status, 200);
    assert.equal(
      (await post(`/api/to-post/${id}/image`, { channel: "x", image_url: IMAGE, lang: "en" }))
        .status,
      200,
    );
    assert.equal((await post(draft, { channel: "x", text: "other channel" })).status, 200);
    assert.equal(
      (await get("/api/to-post/drafts")).drafts.find((d) => d.channel === "linkedin").text,
      "updated",
    );
    const put = (channels) =>
      fetch(BASE + `/me/judgments/${id}/channels`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channels }),
      });
    assert.equal((await put(["linkedin", "x"])).status, 200);
    assert.equal((await post("/me/judgments", { item_id: id, verdict: "funny" })).status, 200);
    assert.deepEqual((await get("/api/to-post/drafts")).drafts, []);
    assert.equal((await post(buffered, { channel: "linkedin" })).status, 404);
    assert.equal(
      (
        await post("/me/judgments", {
          item_id: id,
          verdict: "funny_postable",
          channels: ["linkedin", "x"],
        })
      ).status,
      200,
    );
    assert.equal(
      (await get("/api/to-post/drafts")).drafts.find((d) => d.channel === "linkedin").text,
      "updated",
    );
    assert.deepEqual(await (await post(buffered, { channel: "linkedin" })).json(), {
      item_id: id,
      channel: "linkedin",
      state: "in_buffer",
    });
    assert.equal((await get("/api/to-post/drafts?state=in_buffer")).drafts[0].text, "updated");
    assert.equal((await post(draft, { channel: "linkedin", text: "too late" })).status, 409);
    assert.deepEqual(await (await post(buffered, { channel: "linkedin" })).json(), {
      item_id: id,
      channel: "linkedin",
      state: "in_buffer",
    });
    assert.equal((await put(["linkedin"])).status, 200);
    assert.deepEqual(
      (await get("/api/to-post/drafts")).drafts.map((d) => d.channel),
      ["linkedin"],
    );
  } finally {
    assert.equal(
      (await fetch(BASE + `/api/batches/${batch.batch_id}`, { method: "DELETE" })).status,
      200,
    );
  }
  assert.deepEqual((await get("/api/to-post/drafts")).drafts, []);
});

test("↗ memes target channels: filter, per-channel used mark, editable channel list", async () => {
  const get = async (path) => (await fetch(BASE + path)).json();
  const created = await (
    await post("/api/batches", {
      date: "2026-12-15",
      items: [
        { image_url: IMAGE, title: "Both" },
        { image_url: IMAGE, title: "LinkedIn only" },
        { image_url: IMAGE, title: "Default" },
      ],
    })
  ).json();
  const [both, onlyLi, dflt] = created.items.map((i) => i.id);
  assert.deepEqual((await get("/me/settings")).channels, [
    { id: "linkedin", name: "LinkedIn" },
    { id: "x", name: "X" },
  ]);

  // validation
  assert.equal(
    (await post("/me/judgments", { item_id: both, verdict: "funny_postable", channels: [] }))
      .status,
    400,
  );
  assert.equal(
    (
      await post("/me/judgments", {
        item_id: both,
        verdict: "funny_postable",
        channels: ["mastodon"],
      })
    ).status,
    400,
  );
  assert.equal(
    (await post("/me/judgments", { item_id: both, verdict: "funny", channels: ["x"] })).status,
    400,
  );

  // no channels sent: every channel; explicit list: only those
  assert.deepEqual(
    (await (await post("/me/judgments", { item_id: both, verdict: "funny_postable" })).json())
      .channels,
    ["linkedin", "x"],
  );
  assert.deepEqual(
    (await (await post("/me/judgments", { item_id: dflt, verdict: "funny_postable" })).json())
      .channels,
    ["linkedin", "x"],
  );
  await post("/me/judgments", {
    item_id: onlyLi,
    verdict: "funny_postable",
    channels: ["linkedin"],
  });
  const put = (id, channels) =>
    fetch(BASE + "/me/judgments/" + id + "/channels", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channels }),
    });
  assert.equal((await put(dflt, [])).status, 400);
  assert.equal((await put(dflt, ["linkedin"])).status, 200); // the UI un-ticks X
  assert.equal((await put("nope-id", ["x"])).status, 404);

  const titles = (r) => r.items.map((i) => i.title).sort();
  const all = await get("/api/to-post");
  assert.deepEqual(titles(all), ["Both", "Default", "LinkedIn only"]);
  assert.deepEqual(all.items.find((i) => i.title === "Both").channels, ["linkedin", "x"]);
  assert.deepEqual(all.items.find((i) => i.title === "Default").channels, ["linkedin"]);
  assert.deepEqual(titles(await get("/api/to-post?channel=x")), ["Both"]);
  assert.deepEqual(titles(await get("/api/to-post?channel=linkedin")), [
    "Both",
    "Default",
    "LinkedIn only",
  ]);
  assert.equal((await fetch(BASE + "/api/to-post?channel=mastodon")).status, 400);
  assert.deepEqual(titles(await get("/me/to-post?channel=x")), ["Both"]);
  assert.equal((await get("/me/queue")).to_post_count, 3);

  const fb = (await get("/api/feedback?since=2000-01-01")).feedback.filter((f) =>
    [both, onlyLi, dflt].includes(f.item_id),
  );
  assert.deepEqual(fb.find((f) => f.item_id === dflt).channels, ["linkedin"]);
  assert.deepEqual(fb.find((f) => f.item_id === both).channels, ["linkedin", "x"]);

  // used is per channel
  const used = (id, body) =>
    fetch(BASE + "/api/to-post/" + id + "/used", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
  assert.equal((await used(both, { channel: "mastodon" })).status, 404);
  assert.equal((await used(onlyLi, { channel: "x" })).status, 404);
  assert.equal((await used(both, { channel: "linkedin" })).status, 200);
  assert.deepEqual(titles(await get("/api/to-post?channel=linkedin")), [
    "Default",
    "LinkedIn only",
  ]);
  assert.deepEqual(
    (await get("/api/to-post?channel=x")).items.map((i) => i.channels),
    [["x"]],
  );
  assert.equal((await used(both, { channel: "x" })).status, 200);
  assert.deepEqual(titles(await get("/api/to-post")), ["Default", "LinkedIn only"]);
  assert.equal((await used(onlyLi)).status, 200); // no channel: every channel
  assert.deepEqual(titles(await get("/api/to-post")), ["Default"]);
  assert.equal((await get("/me/queue")).to_post_count, 1);

  // channels are editable: rename keeps the id, new one gets a slug, removal drops its rows
  const save = (channels) =>
    fetch(BASE + "/me/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channels }),
    });
  assert.equal((await save([])).status, 400);
  assert.equal((await save([{ id: "ghost", name: "Ghost" }])).status, 400);
  const edited = await (
    await save([
      { id: "linkedin", name: "LinkedIn perso" },
      { name: "Mastodon ✨" },
      { id: "x", name: "X" },
    ])
  ).json();
  assert.deepEqual(edited.channels, [
    { id: "linkedin", name: "LinkedIn perso" },
    { id: "mastodon", name: "Mastodon ✨" },
    { id: "x", name: "X" },
  ]);
  assert.deepEqual(titles(await get("/api/to-post?channel=linkedin")), ["Default"]);
  await put(dflt, ["mastodon", "x"]);
  assert.deepEqual((await get("/api/to-post")).items[0].channels, ["mastodon", "x"]);
  assert.equal(
    (
      await save([
        { id: "linkedin", name: "LinkedIn" },
        { id: "x", name: "X" },
      ])
    ).status,
    200,
  ); // drops mastodon
  assert.deepEqual((await get("/api/to-post")).items[0].channels, ["x"]);
  assert.equal((await fetch(BASE + "/api/to-post?channel=mastodon")).status, 400);

  // quick-comment-only saves keep working and leave channels alone
  assert.equal(
    (
      await fetch(BASE + "/me/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ quick_comments: ["Bof"] }),
      })
    ).status,
    200,
  );
  assert.equal((await get("/me/settings")).channels.length, 2);

  assert.equal((await fetch(BASE + "/api/batches/2026-12-15", { method: "DELETE" })).status, 200);
  assert.deepEqual((await get("/api/to-post")).items, []);
});
