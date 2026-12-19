import { UI_HTML } from "./ui.js";

const VERDICTS = ["nope", "funny", "funny_postable"];
const MAX_ITEMS = 10;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const HOST = "meme-train.havesomecode.io";
const MAX_QUICK = 6;
const MAX_QUICK_LEN = 80;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
    const denied = await checkAccess(request, env, url, isApi ? env.ACCESS_AUD_API : env.ACCESS_AUD_UI);
    if (denied) return denied;
    try {
      return await route(request, env, url);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error(err);
      return json({ error: "internal_error" }, 500);
    }
  },
};

async function route(request, env, url) {
  const { pathname } = url;
  const m = request.method;

  // Comm & X (service token)
  if (pathname === "/api/batches" && m === "POST") return createBatch(request, env);
  if (pathname === "/api/feedback" && m === "GET") return listFeedback(env, url);
  if (pathname === "/api/to-post" && m === "GET") return toPost(env, true);
  const usedApi = pathname.match(/^\/api\/to-post\/([\w-]+)\/used$/);
  if (usedApi && m === "POST") return markUsed(env, usedApi[1]);
  const imgApi = pathname.match(/^\/api\/img\/([\w-]+)$/);
  if (imgApi && m === "GET") return image(env, imgApi[1]);
  const del = pathname.match(/^\/api\/batches\/(\d{4}-\d{2}-\d{2})$/);
  if (del && m === "DELETE") return deleteBatch(env, del[1]);

  // Zacaria (Access, email)
  if (pathname === "/" && m === "GET") {
    return new Response(UI_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
  }
  if (pathname === "/me/queue" && m === "GET") return queue(env);
  if (pathname === "/me/judgments" && m === "POST") return judge(request, env);
  if (pathname === "/me/settings" && m === "GET") return json({ quick_comments: await quickComments(env) });
  if (pathname === "/me/settings" && m === "PUT") return saveSettings(request, env);
  if (pathname === "/me/to-post" && m === "GET") return toPost(env, false);
  const usedMe = pathname.match(/^\/me\/to-post\/([\w-]+)\/used$/);
  if (usedMe && m === "POST") return markUsed(env, usedMe[1]);
  const img = pathname.match(/^\/img\/([\w-]+)$/);
  if (img && m === "GET") return image(env, img[1]);

  return json({ error: "not_found" }, 404);
}

async function createBatch(request, env) {
  const body = await readJson(request);
  const date = body.date;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, "date must be YYYY-MM-DD");
  const items = body.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_ITEMS) throw new HttpError(400, `items must hold 1 to ${MAX_ITEMS} memes`);
  items.forEach((it, i) => {
    if (!it || typeof it.image_url !== "string" || !/^https:\/\//.test(it.image_url)) throw new HttpError(400, `items[${i}].image_url must be an https URL`);
    for (const k of ["title", "caption"]) {
      if (it[k] !== undefined && typeof it[k] !== "string") throw new HttpError(400, `items[${i}].${k} must be a string`);
    }
  });
  if (await env.DB.prepare("SELECT 1 FROM batches WHERE date = ?").bind(date).first()) {
    throw new HttpError(409, "a batch already exists for this date; DELETE it first");
  }

  const stored = [];
  for (const [i, it] of items.entries()) {
    const res = await fetch(it.image_url, { headers: { "user-agent": "meme-train/1" } });
    if (!res.ok) throw new HttpError(422, `items[${i}].image_url answered ${res.status}`);
    const type = (res.headers.get("content-type") || "").split(";")[0].trim();
    if (!type.startsWith("image/")) throw new HttpError(422, `items[${i}].image_url is not an image (${type || "no content-type"})`);
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength > MAX_IMAGE_BYTES) throw new HttpError(422, `items[${i}] image is larger than 10 MB`);
    const id = crypto.randomUUID();
    await env.IMAGES.put(id, bytes, { httpMetadata: { contentType: type } });
    stored.push({ id, position: i, title: it.title || "", caption: it.caption || "", source_url: it.image_url, content_type: type });
  }

  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO batches (date, created_at) VALUES (?, ?)").bind(date, now),
    ...stored.map((s) =>
      env.DB.prepare("INSERT INTO items (id, date, position, title, caption, source_url, content_type) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(s.id, date, s.position, s.title, s.caption, s.source_url, s.content_type),
    ),
  ]);
  return json({ date, items: stored.map(({ id, position, title, caption, source_url }) => ({ id, position, title, caption, image_url: source_url })) }, 201);
}

async function listFeedback(env, url) {
  const since = url.searchParams.get("since") || "1970-01-01T00:00:00.000Z";
  if (Number.isNaN(Date.parse(since))) throw new HttpError(400, "since must be an ISO 8601 timestamp");
  const { results } = await env.DB.prepare(
    `SELECT i.id AS item_id, i.date, i.position, i.title, i.caption, i.source_url AS image_url, j.verdict, j.tags, j.comment, j.judged_at
     FROM judgments j JOIN items i ON i.id = j.item_id
     WHERE j.judged_at > ? ORDER BY j.judged_at`,
  ).bind(new Date(since).toISOString()).all();
  return json({ feedback: results.map((r) => ({ ...r, tags: JSON.parse(r.tags) })) });
}

async function deleteBatch(env, date) {
  const { results } = await env.DB.prepare("SELECT id FROM items WHERE date = ?").bind(date).all();
  const found = await env.DB.prepare("SELECT 1 FROM batches WHERE date = ?").bind(date).first();
  if (!found) throw new HttpError(404, "no batch for this date");
  if (results.length) await env.IMAGES.delete(results.map((r) => r.id));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM judgments WHERE item_id IN (SELECT id FROM items WHERE date = ?)").bind(date),
    env.DB.prepare("DELETE FROM items WHERE date = ?").bind(date),
    env.DB.prepare("DELETE FROM batches WHERE date = ?").bind(date),
  ]);
  return json({ deleted: date, items: results.length });
}

// Every unswiped meme, oldest batch first: missed days stack up.
async function queue(env) {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.date, i.title, i.caption FROM items i LEFT JOIN judgments j ON j.item_id = i.id
     WHERE j.item_id IS NULL ORDER BY i.date, i.position`,
  ).all();
  const { n } = await env.DB.prepare("SELECT COUNT(*) AS n FROM judgments WHERE verdict = 'funny_postable' AND used_at IS NULL").first();
  return json({ items: results, quick_comments: await quickComments(env), to_post_count: n });
}

// Memes whose current verdict is ↗ and that no post (or Zacaria) has used yet. Used marks survive a re-judgment.
async function toPost(env, forApi) {
  const { results } = await env.DB.prepare(
    `SELECT i.id AS item_id, i.date, i.title, i.caption, i.source_url, j.tags, j.comment, j.judged_at
     FROM judgments j JOIN items i ON i.id = j.item_id
     WHERE j.verdict = 'funny_postable' AND j.used_at IS NULL ORDER BY j.judged_at`,
  ).all();
  const items = results.map(({ source_url, tags, ...r }) => ({
    ...r,
    tags: JSON.parse(tags),
    image_url: forApi ? `https://${HOST}/api/img/${r.item_id}` : `/img/${r.item_id}`,
    ...(forApi ? { source_url } : {}),
  }));
  return json({ items });
}

async function markUsed(env, id) {
  const now = new Date().toISOString();
  const res = await env.DB.prepare("UPDATE judgments SET used_at = COALESCE(used_at, ?) WHERE item_id = ? AND verdict = 'funny_postable'").bind(now, id).run();
  if (!res.meta.changes) throw new HttpError(404, "no ↗ meme with this id");
  return json({ item_id: id, used: true });
}

async function quickComments(env) {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'quick_comments'").first();
  return row ? JSON.parse(row.value) : [];
}

async function saveSettings(request, env) {
  const body = await readJson(request);
  const list = body.quick_comments;
  if (!Array.isArray(list) || list.length > MAX_QUICK) throw new HttpError(400, `quick_comments must be a list of at most ${MAX_QUICK} texts`);
  const clean = list.map((t) => (typeof t === "string" ? t.trim() : "")).filter(Boolean);
  if (clean.some((t) => t.length > MAX_QUICK_LEN)) throw new HttpError(400, `each quick comment is at most ${MAX_QUICK_LEN} characters`);
  await env.DB.prepare(
    "INSERT INTO settings (key, value) VALUES ('quick_comments', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).bind(JSON.stringify(clean)).run();
  return json({ quick_comments: clean });
}

async function judge(request, env) {
  const body = await readJson(request);
  if (typeof body.item_id !== "string") throw new HttpError(400, "item_id is required");
  if (!VERDICTS.includes(body.verdict)) throw new HttpError(400, `verdict must be one of ${VERDICTS.join(", ")}`);
  const comment = typeof body.comment === "string" ? body.comment.slice(0, 2000) : "";
  const tags = body.tags === undefined ? [] : body.tags;
  if (!Array.isArray(tags) || tags.length > MAX_QUICK || tags.some((t) => typeof t !== "string" || !t || t.length > MAX_QUICK_LEN)) {
    throw new HttpError(400, "tags must be a list of quick-comment texts");
  }
  if (!(await env.DB.prepare("SELECT 1 FROM items WHERE id = ?").bind(body.item_id).first())) throw new HttpError(404, "unknown item");
  const judgedAt = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO judgments (item_id, verdict, tags, comment, judged_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(item_id) DO UPDATE SET verdict = excluded.verdict, tags = excluded.tags, comment = excluded.comment, judged_at = excluded.judged_at`,
  ).bind(body.item_id, body.verdict, JSON.stringify(tags), comment, judgedAt).run();
  return json({ item_id: body.item_id, verdict: body.verdict, tags, comment, judged_at: judgedAt });
}

async function image(env, id) {
  const obj = await env.IMAGES.get(id);
  if (!obj) return json({ error: "not_found" }, 404);
  return new Response(obj.body, {
    headers: { "content-type": obj.httpMetadata?.contentType || "application/octet-stream", "cache-control": "private, max-age=86400" },
  });
}

// --- Cloudflare Access: verify the JWT Access puts on every request it lets through.

let certs = null;

async function checkAccess(request, env, url, aud) {
  if (env.ALLOW_NO_ACCESS === "1" && ["localhost", "127.0.0.1"].includes(url.hostname)) return null;
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token || !(await validJwt(token, env, aud))) return json({ error: "forbidden" }, 403);
  return null;
}

async function validJwt(token, env, aud) {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  let header, payload;
  try {
    header = JSON.parse(b64text(parts[0]));
    payload = JSON.parse(b64text(parts[1]));
  } catch {
    return false;
  }
  if (header.alg !== "RS256") return false;
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) return false;
  if (payload.iss !== `https://${env.ACCESS_TEAM}`) return false;
  if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) return false;

  let key = (await loadCerts(env, false)).find((k) => k.kid === header.kid);
  if (!key) key = (await loadCerts(env, true)).find((k) => k.kid === header.kid);
  if (!key) return false;
  const cryptoKey = await crypto.subtle.importKey("jwk", key, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, b64bytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
}

async function loadCerts(env, refresh) {
  if (!certs || refresh) {
    const res = await fetch(`https://${env.ACCESS_TEAM}/cdn-cgi/access/certs`);
    certs = (await res.json()).keys || [];
  }
  return certs;
}

function b64bytes(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "="));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function b64text(s) {
  return new TextDecoder().decode(b64bytes(s));
}

// --- helpers

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "body must be JSON");
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
