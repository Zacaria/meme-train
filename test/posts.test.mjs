// Posts tab end to end on a local `wrangler dev`: copywriter post → visuals → new visual → validation → Buffer.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = 8798;
const BASE = `http://localhost:${PORT}`;
const state = mkdtempSync(join(tmpdir(), "meme-train-posts-"));
let dev;

before(async () => {
  execFileSync(
    "npx",
    ["wrangler", "d1", "migrations", "apply", "meme-train", "--local", "--persist-to", state],
    { stdio: "ignore" },
  );
  dev = spawn(
    "npx",
    [
      "wrangler",
      "dev",
      "--port",
      String(PORT),
      "--inspector-port",
      "9231",
      "--persist-to",
      state,
      "--var",
      "ALLOW_NO_ACCESS:1",
      "--local-upstream",
      `localhost:${PORT}`,
    ],
    { stdio: "ignore", detached: true },
  );
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(BASE + "/me/queue")).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("wrangler dev did not start");
});

after(() => {
  if (dev)
    try {
      process.kill(-dev.pid);
    } catch {}
});

const send = (path, body, method = "POST") =>
  fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const get = async (path) => (await fetch(BASE + path)).json();
const TEXT =
  "Le déploiement de Bébé Bonjour est passé de 45 min à 4 min.\nUn seul Worker, plus de build Docker.";

async function pngSize(url) {
  const res = await fetch(BASE + new URL(url, BASE).pathname);
  assert.equal(res.headers.get("content-type"), "image/png");
  const buf = Buffer.from(await res.arrayBuffer());
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

test("a copywriter post arrives with its proposed visuals rendered as PNG", async () => {
  const res = await send("/api/posts", {
    text: TEXT,
    channel: "linkedin",
    source_id: "notion:abc",
  });
  assert.equal(res.status, 201);
  const post = await res.json();
  assert.equal(post.state, "draft");
  assert.equal(post.visuals[0].template, "before_after");
  assert.equal(post.visuals[0].ratio, "4:5");
  assert.equal(post.visual_id, post.visuals[0].id);
  assert.deepEqual(await pngSize(post.image_url), [1080, 1350]);

  const again = await send("/api/posts", {
    text: "autre texte",
    channel: "linkedin",
    source_id: "notion:abc",
  });
  assert.equal(again.status, 200);
  assert.equal((await again.json()).id, post.id);
  assert.equal((await get("/me/queue")).posts_count, 1);
});

test("an external picture is the only visual and invalid images create no post", async () => {
  const image_url = "https://i.imgflip.com/1ur9b0.jpg";
  const body = { text: "Picture", channel: "x", image_url, source_id: "external-picture" };
  const res = await send("/api/posts", body);
  assert.equal(res.status, 201);
  const post = await res.json();
  assert.deepEqual(
    post.visuals.map((v) => [v.template, v.ratio, v.origin, v.data]),
    [["meme", "16:9", "copywriter", {}]],
  );
  assert.equal(post.visual_lang, null);
  assert.equal(
    (await fetch(BASE + new URL(post.image_url).pathname)).headers.get("content-type"),
    "image/jpeg",
  );
  assert.equal(
    (await send("/api/posts", { ...body, source_id: "conflict", visuals: [] })).status,
    400,
  );
  assert.equal(
    (
      await send("/api/posts", {
        ...body,
        source_id: "not-image",
        image_url: "https://example.com/",
      })
    ).status,
    422,
  );
  assert.equal(
    (await get("/api/posts")).posts.some((p) => p.source_id === "not-image"),
    false,
  );
});

test("the copywriter can give its own visual content, and bad input is refused", async () => {
  const own = await (
    await send("/api/posts", {
      text: "My pipeline",
      channel: "x",
      visuals: [
        { template: "flow", data: { title: "My pipeline", steps: ["Idea", "Text", "Visual"] } },
      ],
    })
  ).json();
  assert.deepEqual(
    own.visuals.map((v) => [v.template, v.ratio, v.origin]),
    [["flow", "16:9", "copywriter"]],
  );
  assert.deepEqual(await pngSize(own.image_url), [1200, 675]);
  assert.equal((await send("/api/posts", { text: "", channel: "x" })).status, 400);
  assert.equal((await send("/api/posts", { text: "ok", channel: "tiktok" })).status, 400);
  assert.equal(
    (
      await send("/api/posts", {
        text: "ok",
        channel: "x",
        visuals: [{ template: "flow", data: { title: "t", steps: ["une"] } }],
      })
    ).status,
    400,
  );
});

test("« Demander une nouvelle visu » renders on the spot, keeps history, and queues free-form instructions for an agent", async () => {
  const [post] = (await get("/me/posts")).posts.filter((p) => p.source_id === "notion:abc");
  const v1 = post.visual_id;

  const quick = await (
    await send(`/me/posts/${post.id}/visuals`, {
      template: "before_after",
      ratio: "16:9",
      instruction: "titre : 11 fois plus rapide",
    })
  ).json();
  const latest = quick.visuals.at(-1);
  assert.equal(quick.visual_id, latest.id);
  assert.equal(latest.data.title, "11 fois plus rapide");
  assert.equal(latest.version, post.visuals.length + 1);
  assert.deepEqual(await pngSize(quick.image_url), [1200, 675]);
  assert.deepEqual((await get("/api/visual-requests")).requests, []);

  const asked = await (
    await send(`/me/posts/${post.id}/visuals`, {
      template: "compare",
      ratio: "4:5",
      instruction: "mettre Docker à gauche",
    })
  ).json();
  assert.equal(asked.visuals.at(-1).template, "compare");
  const [request] = (await get("/api/visual-requests")).requests;
  assert.equal(request.instruction, "mettre Docker à gauche");
  assert.equal(request.base.template, "compare");
  assert.match(request.post_text, /45 min/);

  const answered = await (
    await send(`/api/visual-requests/${request.id}/visual`, {
      data: {
        title: "Avant / après le Worker",
        left: { name: "Docker", points: ["Build 40 min"] },
        right: { name: "Worker", points: ["Déploiement 4 min"] },
      },
    })
  ).json();
  assert.equal(answered.visuals.at(-1).origin, "agent");
  assert.equal(answered.visual_id, answered.visuals.at(-1).id);
  assert.deepEqual((await get("/api/visual-requests")).requests, []);
  assert.equal((await send(`/api/visual-requests/${request.id}/visual`, { data: {} })).status, 409);

  const back = await (await send(`/me/posts/${post.id}/visual`, { visual_id: v1 }, "PUT")).json();
  assert.equal(back.visual_id, v1);
  assert.equal(
    (await send(`/me/posts/${post.id}/visuals`, { template: "nope", ratio: "16:9" })).status,
    400,
  );
});

test("validation sends the post to the Buffer circuit, and Hermes marks it in Buffer", async () => {
  const [post] = (await get("/me/posts")).posts.filter((p) => p.source_id === "notion:abc");
  assert.equal((await send(`/api/posts/${post.id}/in-buffer`, {})).status, 409);
  const ok = await (await send(`/me/posts/${post.id}/validate`, { validated: true })).json();
  assert.equal(ok.state, "pending_buffer");
  assert.equal(
    (await send(`/me/posts/${post.id}/visuals`, { template: "flow", ratio: "16:9" })).status,
    409,
  );

  const [pending] = (await get("/api/posts?state=pending_buffer")).posts;
  assert.equal(pending.id, post.id);
  assert.match(
    pending.image_url,
    /^https:\/\/meme-train\.havesomecode\.io\/api\/visuals\/.+\.png$/,
  );
  assert.equal(pending.text, TEXT);

  assert.equal((await send(`/api/posts/${post.id}/in-buffer`, {})).status, 200);
  assert.equal((await get("/api/posts?state=in_buffer")).posts[0].id, post.id);
  assert.equal((await send(`/me/posts/${post.id}/validate`, { validated: false })).status, 409);
});

test("service API edits, visual selection and validation", async () => {
  const invalid = {
    text: "test",
    channel: "x",
    source_id: "missing-image",
    visuals: [{ template: "meme", data: { image_item_id: "missing" }, reason: "choix" }],
  };
  assert.equal((await send("/api/posts", invalid)).status, 400);
  delete invalid.visuals;
  const postRes = await send("/api/posts", invalid);
  assert.equal(postRes.status, 201);
  const post = await postRes.json();
  const created = await (
    await send(`/api/posts/${post.id}/visuals`, {
      template: "meme",
      data: { top: "Before", bottom: "After" },
      reason: "  Bon   choix  ",
    })
  ).json();
  assert.equal(created.visuals.at(-1).origin, "agent");
  assert.equal(created.visuals.at(-1).reason, "Bon choix");
  assert.equal(created.visual_id, created.visuals.at(-1).id);
  const selected = await (
    await send(`/api/posts/${post.id}/visual`, { visual_id: post.visual_id }, "PUT")
  ).json();
  assert.match(selected.image_url, /^https:\/\//);
  const noVisual = await send(`/api/posts/${post.id}/visual`, { visual_id: null }, "PUT");
  assert.equal(noVisual.status, 200);
  assert.equal((await noVisual.json()).visual_lang, null);
  assert.equal((await send(`/api/posts/${post.id}/validate`, { validated: true })).status, 200);
  const unchanged = await (await send(`/api/posts/${post.id}`, { text: " test " }, "PUT")).json();
  assert.equal(unchanged.state, "pending_buffer");
  const changed = await (await send(`/api/posts/${post.id}`, { text: " corrigé " }, "PUT")).json();
  assert.equal(changed.state, "draft");
  assert.equal(changed.validated_at, null);
  await send(`/api/posts/${post.id}/validate`, { validated: true });
  assert.equal(
    (await get("/api/posts?state=pending_buffer")).posts.find((p) => p.id === post.id).text,
    "corrigé",
  );
  await send(`/api/posts/${post.id}/in-buffer`, {});
  assert.equal((await send(`/api/posts/${post.id}`, { text: "nouveau" }, "PUT")).status, 409);
});

test("a validated meme becomes a post's visual without captions, and is used up once the post is in Buffer", async () => {
  const batch = await (
    await send("/api/batches", {
      date: "2026-12-14",
      items: [{ image_url: "https://i.imgflip.com/1ur9b0.jpg", title: "Mème", lang: "en" }],
    })
  ).json();
  const item = batch.items[0].id;
  await send("/me/judgments", {
    item_id: item,
    verdict: "funny_postable",
    channels: ["linkedin", "x"],
  });
  const post = await (
    await send("/api/posts", {
      text: "Un post",
      channel: "x",
      visuals: [
        { template: "meme", data: { image_item_id: item }, reason: "Même idée que le post." },
      ],
    })
  ).json();
  assert.deepEqual(
    post.visuals.map((v) => [v.origin, v.reason, v.data]),
    [["agent", "Même idée que le post.", { image_item_id: item }]],
  );
  const bytes = async (path) => {
    const res = await fetch(BASE + new URL(path, BASE).pathname);
    return [res.headers.get("content-type"), Buffer.from(await res.arrayBuffer())];
  };
  assert.deepEqual(
    await bytes(post.image_url),
    await bytes(`/api/img/${item}`),
    "the meme leaves as is, without the charter frame",
  );
  const titled = await (
    await send(`/me/posts/${post.id}/visuals`, {
      template: "meme",
      ratio: "16:9",
      instruction: "titre : The link",
    })
  ).json();
  assert.deepEqual(await pngSize(titled.image_url), [1200, 675]);
  await send(`/me/posts/${post.id}/visual`, { visual_id: post.visual_id }, "PUT");
  await send(`/api/posts/${post.id}/validate`, { validated: true });
  assert.equal((await get("/api/to-post?channel=x")).items.length, 1);
  await send(`/api/posts/${post.id}/in-buffer`, {});
  assert.deepEqual(
    (await get("/api/to-post")).items.map((i) => i.channels),
    [["linkedin"]],
  );
});

test("visual language is checked on submission and validation", async () => {
  const french = { template: "meme", data: { top: "Le recrutement", bottom: "Les équipes" } };
  const made = await send("/api/posts", { text: "hello", channel: "x", visuals: [french] });
  assert.equal(made.status, 201);
  const post = await made.json();
  assert.equal(post.visual_lang, "fr");
  assert.equal((await send(`/me/posts/${post.id}/validate`, { validated: true })).status, 200);

  const english = { template: "meme", data: { top: "The team", bottom: "The code" } };
  assert.equal(
    (await send("/api/posts", { text: "bonjour", channel: "linkedin", visuals: [english] })).status,
    400,
  );
  const linked = await (
    await send("/api/posts", { text: "bonjour", channel: "linkedin", visuals: [french] })
  ).json();
  assert.equal(
    (
      await send(`/me/posts/${linked.id}/visuals`, {
        template: "meme",
        ratio: "4:5",
        instruction: "titre : The team and the code",
      })
    ).status,
    201,
  );
  const refused = await send(`/me/posts/${linked.id}/validate`, { validated: true });
  assert.equal(refused.status, 409);
  assert.match((await refused.json()).error, /visuel est en anglais/);
  await send(`/me/posts/${linked.id}/visual`, { visual_id: linked.visual_id }, "PUT");
  assert.equal((await send(`/me/posts/${linked.id}/validate`, { validated: true })).status, 200);

  const batch = await (
    await send("/api/batches", {
      date: "2026-11-29",
      items: [{ image_url: "https://i.imgflip.com/1ur9b0.jpg", lang: "fr" }],
    })
  ).json();
  try {
    const item = batch.items[0].id;
    const res = await send("/api/posts", {
      text: "hello",
      channel: "x",
      visuals: [{ template: "meme", data: { image_item_id: item } }],
    });
    assert.equal(res.status, 201);
    const memePost = await res.json();
    assert.equal(memePost.visual_lang, "fr");
    assert.equal(
      (await send(`/api/posts/${memePost.id}/validate`, { validated: true })).status,
      200,
    );
    const bad = await send("/api/posts", {
      text: "hello",
      channel: "x",
      visuals: [{ template: "meme", data: { image_item_id: item, title: "The team" } }],
    });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /no image in the language/);
    const listed = (await get("/api/posts")).posts.find((p) => p.id === memePost.id);
    assert.equal(listed.visual_lang, "fr");
    assert.ok(
      !("source_url" in listed) &&
        !("lang" in listed) &&
        !("item_source_url" in listed) &&
        !("item_lang" in listed),
    );
  } finally {
    await fetch(BASE + `/api/batches/${batch.batch_id}`, { method: "DELETE" });
  }
});

test("the page loads the feedback widget under a CSP limited to feedback and Turnstile", async () => {
  const res = await fetch(BASE + "/");
  const csp = res.headers.get("content-security-policy");
  const html = await res.text();
  assert.match(
    html,
    /<script nonce="[^"]+" src="https:\/\/havesome-feedback\.havesomecode\.io\/widget\.js" data-project="meme-train"/,
  );
  const nonce = csp.match(/'nonce-([^']+)'/)[1];
  assert.ok(html.includes(`nonce="${nonce}"`));
  const origins = new Set(csp.match(/https:\/\/[^\s;]+/g));
  assert.deepEqual([...origins].sort(), [
    "https://challenges.cloudflare.com",
    "https://havesome-feedback.havesomecode.io",
  ]);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
});
