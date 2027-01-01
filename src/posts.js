// Copywriter posts and their Blueprint Sombre visuals (see README « Posts et visuels »).
import { HttpError, json, readJson, downloadImage } from "./http.js";
import { dataLang, imageKey, imageLang } from "./lang.js";
import { renderPng } from "./render.js";
import {
  applyInstruction,
  buildSvg,
  extract,
  normalize,
  propose,
  RATIOS,
  ratioFor,
  TEMPLATES,
} from "./visuals.js";

const HOST = "meme-train.havesomecode.io";
const MAX_TEXT = 5000;
const MAX_INSTRUCTION = 200;
const STATES = ["draft", "pending_buffer", "in_buffer"];

// ---------- copywriter / agents (service token)

// Creates a draft post with 1–2 proposed visuals. `visuals` lets the copywriter give its own content per template.
// Same `source_id` again: the existing post comes back unchanged (200), so a retry never duplicates.
export async function createPost(request, env) {
  const body = await readJson(request);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_TEXT)
    throw new HttpError(400, `text must be a non-empty string of at most ${MAX_TEXT} characters`);
  const channel = await knownChannel(env, body.channel);
  if (body.title !== undefined && typeof body.title !== "string")
    throw new HttpError(400, "title must be a string");
  if (
    body.source_id !== undefined &&
    (typeof body.source_id !== "string" || !body.source_id.trim() || body.source_id.length > 200)
  ) {
    throw new HttpError(400, "source_id must be a non-empty string");
  }
  const sourceId = body.source_id?.trim() ?? null;
  if (sourceId) {
    const existing = await env.DB.prepare("SELECT id FROM posts WHERE source_id = ?")
      .bind(sourceId)
      .first();
    if (existing) return json(await postView(env, existing.id, true), 200);
  }
  let visuals;
  if (body.image_url !== undefined) {
    if (body.visuals !== undefined)
      throw new HttpError(400, "image_url and visuals are mutually exclusive");
    if (typeof body.image_url !== "string" || !/^https:\/\//.test(body.image_url))
      throw new HttpError(400, "image_url must be an https URL");
    try {
      if (new URL(body.image_url).protocol !== "https:") throw new Error();
    } catch {
      throw new HttpError(400, "image_url must be an https URL");
    }
    const picture = await downloadImage(body.image_url, "image_url");
    if (!["image/png", "image/jpeg", "image/gif", "image/webp"].includes(picture.type))
      throw new HttpError(422, "image_url is not a supported image");
    visuals = [{ template: "meme", ratio: ratioFor(channel), data: {}, picture }];
  } else if (body.visuals !== undefined) {
    if (!Array.isArray(body.visuals) || body.visuals.length < 1 || body.visuals.length > 2)
      throw new HttpError(400, "visuals must hold 1 or 2 entries");
    visuals = await Promise.all(
      body.visuals.map((v, i) =>
        checkedVisual(env, v, `visuals[${i}]`, ratioFor(channel), channel),
      ),
    );
  } else {
    visuals = propose(text, channel);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO posts (id, source_id, title, text, channel, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)",
  )
    .bind(id, sourceId, body.title?.trim() || null, text, channel, now, now)
    .run();
  let first = null;
  for (const v of visuals) {
    const visualId = await addVisual(env, id, {
      ...v,
      origin:
        body.image_url !== undefined
          ? "copywriter"
          : body.visuals
            ? v.reason
              ? "agent"
              : "copywriter"
            : "auto",
    });
    first ??= visualId;
  }
  await env.DB.prepare("UPDATE posts SET visual_id = ? WHERE id = ?").bind(first, id).run();
  return json(await postView(env, id, true), 201);
}

export async function listPosts(env, url, forApi) {
  const state = url.searchParams.get("state");
  if (state !== null && !STATES.includes(state))
    throw new HttpError(400, `state must be one of ${STATES.join(", ")}`);
  const where = state ? "WHERE p.state = ?" : "";
  const args = state ? [state] : [];
  const { results: rows } = await env.DB.prepare(
    `${postQuery} ${where} ORDER BY p.created_at DESC, p.id`,
  )
    .bind(...args)
    .all();
  const { results: versions } = await env.DB.prepare(
    `SELECT v.post_id, v.id, v.version, v.template, v.ratio, v.data, v.instruction, v.origin, v.reason, v.created_at FROM post_visuals v JOIN posts p ON p.id = v.post_id ${where} ORDER BY v.post_id, v.version`,
  )
    .bind(...args)
    .all();
  const { results: requests } = await env.DB.prepare(
    `SELECT r.post_id, r.id, r.template, r.ratio, r.instruction, r.status, r.requested_at, r.done_visual_id FROM visual_requests r JOIN posts p ON p.id = r.post_id ${where} ORDER BY r.post_id, r.requested_at`,
  )
    .bind(...args)
    .all();
  const group = (records) => {
    const byPost = new Map();
    for (const { post_id, ...record } of records) {
      if (!byPost.has(post_id)) byPost.set(post_id, []);
      byPost.get(post_id).push(record);
    }
    return byPost;
  };
  const visualsByPost = group(versions),
    requestsByPost = group(requests);
  return json({
    posts: rows.map((row) =>
      shapePost(row, visualsByPost.get(row.id) ?? [], requestsByPost.get(row.id) ?? [], forApi),
    ),
  });
}

// Hermes created the Buffer draft from the validated post: same circuit as the memes' drafts.
export async function markPostInBuffer(env, id) {
  const post = await env.DB.prepare(
    "SELECT p.state, p.channel, v.data FROM posts p LEFT JOIN post_visuals v ON v.id = p.visual_id WHERE p.id = ?",
  )
    .bind(id)
    .first();
  if (!post) throw new HttpError(404, "unknown post");
  if (post.state === "draft") throw new HttpError(409, "post is not validated");
  if (post.state === "pending_buffer") {
    const now = new Date().toISOString();
    const item = post.data && JSON.parse(post.data).image_item_id;
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE judgment_channels SET used_at = COALESCE(used_at, ?) WHERE item_id = ? AND channel = ? AND EXISTS (SELECT 1 FROM posts WHERE id = ? AND state = 'pending_buffer')",
      ).bind(now, item || null, post.channel, id),
      env.DB.prepare(
        "UPDATE posts SET state = 'in_buffer', updated_at = ? WHERE id = ? AND state = 'pending_buffer'",
      ).bind(now, id),
    ]);
    const current = await env.DB.prepare("SELECT state FROM posts WHERE id = ?").bind(id).first();
    if (current.state !== "in_buffer") throw new HttpError(409, "post is not validated");
  }
  return json({ id, state: "in_buffer" });
}

export async function listVisualRequests(env, url) {
  const status = url.searchParams.get("status") ?? "pending";
  if (!["pending", "done"].includes(status))
    throw new HttpError(400, "status must be pending or done");
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.post_id, r.template, r.ratio, r.instruction, r.status, r.requested_at, r.done_at, r.done_visual_id,
            p.text AS post_text, p.channel, v.id AS base_visual_id, v.template AS base_template, v.data AS base_data
     FROM visual_requests r JOIN posts p ON p.id = r.post_id LEFT JOIN post_visuals v ON v.id = r.visual_id
     WHERE r.status = ? ORDER BY r.requested_at, r.id`,
  )
    .bind(status)
    .all();
  return json({
    requests: results.map(({ base_visual_id, base_template, base_data, ...r }) => ({
      ...r,
      base: base_visual_id
        ? {
            visual_id: base_visual_id,
            template: base_template,
            data: JSON.parse(base_data),
            image_url: `https://${HOST}/api/visuals/${base_visual_id}.png`,
          }
        : null,
    })),
  });
}

// An agent answers a request with revised template data: new version, selected, request closed.
export async function answerVisualRequest(request, env, requestId) {
  const row = await env.DB.prepare(
    "SELECT r.post_id, r.template, r.ratio, r.status, p.channel FROM visual_requests r JOIN posts p ON p.id = r.post_id WHERE r.id = ?",
  )
    .bind(requestId)
    .first();
  if (!row) throw new HttpError(404, "unknown request");
  if (row.status !== "pending") throw new HttpError(409, "request already answered");
  const body = await readJson(request);
  const v = await checkedVisual(
    env,
    {
      template: body.template ?? row.template,
      ratio: body.ratio ?? row.ratio,
      data: body.data,
      reason: body.reason,
    },
    "body",
    row.ratio,
    row.channel,
  );
  const visualId = await addVisual(env, row.post_id, { ...v, origin: "agent" });
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE visual_requests SET status = 'done', done_at = ?, done_visual_id = ? WHERE id = ?",
    ).bind(now, visualId, requestId),
    env.DB.prepare(
      "UPDATE posts SET visual_id = ?, updated_at = ? WHERE id = ? AND state = 'draft'",
    ).bind(visualId, now, row.post_id),
  ]);
  return json(await postView(env, row.post_id, true), 201);
}

// ---------- Zacaria (UI)

// « Demander une nouvelle visu »: renders at once from the chosen template and ratio; a free-form instruction
// is also queued for an agent (GET /api/visual-requests), whose answer arrives as a later version.
export async function requestVisual(request, env, postId, forApi = false) {
  const post = await env.DB.prepare(
    "SELECT text, channel, state, visual_id FROM posts WHERE id = ?",
  )
    .bind(postId)
    .first();
  if (!post) throw new HttpError(404, "unknown post");
  if (post.state !== "draft") throw new HttpError(409, "post already validated");
  const body = await readJson(request);
  if (forApi && body.data !== undefined) {
    const v = await checkedVisual(env, body, "body", ratioFor(post.channel), post.channel);
    const visualId = await addVisual(env, postId, { ...v, origin: "agent" });
    await env.DB.prepare(
      "UPDATE posts SET visual_id = ?, updated_at = ? WHERE id = ? AND state = 'draft'",
    )
      .bind(visualId, new Date().toISOString(), postId)
      .run();
    return json(await postView(env, postId, true), 201);
  }
  if (!TEMPLATES.includes(body.template))
    throw new HttpError(400, `template must be one of ${TEMPLATES.join(", ")}`);
  if (!RATIOS[body.ratio])
    throw new HttpError(400, `ratio must be one of ${Object.keys(RATIOS).join(", ")}`);
  if (body.instruction !== undefined && typeof body.instruction !== "string")
    throw new HttpError(400, "instruction must be a string");
  const instruction = (body.instruction ?? "").replace(/\s+/g, " ").trim();
  if (instruction.length > MAX_INSTRUCTION)
    throw new HttpError(400, `instruction must be at most ${MAX_INSTRUCTION} characters`);

  const current = post.visual_id
    ? await env.DB.prepare("SELECT template, data FROM post_visuals WHERE id = ?")
        .bind(post.visual_id)
        .first()
    : null;
  const kept = current?.template === body.template ? JSON.parse(current.data) : {};
  // An external picture has no data of its own: a new version starts from the text.
  let data = Object.keys(kept).length ? kept : extract(body.template, post.text);
  const applied = applyInstruction(body.template, data, instruction);
  data = applied.data;
  const visualId = await addVisual(env, postId, {
    template: body.template,
    ratio: body.ratio,
    data,
    instruction: instruction || null,
    origin: "zacaria",
  });
  const now = new Date().toISOString();
  const statements = [
    env.DB.prepare("UPDATE posts SET visual_id = ?, updated_at = ? WHERE id = ?").bind(
      visualId,
      now,
      postId,
    ),
  ];
  if (instruction && !applied.applied) {
    statements.push(
      env.DB.prepare(
        "INSERT INTO visual_requests (id, post_id, template, ratio, instruction, visual_id, requested_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ).bind(crypto.randomUUID(), postId, body.template, body.ratio, instruction, visualId, now),
    );
  }
  await env.DB.batch(statements);
  return json(await postView(env, postId, forApi), 201);
}

export async function selectVisual(request, env, postId, forApi = false) {
  const body = await readJson(request);
  if (body.visual_id !== null && typeof body.visual_id !== "string")
    throw new HttpError(400, "visual_id must be a string or null");
  const post = await env.DB.prepare("SELECT state FROM posts WHERE id = ?").bind(postId).first();
  if (!post) throw new HttpError(404, "unknown post");
  if (post.state !== "draft") throw new HttpError(409, "post already validated");
  if (body.visual_id !== null) {
    const owned = await env.DB.prepare("SELECT 1 FROM post_visuals WHERE id = ? AND post_id = ?")
      .bind(body.visual_id, postId)
      .first();
    if (!owned) throw new HttpError(404, "unknown visual for this post");
  }
  await env.DB.prepare("UPDATE posts SET visual_id = ?, updated_at = ? WHERE id = ?")
    .bind(body.visual_id, new Date().toISOString(), postId)
    .run();
  return json(await postView(env, postId, forApi));
}

// `{ validated: true }` sends the post (text + selected visual) to the Buffer draft circuit; false takes it back
// while Hermes has not created the Buffer draft yet.
export async function validatePost(request, env, postId, forApi = false) {
  const body = await readJson(request);
  if (typeof body.validated !== "boolean") throw new HttpError(400, "validated must be a boolean");
  const post = await env.DB.prepare(
    "SELECT p.state, p.channel, v.data FROM posts p LEFT JOIN post_visuals v ON v.id = p.visual_id WHERE p.id = ?",
  )
    .bind(postId)
    .first();
  if (!post) throw new HttpError(404, "unknown post");
  if (post.state === "in_buffer") throw new HttpError(409, "post is already in Buffer");
  if (body.validated && post.data) {
    const data = JSON.parse(post.data),
      lang = dataLang(data);
    if (post.channel === "linkedin" && lang === "en") {
      throw new HttpError(
        409,
        "le visuel est en anglais, un post LinkedIn est en français : choisis ou demande une autre version",
      );
    }
    if (
      data.image_item_id &&
      !(await imageKey(env, data.image_item_id, visualImageLang(post.channel, data)))
    ) {
      throw new HttpError(
        409,
        post.channel === "linkedin"
          ? "le visuel est en anglais, un post LinkedIn est en français : choisis ou demande une autre version"
          : "le mème n'a pas d'image dans la langue du visuel : choisis ou demande une autre version",
      );
    }
  }
  const now = new Date().toISOString();
  await env.DB.prepare("UPDATE posts SET state = ?, validated_at = ?, updated_at = ? WHERE id = ?")
    .bind(body.validated ? "pending_buffer" : "draft", body.validated ? now : null, now, postId)
    .run();
  return json(await postView(env, postId, forApi));
}

// Corrected text while the post is not in Buffer. A validated post goes back to draft: Zacaria validates the exact text that leaves.
export async function updateText(request, env, postId) {
  const body = await readJson(request);
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_TEXT)
    throw new HttpError(400, `text must be a non-empty string of at most ${MAX_TEXT} characters`);
  const post = await env.DB.prepare("SELECT text, state FROM posts WHERE id = ?")
    .bind(postId)
    .first();
  if (!post) throw new HttpError(404, "unknown post");
  if (post.state === "in_buffer") throw new HttpError(409, "post is already in Buffer");
  if (post.text !== text) {
    const result = await env.DB.prepare(
      "UPDATE posts SET text = ?, updated_at = ?, state = 'draft', validated_at = NULL WHERE id = ? AND state != 'in_buffer'",
    )
      .bind(text, new Date().toISOString(), postId)
      .run();
    if (!result.meta.changes) throw new HttpError(409, "post is already in Buffer");
  }
  return json(await postView(env, postId, true));
}

export async function postsCount(env) {
  const { n } = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM posts WHERE state = 'draft'",
  ).first();
  return n;
}

export async function visualPng(env, id) {
  const obj = await env.IMAGES.get(`visuals/${id}.png`);
  if (!obj) return json({ error: "not_found" }, 404);
  return new Response(obj.body, {
    headers: {
      "content-type": obj.httpMetadata?.contentType || "image/png",
      "cache-control": "private, max-age=31536000, immutable",
    },
  });
}

// ---------- internals

async function knownChannel(env, channel) {
  if (typeof channel !== "string") throw new HttpError(400, "channel must be a string");
  if (!(await env.DB.prepare("SELECT 1 FROM channels WHERE id = ?").bind(channel).first()))
    throw new HttpError(400, "unknown channel");
  return channel;
}

const visualImageLang = (channel, data) => (channel === "linkedin" ? "fr" : dataLang(data));

async function checkedVisual(env, v, where, defaultRatio, channel) {
  if (!v || !TEMPLATES.includes(v.template))
    throw new HttpError(400, `${where}.template must be one of ${TEMPLATES.join(", ")}`);
  const ratio = v.ratio ?? defaultRatio;
  if (!RATIOS[ratio])
    throw new HttpError(400, `${where}.ratio must be one of ${Object.keys(RATIOS).join(", ")}`);
  const data = normalize(v.template, v.data);
  if (!data || (v.data?.image_item_id !== undefined && !data.image_item_id))
    throw new HttpError(400, `${where}.data does not fit the ${v.template} template`);
  if (data.image_item_id) {
    const item = await env.DB.prepare("SELECT content_type FROM items WHERE id = ?")
      .bind(data.image_item_id)
      .first();
    if (!item) throw new HttpError(400, `${where}.data.image_item_id not found or unsupported`);
    const key = await imageKey(env, data.image_item_id, visualImageLang(channel, data));
    if (!key && !["image/png", "image/jpeg"].includes(item.content_type))
      throw new HttpError(400, `${where}.data.image_item_id not found or unsupported`);
    if (!key)
      throw new HttpError(
        400,
        `${where}.data.image_item_id has no image in the language of ${channel}`,
      );
    const obj = await env.IMAGES.head(key);
    if (!obj || !["image/png", "image/jpeg"].includes(obj.httpMetadata?.contentType))
      throw new HttpError(400, `${where}.data.image_item_id not found or unsupported`);
  }
  if (channel === "linkedin" && dataLang(data) === "en")
    throw new HttpError(400, `${where}.data is in English; linkedin visuals are in French`);
  if (v.reason !== undefined && typeof v.reason !== "string")
    throw new HttpError(400, `${where}.reason must be a string`);
  const reason = v.reason === undefined ? null : v.reason.replace(/\s+/g, " ").trim();
  if (reason !== null && (!reason || reason.length > 200))
    throw new HttpError(400, `${where}.reason must be 1 to 200 characters`);
  return { template: v.template, ratio, data, reason };
}

async function addVisual(
  env,
  postId,
  { template, ratio, data, instruction = null, reason = null, origin, picture = null },
) {
  const post = await env.DB.prepare("SELECT channel FROM posts WHERE id = ?").bind(postId).first();
  const meme = picture || (await memeImage(env, data, post.channel));
  // A meme picked without added words leaves as is: only words need the charter frame around it.
  const asIs = meme && !data.top && !data.bottom && !data.title;
  const { bytes, type } = asIs
    ? meme
    : {
        bytes: await renderPng(buildSvg(template, ratio, data, meme && dataUri(meme))),
        type: "image/png",
      };
  const id = crypto.randomUUID();
  await env.IMAGES.put(`visuals/${id}.png`, bytes, { httpMetadata: { contentType: type } });
  const { next } = await env.DB.prepare(
    "SELECT COALESCE(MAX(version), 0) + 1 AS next FROM post_visuals WHERE post_id = ?",
  )
    .bind(postId)
    .first();
  await env.DB.prepare(
    "INSERT INTO post_visuals (id, post_id, version, template, ratio, data, instruction, origin, created_at, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      id,
      postId,
      next,
      template,
      ratio,
      JSON.stringify(data),
      instruction,
      origin,
      new Date().toISOString(),
      reason,
    )
    .run();
  return id;
}

// A meme already in R2 (PNG or JPEG), in the channel's language.
async function memeImage(env, data, channel) {
  if (!data.image_item_id) return null;
  const key = await imageKey(env, data.image_item_id, visualImageLang(channel, data));
  const obj = key ? await env.IMAGES.get(key) : null;
  const type = obj?.httpMetadata?.contentType;
  if (!obj || !["image/png", "image/jpeg"].includes(type)) return null;
  return { bytes: new Uint8Array(await obj.arrayBuffer()), type };
}

// Embedded in the SVG so the render stays self-contained.
function dataUri({ bytes, type }) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(bin)}`;
}

const postQuery =
  "SELECT p.id, p.source_id, p.title, p.text, p.channel, p.state, p.visual_id, p.created_at, p.updated_at, p.validated_at, i.source_url AS item_source_url, i.lang AS item_lang FROM posts p LEFT JOIN post_visuals v ON v.id = p.visual_id LEFT JOIN items i ON i.id = json_extract(v.data, '$.image_item_id')";

async function postView(env, id, forApi) {
  const post = await env.DB.prepare(`${postQuery} WHERE p.id = ?`).bind(id).first();
  const { results: versions } = await env.DB.prepare(
    "SELECT id, version, template, ratio, data, instruction, origin, reason, created_at FROM post_visuals WHERE post_id = ? ORDER BY version",
  )
    .bind(id)
    .all();
  const { results: requests } = await env.DB.prepare(
    "SELECT id, template, ratio, instruction, status, requested_at, done_visual_id FROM visual_requests WHERE post_id = ? ORDER BY requested_at",
  )
    .bind(id)
    .all();
  return shapePost(post, versions, requests, forApi);
}

function shapePost({ item_source_url, item_lang, ...post }, versions, requests, forApi) {
  const url = (v) => (forApi ? `https://${HOST}/api/visuals/${v}.png` : `/visuals/${v}.png`);
  const visuals = versions.map((v) => ({ ...v, data: JSON.parse(v.data), image_url: url(v.id) }));
  const selected = visuals.find((v) => v.id === post.visual_id);
  const visual_lang = selected
    ? (dataLang(selected.data) ?? imageLang(item_source_url, item_lang))
    : null;
  return {
    ...post,
    visual_lang,
    image_url: post.visual_id ? url(post.visual_id) : null,
    visuals,
    requests,
  };
}
