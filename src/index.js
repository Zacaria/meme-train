import { UI_HTML } from "./ui.js";
import { channelLang, imageLang, imageKey } from "./lang.js";
import { HttpError, json, readJson, downloadImage } from "./http.js";
import {
  answerVisualRequest,
  createPost,
  listPosts,
  listVisualRequests,
  markPostInBuffer,
  postsCount,
  requestVisual,
  selectVisual,
  updateText,
  validatePost,
  visualPng,
} from "./posts.js";

const VERDICTS = ["nope", "funny", "funny_postable"];
const MAX_ITEMS = 10;
const HOST = "meme-train.havesomecode.io";
const MAX_QUICK = 6;
const MAX_QUICK_LEN = 80;
const MAX_CHANNELS = 8;
const MAX_CHANNEL_LEN = 30;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
    const denied = await checkAccess(
      request,
      env,
      url,
      isApi ? env.ACCESS_AUD_API : env.ACCESS_AUD_UI,
    );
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
  if (pathname === "/api/batch-requests" && m === "POST") return createBatchRequest(request, env);
  if (pathname === "/api/batch-requests" && m === "GET") return listBatchRequests(env, url);
  if (pathname === "/api/pending" && m === "GET") return pending(env);
  if (pathname === "/api/feedback" && m === "GET") return listFeedback(env, url);
  if (pathname === "/api/to-post" && m === "GET") return toPost(env, url, true);
  if (pathname === "/api/to-post/drafts" && m === "GET") return listDrafts(env, url);
  const imageVersion = pathname.match(/^\/api\/to-post\/([\w-]+)\/image$/);
  if (imageVersion && m === "POST") return saveImage(request, env, imageVersion[1]);
  const draftApi = pathname.match(/^\/api\/to-post\/([\w-]+)\/draft$/);
  if (draftApi && m === "POST") return saveDraft(request, env, draftApi[1]);
  const bufferApi = pathname.match(/^\/api\/to-post\/([\w-]+)\/in-buffer$/);
  if (bufferApi && m === "POST") return markInBuffer(request, env, bufferApi[1]);
  const usedApi = pathname.match(/^\/api\/to-post\/([\w-]+)\/used$/);
  if (usedApi && m === "POST") return markUsed(request, env, usedApi[1]);
  const imgApi = pathname.match(/^\/api\/img\/([\w-]+)$/);
  if (imgApi && m === "GET") return image(env, imgApi[1]);
  if (pathname === "/api/posts" && m === "POST") return createPost(request, env);
  if (pathname === "/api/posts" && m === "GET") return listPosts(env, url, true);
  const postApi = pathname.match(/^\/api\/posts\/([\w-]+)(?:\/(visuals|visual|validate))?$/);
  if (postApi && !postApi[2] && m === "PUT") return updateText(request, env, postApi[1]);
  if (postApi && postApi[2] === "visuals" && m === "POST")
    return requestVisual(request, env, postApi[1], true);
  if (postApi && postApi[2] === "visual" && m === "PUT")
    return selectVisual(request, env, postApi[1], true);
  if (postApi && postApi[2] === "validate" && m === "POST")
    return validatePost(request, env, postApi[1], true);
  const postBuffer = pathname.match(/^\/api\/posts\/([\w-]+)\/in-buffer$/);
  if (postBuffer && m === "POST") return markPostInBuffer(env, postBuffer[1]);
  if (pathname === "/api/visual-requests" && m === "GET") return listVisualRequests(env, url);
  const answer = pathname.match(/^\/api\/visual-requests\/([\w-]+)\/visual$/);
  if (answer && m === "POST") return answerVisualRequest(request, env, answer[1]);
  const visualApi = pathname.match(/^\/api\/visuals\/([\w-]+)\.png$/);
  if (visualApi && m === "GET") return visualPng(env, visualApi[1]);
  const del = pathname.match(/^\/api\/batches\/([\w-]+)$/);
  if (del && m === "DELETE") return deleteBatch(env, del[1]);

  // Zacaria (Access, email)
  if (pathname === "/" && m === "GET") return page();
  if (pathname === "/me/queue" && m === "GET") return queue(env);
  if (pathname === "/me/batch-requests" && m === "POST") return createBatchRequest(request, env);
  if (pathname === "/me/batch-requests" && m === "GET") return listBatchRequests(env, url, true);
  if (pathname === "/me/judgments" && m === "POST") return judge(request, env);
  const redo = pathname.match(/^\/me\/items\/([\w-]+)\/redo$/);
  if (redo && m === "POST") return redoItem(request, env, redo[1]);
  const chanMe = pathname.match(/^\/me\/judgments\/([\w-]+)\/channels$/);
  if (chanMe && m === "PUT") return changeChannels(request, env, chanMe[1]);
  if (pathname === "/me/settings" && m === "GET")
    return json({ quick_comments: await quickComments(env), channels: await channelList(env) });
  if (pathname === "/me/settings" && m === "PUT") return saveSettings(request, env);
  if (pathname === "/me/to-post" && m === "GET") return toPost(env, url, false);
  const usedMe = pathname.match(/^\/me\/to-post\/([\w-]+)\/used$/);
  if (usedMe && m === "POST") return markUsed(request, env, usedMe[1]);
  if (pathname === "/me/posts" && m === "GET") return listPosts(env, url, false);
  const postMe = pathname.match(/^\/me\/posts\/([\w-]+)\/(visuals|visual|validate)$/);
  if (postMe && postMe[2] === "visuals" && m === "POST")
    return requestVisual(request, env, postMe[1]);
  if (postMe && postMe[2] === "visual" && m === "PUT") return selectVisual(request, env, postMe[1]);
  if (postMe && postMe[2] === "validate" && m === "POST")
    return validatePost(request, env, postMe[1]);
  const visualMe = pathname.match(/^\/visuals\/([\w-]+)\.png$/);
  if (visualMe && m === "GET") return visualPng(env, visualMe[1]);
  const img = pathname.match(/^\/img\/([\w-]+)$/);
  if (img && m === "GET") return image(env, img[1]);

  return json({ error: "not_found" }, 404);
}

// The page's only third parties: the havesome-feedback widget (script, form iframe) and Turnstile inside it.
const FEEDBACK = "https://havesome-feedback.havesomecode.io";
const TURNSTILE = "https://challenges.cloudflare.com";

function page() {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' ${FEEDBACK} ${TURNSTILE}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    `connect-src 'self' ${FEEDBACK}`,
    `frame-src ${FEEDBACK} ${TURNSTILE}`,
    "worker-src 'self' blob:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
  return new Response(UI_HTML.replaceAll("<script", `<script nonce="${nonce}"`), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": csp,
    },
  });
}

async function createBatch(request, env) {
  const body = await readJson(request);
  const date = body.date;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new HttpError(400, "date must be YYYY-MM-DD");
  const items = body.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_ITEMS)
    throw new HttpError(400, `items must hold 1 to ${MAX_ITEMS} memes`);
  items.forEach((it, i) => {
    if (!it || typeof it.image_url !== "string" || !/^https:\/\//.test(it.image_url))
      throw new HttpError(400, `items[${i}].image_url must be an https URL`);
    if (it.lang !== undefined && !["fr", "en"].includes(it.lang))
      throw new HttpError(400, `items[${i}].lang must be fr or en`);
    for (const k of ["title", "caption"]) {
      if (it[k] !== undefined && typeof it[k] !== "string")
        throw new HttpError(400, `items[${i}].${k} must be a string`);
    }
  });
  if (body.request_id !== undefined && typeof body.request_id !== "string")
    throw new HttpError(400, "request_id must be a string");
  const requestId = body.request_id === undefined ? null : body.request_id;
  if (requestId !== null) {
    const row = await env.DB.prepare("SELECT status FROM batch_requests WHERE id = ?")
      .bind(requestId)
      .first();
    if (!row) throw new HttpError(404, "unknown request_id");
    if (row.status !== "pending") throw new HttpError(409, "request already fulfilled");
  } else if (await env.DB.prepare("SELECT 1 FROM batches WHERE id = ?").bind(date).first()) {
    throw new HttpError(409, "a batch already exists for this date; DELETE it first");
  }
  const batchId = requestId === null ? date : crypto.randomUUID();

  const stored = [];
  for (const [i, it] of items.entries()) {
    const { bytes, type } = await downloadImage(
      it.image_url,
      `items[${i}].image_url`,
      `items[${i}]`,
    );
    const id = crypto.randomUUID();
    await env.IMAGES.put(id, bytes, { httpMetadata: { contentType: type } });
    stored.push({
      id,
      position: i,
      title: it.title || "",
      caption: it.caption || "",
      source_url: it.image_url,
      content_type: type,
      lang: it.lang ?? null,
    });
  }

  const now = new Date().toISOString();
  try {
    await env.DB.batch([
      requestId === null
        ? env.DB.prepare(
            "INSERT INTO batches (id, date, request_id, created_at) VALUES (?, ?, ?, ?)",
          ).bind(batchId, date, requestId, now)
        : env.DB.prepare(
            "INSERT INTO batches (id, date, request_id, created_at) SELECT ?, ?, id, ? FROM batch_requests WHERE id = ? AND status = 'pending'",
          ).bind(batchId, date, now, requestId),
      ...stored.map((s) =>
        env.DB.prepare(
          "INSERT INTO items (id, batch_id, position, title, caption, source_url, content_type, lang) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        ).bind(s.id, batchId, s.position, s.title, s.caption, s.source_url, s.content_type, s.lang),
      ),
      ...(requestId === null
        ? []
        : [
            env.DB.prepare(
              "UPDATE batch_requests SET status='fulfilled', fulfilled_at=?, batch_id=? WHERE id=? AND status='pending'",
            ).bind(now, batchId, requestId),
          ]),
    ]);
  } catch (error) {
    await env.IMAGES.delete(stored.map((s) => s.id));
    if (
      requestId !== null &&
      (
        await env.DB.prepare("SELECT status FROM batch_requests WHERE id = ?")
          .bind(requestId)
          .first()
      )?.status === "fulfilled"
    )
      throw new HttpError(409, "request already fulfilled");
    if (
      requestId === null &&
      (await env.DB.prepare("SELECT 1 FROM batches WHERE id = ?").bind(date).first())
    )
      throw new HttpError(409, "a batch already exists for this date; DELETE it first");
    throw error;
  }
  return json(
    {
      batch_id: batchId,
      date,
      request_id: requestId,
      items: stored.map(({ id, position, title, caption, source_url }) => ({
        id,
        position,
        title,
        caption,
        image_url: source_url,
      })),
    },
    201,
  );
}

async function createBatchRequest(request, env) {
  const body = await readJson(request);
  if (!body || (body.theme !== undefined && typeof body.theme !== "string"))
    throw new HttpError(400, "theme must be a string");
  const theme = (body.theme ?? "").trim();
  if (theme.length > 500) throw new HttpError(400, "theme must be at most 500 characters");
  return insertBatchRequest(env, theme);
}

async function redoItem(request, env, itemId) {
  const body = await readJson(request);
  const instruction =
    typeof body?.instruction === "string" ? body.instruction.replace(/\s+/g, " ").trim() : "";
  if (!instruction || instruction.length > 2000)
    throw new HttpError(400, "instruction must be 1 to 2000 characters");
  const item = await env.DB.prepare("SELECT title FROM items WHERE id = ?").bind(itemId).first();
  if (!item) throw new HttpError(404, "unknown item");
  return insertBatchRequest(
    env,
    `Refaire « ${item.title || "mème sans titre"} » : ${instruction}`,
    itemId,
  );
}

async function insertBatchRequest(env, theme, item_id = null) {
  const request_id = crypto.randomUUID();
  const requested_at = new Date().toISOString();
  const inserted = await env.DB.prepare(
    "INSERT INTO batch_requests (id, theme, status, requested_at, item_id) SELECT ?, ?, 'pending', ?, ? WHERE ? IS NULL OR NOT EXISTS (SELECT 1 FROM batch_requests WHERE item_id = ? AND status = 'pending')",
  )
    .bind(request_id, theme, requested_at, item_id, item_id, item_id)
    .run();
  if (!inserted.meta.changes) throw new HttpError(409, "redo already pending");
  let webhook = "off";
  if (env.BATCH_REQUEST_WEBHOOK_URL && env.BATCH_REQUEST_WEBHOOK_SECRET) {
    try {
      const payload = JSON.stringify({
        request_id,
        theme,
        requested_at,
        ...(item_id === null ? {} : { item_id, image_url: `https://${HOST}/api/img/${item_id}` }),
      });
      const encoder = new TextEncoder();
      const key = await crypto.subtle.importKey(
        "raw",
        encoder.encode(env.BATCH_REQUEST_WEBHOOK_SECRET),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
      const hex = Array.from(new Uint8Array(signature), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      const response = await fetch(env.BATCH_REQUEST_WEBHOOK_URL, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "X-Meme-Train-Signature": `sha256=${hex}`,
          "X-Hub-Signature-256": `sha256=${hex}`,
        },
        body: payload,
        signal: AbortSignal.timeout(5000),
      });
      webhook = response.ok ? "sent" : "failed";
      if (!response.ok) console.error("batch request webhook failed", response.status);
    } catch (error) {
      webhook = "failed";
      console.error("batch request webhook failed", error);
    }
  }
  await env.DB.prepare("UPDATE batch_requests SET webhook = ? WHERE id = ?")
    .bind(webhook, request_id)
    .run();
  return json(
    {
      request_id,
      theme,
      status: "pending",
      requested_at,
      webhook,
      ...(item_id === null ? {} : { item_id }),
    },
    201,
  );
}

async function listBatchRequests(env, url, recent = false) {
  const status = url.searchParams.get("status");
  if (!recent && status !== null && !["pending", "fulfilled"].includes(status))
    throw new HttpError(400, "invalid status");
  const query = `SELECT id AS request_id, theme, status, requested_at, fulfilled_at, batch_id, item_id FROM batch_requests${!recent && status !== null ? " WHERE status = ?" : ""} ORDER BY requested_at ${recent ? "DESC" : "ASC"}, rowid ${recent ? "DESC" : "ASC"}${recent ? " LIMIT 10" : ""}`;
  const statement = env.DB.prepare(query);
  const { results } = await (!recent && status !== null ? statement.bind(status) : statement).all();
  return json({
    requests: results.map((r) => ({
      ...r,
      image_url: r.item_id ? `https://${HOST}/api/img/${r.item_id}` : null,
    })),
  });
}

async function listFeedback(env, url) {
  const since = url.searchParams.get("since") || "1970-01-01T00:00:00.000Z";
  if (Number.isNaN(Date.parse(since)))
    throw new HttpError(400, "since must be an ISO 8601 timestamp");
  const { results } = await env.DB.prepare(
    `SELECT i.id AS item_id, b.date, b.id AS batch_id, i.position, i.title, i.caption, i.source_url AS image_url, j.verdict, j.tags, j.comment, j.judged_at
     FROM judgments j JOIN items i ON i.id = j.item_id JOIN batches b ON b.id = i.batch_id
     WHERE j.judged_at > ? ORDER BY j.judged_at`,
  )
    .bind(new Date(since).toISOString())
    .all();
  const targeted = await targetedChannels(env);
  return json({
    feedback: results.map((r) => ({
      ...r,
      tags: JSON.parse(r.tags),
      channels: r.verdict === "funny_postable" ? targeted.get(r.item_id) || [] : [],
    })),
  });
}

async function deleteBatch(env, id) {
  const { results } = await env.DB.prepare("SELECT id FROM items WHERE batch_id = ?")
    .bind(id)
    .all();
  const found = await env.DB.prepare("SELECT 1 FROM batches WHERE id = ?").bind(id).first();
  if (!found) throw new HttpError(404, "no batch for this id");
  const { results: versions } = await env.DB.prepare(
    "SELECT item_id, lang FROM item_images WHERE item_id IN (SELECT id FROM items WHERE batch_id = ?)",
  )
    .bind(id)
    .all();
  if (results.length)
    await env.IMAGES.delete([
      ...results.map((r) => r.id),
      ...versions.map((r) => `${r.item_id}-${r.lang}`),
    ]);
  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM item_images WHERE item_id IN (SELECT id FROM items WHERE batch_id = ?)",
    ).bind(id),
    env.DB.prepare(
      "DELETE FROM judgment_channels WHERE item_id IN (SELECT id FROM items WHERE batch_id = ?)",
    ).bind(id),
    env.DB.prepare(
      "DELETE FROM judgments WHERE item_id IN (SELECT id FROM items WHERE batch_id = ?)",
    ).bind(id),
    env.DB.prepare("DELETE FROM items WHERE batch_id = ?").bind(id),
    env.DB.prepare("DELETE FROM batches WHERE id = ?").bind(id),
  ]);
  return json({ deleted: id, items: results.length });
}

// How many memes still wait for Zacaria's swipe, and the date of the oldest one.
async function pending(env) {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS count, MIN(b.date) AS oldest_date FROM items i JOIN batches b ON b.id = i.batch_id
     LEFT JOIN judgments j ON j.item_id = i.id WHERE j.item_id IS NULL AND NOT EXISTS (SELECT 1 FROM batch_requests r WHERE r.item_id = i.id)`,
  ).first();
  return json({ count: row.count, oldest_date: row.oldest_date });
}

// Every unswiped meme, oldest batch first: missed days stack up.
async function queue(env) {
  const { results } = await env.DB.prepare(
    `SELECT i.id, b.date, i.title, i.caption FROM items i JOIN batches b ON b.id = i.batch_id LEFT JOIN judgments j ON j.item_id = i.id
     WHERE j.item_id IS NULL AND NOT EXISTS (SELECT 1 FROM batch_requests r WHERE r.item_id = i.id) ORDER BY b.date, b.created_at, i.position`,
  ).all();
  const { n } = await env.DB.prepare(
    `SELECT COUNT(DISTINCT j.item_id) AS n FROM judgments j JOIN judgment_channels jc ON jc.item_id = j.item_id AND jc.used_at IS NULL
     JOIN channels c ON c.id = jc.channel WHERE j.verdict = 'funny_postable'`,
  ).first();
  return json({
    items: results,
    quick_comments: await quickComments(env),
    channels: await channelList(env),
    to_post_count: n,
    posts_count: await postsCount(env),
  });
}

// Memes whose current verdict is ↗ and that still have a channel to post on. `channels` lists the channels left
// for each meme; ?channel=<id> keeps only the memes still to post there. Used marks survive a re-judgment.
async function toPost(env, url, forApi) {
  const channel = url.searchParams.get("channel");
  if (channel !== null && !(await channelList(env)).some((c) => c.id === channel))
    throw new HttpError(400, "unknown channel");
  const { results } = await env.DB.prepare(
    `SELECT i.id AS item_id, b.date, b.id AS batch_id, i.title, i.caption, i.source_url, i.lang, j.tags, j.comment, j.judged_at, jc.channel,
       (SELECT r.theme FROM batch_requests r WHERE r.item_id = i.id AND r.status = 'pending' LIMIT 1) AS redo
     FROM judgments j JOIN items i ON i.id = j.item_id JOIN batches b ON b.id = i.batch_id
     JOIN judgment_channels jc ON jc.item_id = j.item_id AND jc.used_at IS NULL JOIN channels c ON c.id = jc.channel
     WHERE j.verdict = 'funny_postable' ORDER BY j.judged_at, i.id, c.position`,
  ).all();
  const { results: versions } = await env.DB.prepare("SELECT item_id, lang FROM item_images").all();
  const versionKeys = new Set(versions.map((v) => `${v.item_id}-${v.lang}`));
  const byItem = new Map();
  for (const { source_url, lang, tags, channel: ch, ...r } of results) {
    if (!byItem.has(r.item_id)) {
      byItem.set(r.item_id, {
        ...r,
        tags: JSON.parse(tags),
        channels: [],
        lang: imageLang(source_url, lang),
        images: {},
        image_url: forApi ? `https://${HOST}/api/img/${r.item_id}` : `/img/${r.item_id}`,
        ...(forApi ? { source_url } : {}),
      });
    }
    const item = byItem.get(r.item_id);
    item.channels.push(ch);
    const version = `${r.item_id}-${channelLang(ch)}`;
    const key = versionKeys.has(version)
      ? version
      : item.lang === channelLang(ch)
        ? r.item_id
        : null;
    item.images[ch] = key ? (forApi ? `https://${HOST}/api/img/${key}` : `/img/${key}`) : null;
  }
  return json({
    items: [...byItem.values()].filter((it) => channel === null || it.channels.includes(channel)),
  });
}

function draftChannel(body) {
  if (typeof body?.channel !== "string" || !body.channel.trim())
    throw new HttpError(400, "channel must be a non-empty string");
  return body.channel;
}

async function saveImage(request, env, id) {
  const body = await readJson(request);
  const channel = draftChannel(body);
  if (!(await channelList(env)).some((c) => c.id === channel))
    throw new HttpError(400, "unknown channel");
  if (typeof body.image_url !== "string" || !/^https:\/\//.test(body.image_url))
    throw new HttpError(400, "image_url must be an https URL");
  try {
    if (new URL(body.image_url).protocol !== "https:") throw new Error();
  } catch {
    throw new HttpError(400, "image_url must be an https URL");
  }
  if (body.lang !== undefined && !["fr", "en"].includes(body.lang))
    throw new HttpError(400, "lang must be fr or en");
  const target = await env.DB.prepare(
    "SELECT 1 FROM judgment_channels jc JOIN judgments j ON j.item_id = jc.item_id WHERE jc.item_id = ? AND jc.channel = ? AND j.verdict = 'funny_postable'",
  )
    .bind(id, channel)
    .first();
  if (!target) throw new HttpError(404, "no ↗ meme with this id for this channel");
  const lang = channelLang(channel),
    detected = imageLang(body.image_url, body.lang);
  if (detected !== lang)
    throw new HttpError(
      422,
      detected
        ? `image is in ${detected === "fr" ? "French" : "English"}; ${channel} requires ${lang === "fr" ? "French" : "English"}`
        : "image language unknown; add lang",
    );
  const { bytes, type } = await downloadImage(body.image_url, "image_url");
  const key = `${id}-${lang}`;
  await env.IMAGES.put(key, bytes, { httpMetadata: { contentType: type } });
  await env.DB.prepare(
    "INSERT INTO item_images (item_id, lang, source_url, content_type, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(item_id, lang) DO UPDATE SET source_url=excluded.source_url, content_type=excluded.content_type, created_at=excluded.created_at",
  )
    .bind(id, lang, body.image_url, type, new Date().toISOString())
    .run();
  return json({ item_id: id, channel, lang, image_url: `https://${HOST}/api/img/${key}` });
}

async function saveDraft(request, env, id) {
  const body = await readJson(request);
  const channel = draftChannel(body);
  if (typeof body.text !== "string" || !body.text.trim())
    throw new HttpError(400, "text must be a non-empty string");
  const existing = await env.DB.prepare(
    `SELECT jc.draft_state, i.source_url, i.lang FROM judgment_channels jc JOIN judgments j ON j.item_id = jc.item_id JOIN items i ON i.id = jc.item_id
     WHERE jc.item_id = ? AND jc.channel = ? AND j.verdict = 'funny_postable'`,
  )
    .bind(id, channel)
    .first();
  if (!existing) throw new HttpError(404, "no ↗ meme with this id for this channel");
  if (existing.draft_state === "in_buffer") throw new HttpError(409, "draft already in Buffer");
  if (!(await imageKey(env, id, channelLang(channel)))) {
    const lang = imageLang(existing.source_url, existing.lang);
    throw new HttpError(
      422,
      `this meme's image ${lang ? `is in ${lang === "fr" ? "French" : "English"}` : "language unknown"}; ${channel} posts are in ${channelLang(channel) === "fr" ? "French" : "English"}: POST /api/to-post/${id}/image {channel, image_url} with the correct version first`,
    );
  }
  const draftAt = new Date().toISOString();
  const row = await env.DB.prepare(
    `UPDATE judgment_channels SET draft_text = ?, draft_state = 'pending_buffer', draft_at = ?
     WHERE item_id = ? AND channel = ? AND (draft_state IS NULL OR draft_state = 'pending_buffer')
       AND item_id IN (SELECT item_id FROM judgments WHERE verdict = 'funny_postable')
     RETURNING draft_at`,
  )
    .bind(body.text, draftAt, id, channel)
    .first();
  if (!row) throw new HttpError(409, "draft already in Buffer");
  return json({ item_id: id, channel, state: "pending_buffer", draft_at: row.draft_at });
}

async function listDrafts(env, url) {
  const state = url.searchParams.get("state");
  if (state !== null && !["pending_buffer", "in_buffer"].includes(state))
    throw new HttpError(400, "invalid state");
  const statement = env.DB.prepare(
    `SELECT i.id AS item_id, jc.channel, jc.draft_state AS state, jc.draft_text AS text, jc.draft_at,
            b.date, b.id AS batch_id, i.title, i.caption, i.source_url, i.lang, ii.source_url AS version_source, ii.lang AS version_lang
     FROM judgment_channels jc JOIN judgments j ON j.item_id = jc.item_id
     JOIN items i ON i.id = jc.item_id JOIN batches b ON b.id = i.batch_id
     LEFT JOIN item_images ii ON ii.item_id = i.id AND ii.lang = CASE WHEN jc.channel = 'linkedin' THEN 'fr' ELSE 'en' END
     WHERE j.verdict = 'funny_postable' AND jc.draft_state IS NOT NULL AND (? IS NULL OR jc.draft_state = ?)
     ORDER BY jc.draft_at, i.id`,
  );
  const { results } = await statement.bind(state, state).all();
  return json({
    drafts: results.map(({ lang, version_source, version_lang, source_url, ...r }) => {
      const key = version_lang
        ? `${r.item_id}-${version_lang}`
        : imageLang(source_url, lang) === channelLang(r.channel)
          ? r.item_id
          : null;
      return {
        ...r,
        source_url: key ? version_source || source_url : null,
        image_url: key ? `https://${HOST}/api/img/${key}` : null,
      };
    }),
  });
}

async function markInBuffer(request, env, id) {
  const channel = draftChannel(await readJson(request));
  const row = await env.DB.prepare(
    `UPDATE judgment_channels SET draft_state = 'in_buffer'
     WHERE item_id = ? AND channel = ? AND draft_state IN ('pending_buffer', 'in_buffer')
       AND item_id IN (SELECT item_id FROM judgments WHERE verdict = 'funny_postable')
     RETURNING item_id`,
  )
    .bind(id, channel)
    .first();
  if (!row) throw new HttpError(404, "no ↗ draft with this id for this channel");
  return json({ item_id: id, channel, state: "in_buffer" });
}

// Body {channel} marks that channel used; no body marks every channel of the meme.
async function markUsed(request, env, id) {
  let channel = null;
  if ((await request.clone().text()).trim()) {
    const body = await readJson(request);
    if (
      !body ||
      (body.channel !== undefined && body.channel !== null && typeof body.channel !== "string")
    )
      throw new HttpError(400, "channel must be a string");
    channel = body.channel ?? null;
  }
  const now = new Date().toISOString();
  const res = await env.DB.prepare(
    `UPDATE judgment_channels SET used_at = COALESCE(used_at, ?1) WHERE item_id = ?2 AND (?3 IS NULL OR channel = ?3)
     AND item_id IN (SELECT item_id FROM judgments WHERE verdict = 'funny_postable')`,
  )
    .bind(now, id, channel)
    .run();
  if (!res.meta.changes)
    throw new HttpError(
      404,
      "no ↗ meme with this id" + (channel === null ? "" : " for this channel"),
    );
  return json({ item_id: id, channel, used: true });
}

async function channelList(env) {
  const { results } = await env.DB.prepare("SELECT id, name FROM channels ORDER BY position").all();
  return results;
}

async function targetedChannels(env) {
  const { results } = await env.DB.prepare(
    "SELECT jc.item_id, jc.channel FROM judgment_channels jc JOIN channels c ON c.id = jc.channel ORDER BY c.position",
  ).all();
  const map = new Map();
  for (const r of results) map.set(r.item_id, [...(map.get(r.item_id) || []), r.channel]);
  return map;
}

// Validates a list of channel ids against the channels table; defaults to all of them.
async function pickChannels(env, raw) {
  const known = (await channelList(env)).map((c) => c.id);
  if (raw === undefined) return known;
  if (
    !Array.isArray(raw) ||
    !raw.length ||
    raw.some((c) => typeof c !== "string" || !known.includes(c))
  ) {
    throw new HttpError(
      400,
      `channels must be a non-empty list of channel ids (${known.join(", ")})`,
    );
  }
  return [...new Set(raw)];
}

// Sets which channels a ↗ meme targets; keeps the used mark of channels that stay.
function channelStatements(env, itemId, channels) {
  return [
    env.DB.prepare(
      `DELETE FROM judgment_channels WHERE item_id = ? AND channel NOT IN (${channels.map(() => "?").join(",")})`,
    ).bind(itemId, ...channels),
    ...channels.map((c) =>
      env.DB.prepare(
        "INSERT OR IGNORE INTO judgment_channels (item_id, channel) VALUES (?, ?)",
      ).bind(itemId, c),
    ),
  ];
}

async function changeChannels(request, env, itemId) {
  const body = await readJson(request);
  const channels = await pickChannels(env, body?.channels === undefined ? [] : body.channels);
  const judgedAt = new Date().toISOString();
  const res = await env.DB.prepare(
    "UPDATE judgments SET judged_at = ? WHERE item_id = ? AND verdict = 'funny_postable'",
  )
    .bind(judgedAt, itemId)
    .run();
  if (!res.meta.changes) throw new HttpError(404, "no ↗ meme with this id");
  await env.DB.batch(channelStatements(env, itemId, channels));
  return json({ item_id: itemId, channels, judged_at: judgedAt });
}

function slug(name) {
  return (
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "canal"
  );
}

// List of {id?, name} in display order: known ids are renamed, new names get a slug, missing channels are removed.
async function saveChannels(env, list) {
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_CHANNELS)
    throw new HttpError(400, `channels must be a list of 1 to ${MAX_CHANNELS} channels`);
  const existing = new Set((await channelList(env)).map((c) => c.id));
  const used = new Set();
  const final = list.map((c) => {
    const name = typeof c?.name === "string" ? c.name.trim() : "";
    if (!name || name.length > MAX_CHANNEL_LEN)
      throw new HttpError(
        400,
        `each channel needs a name of at most ${MAX_CHANNEL_LEN} characters`,
      );
    if (c.id !== undefined && (typeof c.id !== "string" || !existing.has(c.id)))
      throw new HttpError(400, "unknown channel id");
    return { id: c.id, name };
  });
  for (const c of final)
    if (c.id !== undefined) {
      if (used.has(c.id)) throw new HttpError(400, "duplicate channel id");
      used.add(c.id);
    }
  for (const c of final) {
    if (c.id !== undefined) continue;
    const base = slug(c.name);
    let id = base;
    for (let n = 2; existing.has(id) || used.has(id); n++) id = `${base}-${n}`;
    c.id = id;
    used.add(id);
  }
  const keep = final.map((c) => c.id);
  const marks = keep.map(() => "?").join(",");
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM judgment_channels WHERE channel NOT IN (${marks})`).bind(...keep),
    env.DB.prepare(`DELETE FROM channels WHERE id NOT IN (${marks})`).bind(...keep),
    ...final.map((c, i) =>
      env.DB.prepare(
        "INSERT INTO channels (id, name, position) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, position = excluded.position",
      ).bind(c.id, c.name, i),
    ),
  ]);
  return channelList(env);
}

async function quickComments(env) {
  const row = await env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'quick_comments'",
  ).first();
  return row ? JSON.parse(row.value) : [];
}

async function saveSettings(request, env) {
  const body = await readJson(request);
  if (body.quick_comments === undefined && body.channels === undefined)
    throw new HttpError(400, "quick_comments or channels is required");
  let clean;
  if (body.quick_comments !== undefined) {
    const list = body.quick_comments;
    if (!Array.isArray(list) || list.length > MAX_QUICK)
      throw new HttpError(400, `quick_comments must be a list of at most ${MAX_QUICK} texts`);
    clean = list.map((t) => (typeof t === "string" ? t.trim() : "")).filter(Boolean);
    if (clean.some((t) => t.length > MAX_QUICK_LEN))
      throw new HttpError(400, `each quick comment is at most ${MAX_QUICK_LEN} characters`);
  }
  if (body.channels !== undefined) await saveChannels(env, body.channels);
  if (clean !== undefined) {
    await env.DB.prepare(
      "INSERT INTO settings (key, value) VALUES ('quick_comments', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
      .bind(JSON.stringify(clean))
      .run();
  }
  return json({ quick_comments: await quickComments(env), channels: await channelList(env) });
}

async function judge(request, env) {
  const body = await readJson(request);
  if (typeof body.item_id !== "string") throw new HttpError(400, "item_id is required");
  if (!VERDICTS.includes(body.verdict))
    throw new HttpError(400, `verdict must be one of ${VERDICTS.join(", ")}`);
  const comment = typeof body.comment === "string" ? body.comment.slice(0, 2000) : "";
  const tags = body.tags === undefined ? [] : body.tags;
  if (
    !Array.isArray(tags) ||
    tags.length > MAX_QUICK ||
    tags.some((t) => typeof t !== "string" || !t || t.length > MAX_QUICK_LEN)
  ) {
    throw new HttpError(400, "tags must be a list of quick-comment texts");
  }
  const postable = body.verdict === "funny_postable";
  if (!postable && body.channels !== undefined)
    throw new HttpError(400, "channels only apply to a ↗ verdict");
  const channels = postable ? await pickChannels(env, body.channels) : [];
  if (!(await env.DB.prepare("SELECT 1 FROM items WHERE id = ?").bind(body.item_id).first()))
    throw new HttpError(404, "unknown item");
  const judgedAt = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO judgments (item_id, verdict, tags, comment, judged_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET verdict = excluded.verdict, tags = excluded.tags, comment = excluded.comment, judged_at = excluded.judged_at`,
    ).bind(body.item_id, body.verdict, JSON.stringify(tags), comment, judgedAt),
    ...(postable ? channelStatements(env, body.item_id, channels) : []),
  ]);
  return json({
    item_id: body.item_id,
    verdict: body.verdict,
    tags,
    comment,
    channels,
    judged_at: judgedAt,
  });
}

async function image(env, id) {
  const obj = await env.IMAGES.get(id);
  if (!obj) return json({ error: "not_found" }, 404);
  return new Response(obj.body, {
    headers: {
      "content-type": obj.httpMetadata?.contentType || "application/octet-stream",
      "cache-control": "private, max-age=86400",
    },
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
  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    key,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    b64bytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
}

async function loadCerts(env, refresh) {
  if (!certs || refresh) {
    const res = await fetch(`https://${env.ACCESS_TEAM}/cdn-cgi/access/certs`);
    certs = (await res.json()).keys || [];
  }
  return certs;
}

function b64bytes(s) {
  const bin = atob(
    s
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(s.length / 4) * 4, "="),
  );
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function b64text(s) {
  return new TextDecoder().decode(b64bytes(s));
}
