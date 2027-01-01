// Real Worker and fake Notion: Notion → Posts → Buffer, plus visual requests.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "meme-route-"));
const origin = "http://localhost:8797";
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const block = (type, text) => ({ type, [type]: { rich_text: [{ plain_text: text }] } });
const page = (id, title) => ({
  id,
  url: `https://notion.so/${id}`,
  properties: { Idea: { title: [{ plain_text: title }] } },
});
const blocks = {
  [A]: [
    block("heading_2", "Contexte (privé)"),
    block("paragraph", "secret"),
    block("heading_2", "Brouillon LinkedIn v1"),
    block("paragraph", "vieux"),
    { type: "divider" },
    block("heading_2", "Brouillon LinkedIn v2"),
    block("paragraph", "Premier paragraphe"),
    block("paragraph", "Second paragraphe"),
    block("bulleted_list_item", "un"),
    block("bulleted_list_item", "deux"),
    block("heading_2", "Brouillon X"),
    block("paragraph", "An English draft"),
  ],
  [B]: [
    block("heading_2", "Brouillon LinkedIn"),
    block("paragraph", "déjà programmé"),
    block("heading_2", "Brouillon X"),
    block("paragraph", "Already a Buffer draft"),
  ],
};
let dev, server, createdPage;
const exec = promisify(execFile);
let env;
before(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url, "http://local");
    res.setHeader("content-type", "application/json");
    if (
      req.method === "POST" &&
      url.pathname === "/data_sources/64c011c4-76f2-4120-a92e-ca8c61616dc8/query"
    ) {
      let data = "";
      req.on("data", (chunk) => {
        data += chunk;
      });
      req.on("end", () => {
        const body = JSON.parse(data);
        assert.equal(body.filter.and[0].select.equals, "Draft");
        assert.ok(body.filter.and[1].last_edited_time.on_or_after);
        const second = body.start_cursor === "next";
        res.end(
          JSON.stringify({
            results: second ? [page(B, "Autre"), page(C, "meme-train · x")] : [page(A, "Villages")],
            has_more: !second,
            next_cursor: second ? null : "next",
          }),
        );
      });
    } else if (req.method === "POST" && url.pathname === "/pages") {
      let data = "";
      req.on("data", (chunk) => {
        data += chunk;
      });
      req.on("end", () => {
        createdPage = JSON.parse(data);
        blocks.created = createdPage.children.map((b) => ({
          ...b,
          [b.type]: { rich_text: b[b.type].rich_text.map((t) => ({ plain_text: t.text.content })) },
        }));
        res.end(JSON.stringify({ id: "created", url: "https://notion.so/created" }));
      });
    } else if (url.pathname === "/pages/created") {
      res.end(JSON.stringify({ properties: createdPage.properties }));
    } else if (url.pathname.startsWith("/blocks/")) {
      const id = url.pathname.split("/")[2];
      const split = id === A;
      const second = url.searchParams.get("start_cursor") === "more";
      const results = split
        ? second
          ? blocks[id].slice(5)
          : blocks[id].slice(0, 5)
        : blocks[id] || [];
      res.end(
        JSON.stringify({
          results,
          has_more: split && !second,
          next_cursor: split && !second ? "more" : null,
        }),
      );
    } else {
      res.statusCode = 404;
      res.end("{}");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  writeFileSync(join(dir, "token.env"), "CF_ACCESS_CLIENT_ID=id\nCF_ACCESS_CLIENT_SECRET=secret\n");
  writeFileSync(
    join(dir, "snapshot.json"),
    JSON.stringify({
      posts: [
        { channel: "linkedin", status: "scheduled", text: "déjà   programmé" },
        { channel: "x", status: "draft", text: "Already  a Buffer draft" },
      ],
    }),
  );
  const fake = join(dir, "fake-claude");
  writeFileSync(
    fake,
    `#!/usr/bin/env python3\nimport json, pathlib, sys\np = json.load(sys.stdin)\npathlib.Path(${JSON.stringify(join(dir, "claude-input.json"))}).write_text(json.dumps(p))\nf = pathlib.Path(${JSON.stringify(join(dir, "claude-output.json"))})\nif not f.exists() or p['channel'] == 'x': sys.exit(1)\nprint(f.read_text())\n`,
    { mode: 0o755 },
  );
  writeFileSync(
    join(dir, "claude-output.json"),
    JSON.stringify({
      is_error: false,
      structured_output: {
        template: "meme",
        data: { top: "Avant", bottom: "Après" },
        reason: "Un bon choix",
      },
    }),
  );
  env = {
    PATH: process.env.PATH,
    MEME_TRAIN_CLAUDE: fake,
    MEME_TRAIN_ORIGIN: origin,
    MEME_TRAIN_TOKEN_FILE: join(dir, "token.env"),
    MEME_TRAIN_ROUTE_STATE: join(dir, "state", "route-drafts.json"),
    MEME_TRAIN_NOTION_API: `http://127.0.0.1:${server.address().port}`,
    NOTION_API_KEY: "dummy",
    MEME_TRAIN_SNAPSHOT: join(dir, "snapshot.json"),
    HERMES_HOME: dir,
  };
  execFileSync(
    "npx",
    ["wrangler", "d1", "migrations", "apply", "meme-train", "--local", "--persist-to", dir],
    { stdio: "ignore" },
  );
  dev = spawn(
    "npx",
    [
      "wrangler",
      "dev",
      "--port",
      "8797",
      "--inspector-port",
      "9232",
      "--persist-to",
      dir,
      "--var",
      "ALLOW_NO_ACCESS:1",
      "--local-upstream",
      "localhost:8797",
    ],
    { stdio: "ignore", detached: true },
  );
  for (let i = 0; i < 90; i++) {
    try {
      if ((await fetch(origin + "/me/queue")).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("wrangler did not start");
});
after(() => {
  if (dev)
    try {
      process.kill(-dev.pid);
    } catch {}
  if (server) server.close();
});
const run = async (...args) =>
  (await exec("python3", ["-I", "scripts/route_drafts.py", ...args], { env, encoding: "utf8" }))
    .stdout;
const get = async (path) => (await fetch(origin + path)).json();
const send = (path, body) =>
  fetch(origin + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("Notion drafts, validated post and visual agent journey", async () => {
  assert.equal((await run("demo")).trim(), "ok");
  assert.equal(await run("prepare"), "");
  let posts = (await get("/api/posts")).posts;
  assert.equal(posts.length, 2);
  const linkedin = posts.find((p) => p.channel === "linkedin");
  const x = posts.find((p) => p.channel === "x");
  assert.equal(linkedin.source_id, `notion:${A}:linkedin`);
  assert.equal(x.source_id, `notion:${A}:x`);
  assert.equal(linkedin.text, "Premier paragraphe\n\nSecond paragraphe\n\n- un\n- deux");
  assert.equal(x.text, "An English draft");
  // The agent chose the LinkedIn visual; it failed on X, so keywords took over and the post still arrived.
  assert.deepEqual(
    linkedin.visuals.map((v) => [v.origin, v.template, v.reason]),
    [["agent", "meme", "Un bon choix"]],
  );
  assert.deepEqual([...new Set(x.visuals.map((v) => v.origin))], ["auto"]);
  assert.equal(await run("prepare"), "");
  assert.equal((await get("/api/posts")).posts.length, 2);
  assert.equal((await send(`/me/posts/${linkedin.id}/validate`, { validated: true })).status, 200);
  // Out of Buffer credits: asking now would fail once, and an unchanged list never wakes the agent again.
  const snapshot = JSON.parse(readFileSync(join(dir, "snapshot.json")));
  writeFileSync(
    join(dir, "snapshot.json"),
    JSON.stringify({ ...snapshot, retry_at: Date.now() / 1000 + 3600 }),
  );
  assert.equal(await run("prepare"), "");
  assert.ok(
    !readFileSync(env.MEME_TRAIN_ROUTE_STATE, "utf8").includes("due_at"),
    "no date is fixed while waiting",
  );
  writeFileSync(
    join(dir, "snapshot.json"),
    JSON.stringify({ ...snapshot, retry_at: Date.now() / 1000 - 1 }),
  );
  const lines = (await run("prepare")).trim().split("\n").map(JSON.parse);
  assert.equal(lines.length, 1);
  assert.match(lines[0].asked_on, /^\d{4}-\d\d-\d\d$/);
  const pending = lines[0];
  assert.equal(pending.kind, "post");
  assert.equal(pending.post_id, linkedin.id);
  assert.ok(pending.notion_url.includes(A));
  assert.ok(pending.done.includes(linkedin.id));
  assert.match(pending.note, /retire-la avant/); // a reused draft keeps one image
  assert.deepEqual(
    readFileSync(pending.image_path).subarray(0, 8),
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  );
  await run("done-post", linkedin.id, "buf123");
  assert.ok((await get("/api/posts?state=in_buffer")).posts.some((p) => p.id === linkedin.id));
  assert.equal(await run("prepare"), "");
  assert.equal(
    (
      await send(`/me/posts/${x.id}/visuals`, {
        template: "compare",
        ratio: "16:9",
        instruction: "mets l'agent à gauche et moi à droite",
      })
    ).status,
    201,
  );
  const request = JSON.parse((await run("visual-requests")).trim());
  assert.equal(request.instruction, "mets l'agent à gauche et moi à droite");
  assert.match(request.schema, /left/);
  const file = join(dir, "answer.json");
  writeFileSync(file, JSON.stringify({ data: {} }));
  await assert.rejects(
    run("answer-visual", request.request_id, file),
    (e) => e.code === 1 && /HTTP 400/.test(e.stderr),
  );
  writeFileSync(
    file,
    JSON.stringify({
      data: {
        title: "The comparison",
        left: { name: "Agent", points: ["One"] },
        right: { name: "Me", points: ["Two"] },
      },
    }),
  );
  const answer = JSON.parse(await run("answer-visual", request.request_id, file));
  posts = (await get("/api/posts")).posts;
  const updated = posts.find((p) => p.id === x.id);
  assert.equal(updated.visual_id, answer.visual_id);
  assert.equal(updated.visuals.at(-1).origin, "agent");
  assert.equal(updated.requests.at(-1).status, "done");
  assert.equal(await run("visual-requests"), "");

  // choose-visual adds a version to an existing draft; the agent sees Zacaria's past instructions, and an unknown meme is refused.
  const redo = await (await send("/api/posts", { channel: "linkedin", text: "À refaire" })).json();
  const chosen = JSON.parse(await run("choose-visual", redo.id));
  assert.equal(chosen.reason, "Un bon choix");
  assert.equal(
    (await get("/api/posts")).posts.find((p) => p.id === redo.id).visual_id,
    chosen.visual_id,
  );
  const seen = JSON.parse(readFileSync(join(dir, "claude-input.json"), "utf8"));
  assert.equal(seen.post, "À refaire");
  assert.equal(seen.language, "français");
  assert.deepEqual(
    seen.visual_feedback.map((f) => f.instruction),
    ["mets l'agent à gauche et moi à droite"],
  );
  writeFileSync(
    join(dir, "claude-output.json"),
    JSON.stringify({
      is_error: false,
      structured_output: { template: "meme", data: { image_item_id: "inconnu" }, reason: "Non" },
    }),
  );
  await assert.rejects(
    run("choose-visual", redo.id),
    (e) => e.code === 1 && /meme non disponible/.test(e.stderr),
  );

  // A post not originating in Notion creates and reads back a page once.
  const direct = await (await send("/api/posts", { channel: "x", text: "Direct text" })).json();
  assert.equal((await send(`/me/posts/${direct.id}/validate`, { validated: true })).status, 200);
  const directLine = JSON.parse((await run("prepare")).trim());
  assert.equal(directLine.notion_url, "https://notion.so/created");
  assert.equal(createdPage.properties.Idea.title[0].text.content, "meme-train · Direct text");
  assert.equal(
    createdPage.properties["Evidence URL"].url,
    `${origin}/visuals/${direct.visual_id}.png`,
  );
  // Simulate a previous successful Buffer creation followed by a failed marker call.
  const statePath = join(dir, "state", "route-drafts.json");
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  state[`post:${direct.id}`].buffer_post_id = "already-created";
  writeFileSync(statePath, JSON.stringify(state));
  assert.equal(await run("prepare"), "");
  assert.ok((await get("/api/posts?state=in_buffer")).posts.some((p) => p.id === direct.id));

  // Text corrected after its Buffer draft was made, then validated again: Hermes gets the corrected version, not a silent « in Buffer ».
  const put = (path, body) =>
    fetch(origin + path, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const late = await (await send("/api/posts", { channel: "x", text: "Before" })).json();
  await put(`/api/posts/${late.id}/visual`, { visual_id: null });
  await send(`/api/posts/${late.id}/validate`, { validated: true });
  const bare = JSON.parse((await run("prepare")).trim());
  assert.equal(bare.image_path, null);
  assert.match(bare.note, /sans visuel/);
  assert.equal(createdPage.properties["Evidence URL"], undefined);
  await put(`/api/posts/${late.id}`, { text: "After" });
  await assert.rejects(run("done-post", late.id, "old-draft"), (e) => e.code === 1);
  assert.equal(await run("prepare"), "");
  await send(`/api/posts/${late.id}/validate`, { validated: true });
  const again = JSON.parse((await run("prepare")).trim());
  assert.equal(again.text, "After");
  assert.match(again.note, /old-draft/);
  await run("done-post", late.id, "new-draft");
  assert.equal(await run("prepare"), "");
  assert.equal(
    (await get("/api/posts?state=in_buffer")).posts.find((p) => p.id === late.id).text,
    "After",
  );
});

test("prepare downloads the channel image version", async () => {
  const image = "https://i.imgflip.com/1ur9b0.jpg";
  const created = await send("/api/batches", {
    date: "2026-11-28",
    items: [{ image_url: image, lang: "fr" }],
  });
  assert.equal(created.status, 201);
  const batch = await created.json(),
    id = batch.items[0].id;
  try {
    await send("/me/judgments", { item_id: id, verdict: "funny_postable" });
    const draft = await (await send("/api/posts", { channel: "x", text: "Le post" })).json();
    await assert.rejects(run("choose-visual", draft.id));
    const seen = JSON.parse(readFileSync(join(dir, "claude-input.json"), "utf8"));
    assert.equal(seen.language, "celle de `post`, ou celle du mème repris");
    assert.equal(seen.memes.find((m) => m.image_item_id === id).lang, "fr");
    assert.equal(
      (await send(`/api/to-post/${id}/image`, { channel: "x", image_url: image, lang: "en" }))
        .status,
      200,
    );
    assert.equal(
      (await send(`/api/to-post/${id}/draft`, { channel: "x", text: "English draft" })).status,
      200,
    );
    const line = JSON.parse((await run("prepare")).trim());
    assert.equal(line.kind, "meme");
    assert.match(line.image_path, new RegExp(`${id}-en\\.jpg$`));
    assert.equal(createdPage.properties["Evidence URL"].url, `${origin}/img/${id}-en`);
    assert.ok(readFileSync(line.image_path).length > 0);
  } finally {
    await fetch(origin + `/api/batches/${batch.batch_id}`, { method: "DELETE" });
  }
});
