export const UI_HTML = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<title>meme-train</title>
<style>
  :root { --paper:#f3eee3; --ink:#1d1b18; --muted:#7a7266; --nope:#b4532a; --funny:#2f6b45; --post:#b8860b; }
  * { box-sizing: border-box; }
  html, body { margin:0; height:100%; overflow:hidden; background:var(--paper); color:var(--ink);
    font: 16px/1.4 ui-serif, Georgia, "Times New Roman", serif; overscroll-behavior:none; }
  body { display:flex; flex-direction:column; padding: env(safe-area-inset-top) 16px calc(12px + env(safe-area-inset-bottom)); }
  header { display:flex; justify-content:space-between; align-items:baseline; padding:12px 0 8px; }
  header b { font-size:20px; letter-spacing:-.01em; }
  header span { color:var(--muted); font: 14px ui-monospace, monospace; }
  header .right { display:flex; gap:12px; align-items:baseline; }
  #gear { padding:2px 8px; box-shadow:none; font-size:18px; border:none; background:none; }
  .chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:12px; }
  .chip { padding:7px 11px; border-radius:999px; font-size:13px; box-shadow:none; font-weight:500; }
  .chip[aria-pressed="true"] { background:var(--ink); color:var(--paper); }
  #settings, #requests { position:fixed; inset:0; z-index:10; overflow-y:auto; background:var(--paper); padding: calc(16px + env(safe-area-inset-top)) 16px 16px; display:flex; flex-direction:column; gap:10px; }
  #settings[hidden], #requests[hidden] { display:none; }
  #settings textarea, #requests textarea { height:160px; margin:0; flex:none; }
  #settings #quick { height:110px; }
  #settings p, #requests p { margin:0; color:var(--muted); font-size:14px; }
  #settings .row, #requests .row { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
  #request-list { overflow-y:auto; min-height:0; }
  .request-item { padding:10px 0; border-bottom:1px solid var(--muted); overflow-wrap:anywhere; }
  .request-item small { display:block; color:var(--muted); }
  #new-batch { padding:7px 10px; font-size:13px; white-space:nowrap; }
  #stage { position:relative; flex:1; min-height:0; touch-action:none; }
  .card { position:absolute; inset:0; display:flex; flex-direction:column; background:#fffdf8; border:1.5px solid var(--ink);
    border-radius:14px; box-shadow: 4px 4px 0 var(--ink); overflow:hidden; user-select:none; -webkit-user-select:none; will-change: transform; }
  .card.back { transform: translate(6px, 6px); box-shadow:none; opacity:.55; }
  .card img { flex:1; min-height:0; width:100%; object-fit:contain; background:#111; pointer-events:none; }
  .card .txt { padding:10px 12px 12px; }
  .card .t { font-weight:700; }
  .card .c { color:var(--muted); font-size:14px; }
  .stamp { position:absolute; top:18px; padding:4px 10px; border:3px solid; border-radius:8px; font: 700 20px ui-monospace, monospace;
    text-transform:uppercase; opacity:0; background:#fffdf8cc; }
  .stamp.nope { right:16px; color:var(--nope); transform:rotate(12deg); }
  .stamp.funny { left:16px; color:var(--funny); transform:rotate(-12deg); }
  .stamp.post { left:50%; top:auto; bottom:110px; transform:translateX(-50%) rotate(-6deg); color:var(--post); white-space:nowrap; }
  .hint { position:absolute; top:6px; right:8px; z-index:2; font: 12px ui-monospace, monospace; color:var(--post); pointer-events:none; }
  textarea { width:100%; margin:12px 0 10px; padding:10px 12px; border:1.5px solid var(--ink); border-radius:10px; background:#fffdf8;
    font:inherit; resize:none; height:52px; }
  .actions { display:grid; grid-template-columns: 1fr 1fr 1.3fr; gap:8px; }
  #redo { grid-column:1 / -1; margin-right:52px; } /* clear of the feedback bubble */
  #redo-status { padding-right:52px; color:var(--funny); font-size:14px; }
  .row-item button, .row-item input { min-height:44px; }
  .row-item .redo-form { display:flex; flex-direction:column; gap:6px; }
  .row-item .redo-form[hidden] { display:none; }
  .row-item input { width:100%; min-width:0; font:inherit; padding:8px; border:1.5px solid var(--ink); border-radius:10px; }
  button { font: 600 15px ui-sans-serif, system-ui, sans-serif; padding:12px 6px; border:1.5px solid var(--ink); border-radius:10px;
    background:#fffdf8; color:var(--ink); box-shadow: 2px 2px 0 var(--ink); }
  button:active { transform: translate(2px,2px); box-shadow:none; }
  button.nope { color:var(--nope); } button.funny { color:var(--funny); } button.post { color:var(--post); }
  .empty { position:absolute; inset:0; display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; gap:8px; }
  .empty b { font-size:28px; }
  .empty span { color:var(--muted); }
  #err { color:var(--nope); font-size:14px; min-height:1em; margin-top:6px; }
  .controls[hidden] { display:none; }
  #tabs { display:flex; gap:8px; margin-bottom:8px; }
  #tabs button { flex:1; padding:8px 6px; font-size:14px; }
  #tabs button[aria-pressed="true"] { background:var(--ink); color:var(--paper); }
  #list { flex:1; min-height:0; overflow-y:auto; display:flex; flex-direction:column; gap:12px; padding:4px 4px 12px; }
  #list[hidden] { display:none; }
  .row-item { display:flex; gap:10px; background:#fffdf8; border:1.5px solid var(--ink); border-radius:12px; padding:8px; box-shadow:3px 3px 0 var(--ink); }
  .row-item img { width:96px; height:96px; object-fit:cover; border-radius:8px; background:#111; flex:none; }
  .row-item .body { flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; }
  .row-item .t { font-weight:700; }
  .row-item .c { color:var(--muted); font-size:13px; }
  .row-item .tags { font-size:12px; color:var(--post); }
  .row-item .btns { display:flex; flex-wrap:wrap; gap:6px; margin-top:auto; }
  .row-item button { padding:6px 10px; font-size:13px; }
  .row-item .chans { font-size:12px; color:var(--ink); font-weight:600; }
  #chanbar { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-bottom:8px; font-size:13px; color:var(--muted); }
  #chanbar[hidden], #filter[hidden] { display:none; }
  #chanbar .chip, #filter .chip { margin:0; }
  #filter { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px; }
  #chan-rows { display:flex; flex-direction:column; gap:6px; }
  .chan-row { display:grid; grid-template-columns:1fr auto; gap:6px; }
  .chan-row input { font:inherit; padding:8px 10px; border:1.5px solid var(--ink); border-radius:10px; background:#fffdf8; min-width:0; }
  .chan-row button { padding:6px 12px; }
  #posts { flex:1; min-height:0; overflow-y:auto; display:flex; flex-direction:column; gap:16px; padding:4px 4px 84px; }
  .post-card { width:100%; max-width:720px; margin:0 auto; }
  .post-card .dl { font: 13px ui-monospace, monospace; color:var(--ink); align-self:flex-start; padding:6px 0; }
  #posts[hidden] { display:none; }
  .post-card { background:#fffdf8; border:1.5px solid var(--ink); border-radius:12px; padding:10px; box-shadow:3px 3px 0 var(--ink); display:flex; flex-direction:column; gap:8px; }
  .post-card .meta { display:flex; justify-content:space-between; gap:8px; font: 12px ui-monospace, monospace; color:var(--muted); }
  .post-card .meta .state { color:var(--post); font-weight:700; }
  .post-card .text { white-space:pre-wrap; overflow-wrap:anywhere; font-size:15px; max-height:7.2em; overflow:hidden; }
  .post-card .text.open { max-height:none; }
  .post-card .more { align-self:flex-start; padding:4px 8px; font-size:12px; box-shadow:none; }
  .post-card .visual { width:100%; border-radius:8px; background:#0B1220; display:block; }
  .post-card .visual.r169 { aspect-ratio:auto 1200/675; } .post-card .visual.r45 { aspect-ratio:auto 1080/1350; max-height:70vh; object-fit:contain; }
  .post-card .vlabel { font: 12px ui-monospace, monospace; color:var(--muted); }
  .post-card .vreason { font-size: 13px; color:var(--muted); overflow-wrap:anywhere; }
  .versions { display:flex; gap:8px; overflow-x:auto; padding-bottom:4px; }
  .versions button { flex:none; padding:3px; border-radius:8px; box-shadow:none; display:flex; flex-direction:column; align-items:center; gap:2px; font: 11px ui-monospace, monospace; min-width:44px; }
  .versions button[aria-pressed="true"] { border-width:3px; border-color:var(--funny); }
  .versions img { height:56px; border-radius:5px; display:block; }
  .post-card .btns { display:flex; flex-wrap:wrap; gap:8px; }
  .post-card .btns button { padding:10px 12px; font-size:14px; min-height:44px; }
  .post-card .validate { color:var(--funny); }
  .regen { display:flex; flex-direction:column; gap:8px; border-top:1px dashed var(--muted); padding-top:8px; }
  .regen[hidden] { display:none; }
  .regen .chips { margin-top:0; }
  .regen .chip { min-height:36px; }
  .regen input { font:inherit; padding:10px 12px; border:1.5px solid var(--ink); border-radius:10px; background:#fffdf8; width:100%; }
  .regen small, .post-card .pending { color:var(--muted); font-size:13px; }
</style>
</head>
<body>
<header><b>meme-train</b><div class="right"><span id="progress"></span><button id="new-batch">Nouveau batch</button><button id="gear" aria-label="Réglages">⚙</button></div></header>
<div id="tabs"><button id="tab-swipe" aria-pressed="true">Swiper</button><button id="tab-post" aria-pressed="false">À poster (<span id="postn">0</span>)</button><button id="tab-posts" aria-pressed="false">Posts (<span id="postsn">0</span>)</button></div>
<div id="filter" hidden></div>
<div id="list" hidden></div>
<div id="posts" hidden></div>
<div id="chanbar" hidden></div>
<div id="stage"></div>
<div class="controls" id="controls" hidden>
  <div class="chips" id="chips"></div>
  <small>Clavier : ← non · → ça marche · ↑ à poster</small>
  <textarea id="comment" placeholder="Commentaire (optionnel)" maxlength="2000"></textarea>
  <div class="actions">
    <button class="nope" data-v="nope" aria-keyshortcuts="ArrowLeft">← Ça ne marche pas</button>
    <button class="funny" data-v="funny" aria-keyshortcuts="ArrowRight">Ça marche →</button>
    <button class="post" data-v="funny_postable" aria-keyshortcuts="ArrowUp">↗ Ça marche, je le posterais</button>
    <button id="redo" type="button">↻ Refaire la visu</button>
  </div>
</div>
<div id="redo-status" role="status"></div>
<div id="err"></div>
<div id="settings" hidden>
  <b>Réglages</b>
  <p>Commentaires types proposés pendant le swipe, un par ligne (6 au plus).</p>
  <textarea id="quick" maxlength="600"></textarea>
  <p>Canaux proposés après un ↗ (8 au plus).</p>
  <div id="chan-rows"></div>
  <button id="chan-add" type="button">+ Ajouter un canal</button>
  <div class="row"><button id="cancel">Annuler</button><button id="save">Enregistrer</button></div>
</div>
<div id="requests" hidden>
  <b>Nouveau batch</b>
  <textarea id="request-theme" placeholder="Thème / angle (optionnel)" maxlength="500"></textarea>
  <div class="row"><button id="request-cancel">Annuler</button><button id="request-send">Demander</button></div>
  <p id="request-message" role="status"></p>
  <div id="request-list"></div>
</div>
<script>
const stage = document.getElementById("stage");
const controls = document.getElementById("controls");
const comment = document.getElementById("comment");
const progress = document.getElementById("progress");
const err = document.getElementById("err");
const redoStatus = document.getElementById("redo-status");
const chips = document.getElementById("chips");
const list = document.getElementById("list");
const postn = document.getElementById("postn");
const postsn = document.getElementById("postsn");
const postsEl = document.getElementById("posts");
let postCount = 0, view = "swipe";
let total = 0, done = 0, queue = [], busy = false, quick = [], picked = new Set();
let channels = [], filter = null, last = null;
const chanBar = document.getElementById("chanbar");
const filterBar = document.getElementById("filter");

async function load() {
  const res = await fetch("/me/queue", { credentials: "same-origin" });
  if (!res.ok) { err.textContent = "Chargement impossible (" + res.status + ")."; return; }
  const data = await res.json();
  queue = data.items; total = queue.length; done = 0;
  setQuick(data.quick_comments);
  channels = data.channels;
  setPostCount(data.to_post_count);
  postsn.textContent = data.posts_count;
  render();
}

function setPostCount(n) { postCount = n; postn.textContent = n; }

async function showView(v) {
  redoStatus.textContent = "";
  view = v;
  document.getElementById("tab-swipe").setAttribute("aria-pressed", String(v === "swipe"));
  document.getElementById("tab-post").setAttribute("aria-pressed", String(v === "post"));
  document.getElementById("tab-posts").setAttribute("aria-pressed", String(v === "posts"));
  list.hidden = v !== "post";
  postsEl.hidden = v !== "posts";
  filterBar.hidden = v !== "post";
  chanBar.hidden = v !== "swipe" || !last;
  stage.hidden = v !== "swipe";
  controls.hidden = v !== "swipe" || !queue.length;
  err.textContent = "";
  if (v === "post") await loadPost();
  if (v === "posts") await loadPosts();
}

function drawFilter() {
  filterBar.innerHTML = "";
  for (const c of [{ id: null, name: "Tous" }, ...channels]) {
    const b = document.createElement("button");
    b.className = "chip"; b.type = "button"; b.textContent = c.name;
    b.setAttribute("aria-pressed", String(filter === c.id));
    b.onclick = () => { filter = c.id; drawFilter(); loadPost(); };
    filterBar.appendChild(b);
  }
}

function chanName(id) { return (channels.find((c) => c.id === id) || { name: id }).name; }

async function loadPost() {
  if (filter !== null && !channels.some((c) => c.id === filter)) filter = null;
  drawFilter();
  const res = await fetch("/me/to-post" + (filter ? "?channel=" + encodeURIComponent(filter) : ""), { credentials: "same-origin" });
  if (!res.ok) { err.textContent = "Chargement impossible (" + res.status + ").";  return; }
  const items = (await res.json()).items;
  if (filter === null) setPostCount(items.length);
  list.innerHTML = "";
  if (!items.length) { const p = document.createElement("p"); p.textContent = filter ? "Rien à poster sur " + chanName(filter) + " pour l'instant." : "Rien à poster pour l'instant. Les memes ↗ arrivent ici."; list.appendChild(p); return; }
  for (const it of items) {
    const el = document.createElement("div"); el.className = "row-item";
    el.innerHTML = '<img alt=""><div class="body"><div class="t"></div><div class="c"></div><div class="chans"></div><div class="tags"></div><div class="btns"></div></div>';
    el.querySelector("img").src = it.image_url;
    el.querySelector(".t").textContent = it.title || "(sans titre)";
    el.querySelector(".c").textContent = [it.caption, it.comment].filter(Boolean).join(" · ");
    el.querySelector(".chans").textContent = "À poster : " + it.channels.map((ch) => chanName(ch) + (it.images[ch] === null ? " (image en " + (ch === "linkedin" ? "français" : "anglais") + " à faire)" : "")).join(" · ");
    el.querySelector(".tags").textContent = it.tags.join(" · ");
    for (const ch of it.channels) {
      const b = document.createElement("button"); b.type = "button"; b.textContent = "Retirer " + chanName(ch);
      b.onclick = async () => {
        const r = await fetch("/me/to-post/" + it.item_id + "/used", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ channel: ch }) });
        if (!r.ok) { err.textContent = "Pas retiré (" + r.status + ")."; return; }
        err.textContent = ""; loadPost();
      };
      el.querySelector(".btns").appendChild(b);
    }
    if (it.redo) {
      el.querySelector(".body").appendChild(document.createTextNode("Nouvelle version demandée : " + it.redo));
    } else {
      const again = document.createElement("button"); again.type = "button"; again.textContent = "Refaire la visu"; again.setAttribute("aria-expanded", "false");
      const form = document.createElement("form"); form.className = "redo-form"; form.hidden = true;
      const input = document.createElement("input"); input.type = "text"; input.maxLength = 2000; input.placeholder = "Ce qu'il faut changer dans l'image"; input.setAttribute("aria-label", input.placeholder);
      const go = document.createElement("button"); go.type = "submit"; go.textContent = "Demander la nouvelle version";
      again.onclick = () => { form.hidden = !form.hidden; again.setAttribute("aria-expanded", String(!form.hidden)); };
      form.onsubmit = async (e) => {
        e.preventDefault();
        if (!input.value.trim()) { err.textContent = "Écris d'abord ce qu'il faut changer dans l'image."; input.focus(); return; }
        go.disabled = true; go.textContent = "Envoi…"; err.textContent = "";
        try {
          const r = await fetch("/me/items/" + it.item_id + "/redo", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ instruction: input.value }) });
          if (!r.ok) throw new Error(String(r.status));
          await loadPost();
        } catch (e) { err.textContent = "Demande non envoyée (" + e.message + "), réessaie."; }
        finally { go.disabled = false; go.textContent = "Demander la nouvelle version"; }
      };
      form.append(input, go); el.querySelector(".btns").appendChild(again); el.querySelector(".body").appendChild(form);
    }
    list.appendChild(el);
  }
}

// After a ↗ the meme targets every channel; the pills below let Zacaria drop some (one must stay).
function drawChanBar() {
  chanBar.innerHTML = "";
  chanBar.hidden = !last || view !== "swipe";
  if (!last) return;
  const label = document.createElement("span"); label.textContent = "↗ à poster sur :"; chanBar.appendChild(label);
  for (const c of channels) {
    const b = document.createElement("button");
    b.className = "chip"; b.type = "button"; b.textContent = c.name; b.dataset.channel = c.id;
    b.setAttribute("aria-pressed", String(last.channels.includes(c.id)));
    chanBar.appendChild(b);
  }
}

chanBar.addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-channel]");
  if (!b || !last) return;
  const id = b.dataset.channel, has = last.channels.includes(id);
  const next = has ? last.channels.filter((c) => c !== id) : channels.map((c) => c.id).filter((c) => c === id || last.channels.includes(c));
  if (!next.length) { err.textContent = "Garde au moins un canal, ou change de verdict."; return; }
  err.textContent = "";
  const res = await fetch("/me/judgments/" + last.item_id + "/channels", { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ channels: next }) });
  if (!res.ok) { err.textContent = "Canaux non enregistrés (" + res.status + ")."; return; }
  last.channels = (await res.json()).channels; drawChanBar();
});

document.getElementById("tab-swipe").onclick = () => showView("swipe");
document.getElementById("tab-post").onclick = () => showView("post");
document.getElementById("tab-posts").onclick = () => showView("posts");

// --- Posts: copywriter drafts with their Blueprint Sombre visuals, validated here before the Buffer draft.
const TEMPLATES = [["flow", "Flux / Architecture"], ["before_after", "Avant / Après chiffré"], ["compare", "Comparatif 2 colonnes"], ["meme", "Mème"]];
const RATIOS = [["16:9", "16:9 · X"], ["4:5", "4:5 · LinkedIn"]];
const STATE_LABEL = { draft: "Brouillon", pending_buffer: "Validé · part dans Buffer", in_buffer: "Dans Buffer" };
const tplName = (id) => (TEMPLATES.find((t) => t[0] === id) || [id, id])[1];
const openRegen = new Set();

async function loadPosts() {
  const res = await fetch("/me/posts", { credentials: "same-origin" });
  if (!res.ok) { err.textContent = "Chargement impossible (" + res.status + ")."; return; }
  const posts = (await res.json()).posts;
  postsn.textContent = posts.filter((p) => p.state === "draft").length;
  postsEl.innerHTML = "";
  if (!posts.length) { const p = document.createElement("p"); p.textContent = "Aucun post pour l'instant. Les brouillons du copywriter arrivent ici avec leurs visuels."; postsEl.appendChild(p); return; }
  for (const post of posts) postsEl.appendChild(postCard(post));
}

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

async function send(url, method, body) {
  const r = await fetch(url, { method, credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) { let m = ""; try { m = (await r.json()).error || ""; } catch {} throw new Error(r.status + (m ? " · " + m : "")); }
  return r.json();
}

function replaceCard(card, post) { card.replaceWith(postCard(post)); postsn.textContent = [...postsEl.querySelectorAll(".post-card[data-state=draft]")].length; }

function postCard(post) {
  const card = el("div", "post-card"); card.dataset.state = post.state;
  const meta = el("div", "meta"); meta.append(el("span", "", chanName(post.channel) + " · " + frDate(post.created_at.slice(0, 10))), el("span", "state", STATE_LABEL[post.state] || post.state));
  card.appendChild(meta);
  if (post.title) card.appendChild(el("b", "", post.title));
  const text = el("div", "text", post.text); card.appendChild(text);
  if (post.text.split(String.fromCharCode(10)).length > 4 || post.text.length > 260) {
    const more = el("button", "more", "Lire tout"); more.type = "button";
    more.onclick = () => { const open = text.classList.toggle("open"); more.textContent = open ? "Replier" : "Lire tout"; };
    card.appendChild(more);
  }
  const current = post.visuals.find((v) => v.id === post.visual_id);
  if (current) {
    const d = current.data, asIs = (d.image_item_id && !d.title && !d.top && !d.bottom) || !Object.keys(d).length;
    const img = el("img", "visual " + (current.ratio === "4:5" ? "r45" : "r169")); img.alt = "Visuel " + tplName(current.template); img.src = current.image_url;
    const label = el("div", "vlabel", "v" + current.version + " · " + tplName(current.template) + (asIs ? "" : " · " + current.ratio) + (current.instruction ? " · « " + current.instruction + " »" : ""));
    const dl = el("a", "dl", "Télécharger l'image"); dl.href = current.image_url; dl.download = "post-" + post.id.slice(0, 8) + "-v" + current.version;
    card.append(img, label);
    if (current.reason) card.appendChild(el("div", "vreason", current.reason));
    card.appendChild(dl);
  }
  if (post.visuals.length > 1) {
    const strip = el("div", "versions");
    for (const v of post.visuals) {
      const b = el("button"); b.type = "button"; b.disabled = post.state !== "draft";
      b.setAttribute("aria-pressed", String(v.id === post.visual_id)); b.setAttribute("aria-label", "Version " + v.version + ", " + tplName(v.template) + ", " + v.ratio);
      const t = el("img"); t.alt = ""; t.src = v.image_url; b.append(t, el("span", "", "v" + v.version));
      b.onclick = async () => {
        try { replaceCard(card, await send("/me/posts/" + post.id + "/visual", "PUT", { visual_id: v.id })); err.textContent = ""; }
        catch (e) { err.textContent = "Version non choisie (" + e.message + ")."; }
      };
      strip.appendChild(b);
    }
    card.appendChild(strip);
  }
  for (const r of post.requests.filter((r) => r.status === "pending")) card.appendChild(el("div", "pending", "Consigne transmise à l'agent, nouvelle version à venir : « " + r.instruction + " »"));

  const btns = el("div", "btns");
  if (post.state === "draft") {
    const ok = el("button", "validate", "Valider · brouillon Buffer"); ok.type = "button";
    ok.onclick = async () => {
      try { replaceCard(card, await send("/me/posts/" + post.id + "/validate", "POST", { validated: true })); err.textContent = ""; }
      catch (e) { err.textContent = "Pas validé (" + e.message + ")."; }
    };
    const again = el("button", "", "Demander une nouvelle visu"); again.type = "button";
    again.setAttribute("aria-expanded", String(openRegen.has(post.id)));
    btns.append(ok, again);
    card.appendChild(btns);
    const form = regenForm(post, current, card);
    form.hidden = !openRegen.has(post.id);
    again.onclick = () => { form.hidden = !form.hidden; again.setAttribute("aria-expanded", String(!form.hidden)); form.hidden ? openRegen.delete(post.id) : openRegen.add(post.id); };
    card.appendChild(form);
  } else if (post.state === "pending_buffer") {
    const back = el("button", "", "Annuler la validation"); back.type = "button";
    back.onclick = async () => {
      try { replaceCard(card, await send("/me/posts/" + post.id + "/validate", "POST", { validated: false })); err.textContent = ""; }
      catch (e) { err.textContent = "Validation non annulée (" + e.message + ")."; }
    };
    btns.appendChild(back); card.appendChild(btns);
  }
  return card;
}

function regenForm(post, current, card) {
  const form = el("div", "regen");
  let template = current ? current.template : "flow", ratio = current ? current.ratio : (post.channel === "linkedin" ? "4:5" : "16:9");
  const chipRow = (options, get, set) => {
    const row = el("div", "chips");
    const draw = () => { row.innerHTML = ""; for (const [id, name] of options) { const b = el("button", "chip", name); b.type = "button"; b.setAttribute("aria-pressed", String(get() === id)); b.onclick = () => { set(id); draw(); }; row.appendChild(b); } };
    draw(); return row;
  };
  const input = el("input"); input.type = "text"; input.maxLength = 200; input.placeholder = "Consigne d'une ligne (optionnel), ex. « titre : 45 min → 4 min »";
  const go = el("button", "", "Générer la nouvelle version"); go.type = "button";
  const note = el("small", "", "« titre : … » change le titre tout de suite. Toute autre consigne part à l'agent, qui renverra une version revue.");
  go.onclick = async () => {
    go.disabled = true; go.textContent = "Génération…";
    try { openRegen.delete(post.id); replaceCard(card, await send("/me/posts/" + post.id + "/visuals", "POST", { template, ratio, instruction: input.value })); err.textContent = ""; }
    catch (e) { err.textContent = "Pas de nouvelle visu (" + e.message + ")."; go.disabled = false; go.textContent = "Générer la nouvelle version"; }
  };
  form.append(chipRow(TEMPLATES, () => template, (v) => { template = v; }), chipRow(RATIOS, () => ratio, (v) => { ratio = v; }), input, go, note);
  return form;
}

function empty(title, sub) {
  stage.innerHTML = '<div class="empty"><b></b><span></span></div>';
  stage.querySelector("b").textContent = title;
  stage.querySelector("span").textContent = sub;
  controls.hidden = true;
}

function cardEl(item, back) {
  const el = document.createElement("div");
  el.className = "card" + (back ? " back" : "");
  el.innerHTML = '<img alt=""><div class="txt"><div class="t"></div><div class="c"></div></div>' +
    '<div class="stamp nope">Non</div><div class="stamp funny">Ça marche</div><div class="stamp post">Je le posterais</div>';
  el.querySelector("img").src = "/img/" + item.id;
  el.querySelector("img").alt = item.title || "meme";
  el.querySelector(".t").textContent = item.title;
  el.querySelector(".c").textContent = [item.caption, frDate(item.date)].filter(Boolean).join(" · ");
  return el;
}

function render() {
  progress.textContent = queue.length ? (done + 1) + " / " + total : "";
  stage.innerHTML = "";
  if (!queue.length) return empty("Fini", "Plus rien à swiper. Demande un nouveau batch en haut.");
  if (queue[1]) stage.appendChild(cardEl(queue[1], true));
  const top = cardEl(queue[0], false);
  stage.appendChild(top);
  const hint = document.createElement("div"); hint.className = "hint"; hint.textContent = "↗ posterais"; stage.appendChild(hint);
  controls.hidden = view !== "swipe";
  drag(top);
}

function verdictFor(dx, dy) {
  if (dx > 60 && dy < -70) return "funny_postable";
  if (dx > 100) return "funny";
  if (dx < -100) return "nope";
  return null;
}

function stamps(el, v) {
  el.querySelector(".stamp.nope").style.opacity = v === "nope" ? 1 : 0;
  el.querySelector(".stamp.funny").style.opacity = v === "funny" ? 1 : 0;
  el.querySelector(".stamp.post").style.opacity = v === "funny_postable" ? 1 : 0;
}

function drag(el) {
  let x0 = 0, y0 = 0, dx = 0, dy = 0, on = false;
  el.addEventListener("pointerdown", (e) => { if (busy) return; on = true; x0 = e.clientX; y0 = e.clientY; el.setPointerCapture(e.pointerId); el.style.transition = "none"; });
  el.addEventListener("pointermove", (e) => {
    if (!on) return;
    dx = e.clientX - x0; dy = e.clientY - y0;
    el.style.transform = "translate(" + dx + "px," + dy + "px) rotate(" + dx / 18 + "deg)";
    stamps(el, verdictFor(dx, dy));
  });
  const end = () => {
    if (!on) return; on = false;
    const v = verdictFor(dx, dy);
    if (v) decide(v, dx, dy);
    else { el.style.transition = "transform .25s"; el.style.transform = ""; stamps(el, null); }
    dx = dy = 0;
  };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}

async function decide(verdict, dx, dy) {
  if (busy || !queue.length) return;
  busy = true; err.textContent = ""; redoStatus.textContent = "";
  const el = stage.querySelector(".card:not(.back)");
  const item = queue[0];
  const out = verdict === "nope" ? [-600, dy || 0] : verdict === "funny" ? [600, dy || 0] : [520, -700];
  if (el) { stamps(el, verdict); el.style.transition = "transform .3s ease-in"; el.style.transform = "translate(" + out[0] + "px," + out[1] + "px) rotate(" + out[0] / 20 + "deg)"; }
  try {
    const res = await fetch("/me/judgments", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
      body: JSON.stringify({ item_id: item.id, verdict, tags: [...picked], comment: comment.value.trim() }) });
    if (!res.ok) throw new Error(String(res.status));
    const saved = await res.json();
    if (verdict === "funny_postable") { setPostCount(postCount + 1); last = { item_id: item.id, channels: saved.channels }; } else last = null;
    drawChanBar();
    queue.shift(); done++; comment.value = ""; picked.clear(); drawChips();
    setTimeout(() => { busy = false; render(); }, 250);
  } catch (e) {
    err.textContent = "Pas enregistré (" + e.message + "), réessaie.";
    busy = false; render();
  }
}

function frDate(d) {
  return d ? new Date(d + "T00:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" }) : "";
}

function setQuick(list) { quick = list; picked = new Set([...picked].filter((t) => quick.includes(t))); drawChips(); }

function drawChips() {
  chips.innerHTML = "";
  for (const t of quick) {
    const b = document.createElement("button");
    b.className = "chip"; b.type = "button"; b.textContent = t; b.dataset.tag = t;
    b.setAttribute("aria-pressed", picked.has(t) ? "true" : "false");
    chips.appendChild(b);
  }
}

document.getElementById("redo").onclick = async (e) => {
  if (busy || !queue.length) return;
  const instruction = [...picked, comment.value.trim()].filter(Boolean).join(" · ");
  if (!instruction) { err.textContent = "Écris d'abord ce qu'il faut changer dans l'image."; comment.focus(); return; }
  const button = e.currentTarget;
  busy = true; button.disabled = true; button.textContent = "Envoi…"; err.textContent = ""; redoStatus.textContent = "";
  try {
    const r = await fetch("/me/items/" + queue[0].id + "/redo", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ instruction }) });
    if (!r.ok) throw new Error(String(r.status));
    queue.shift(); done++; comment.value = ""; picked.clear(); drawChips();
    last = null; drawChanBar(); render();
    redoStatus.textContent = "Nouvelle version demandée. Elle arrivera ici, à swiper.";
  } catch (e) { err.textContent = "Demande non envoyée (" + e.message + "), réessaie."; }
  finally { busy = false; button.disabled = false; button.textContent = "↻ Refaire la visu"; }
};

document.addEventListener("keydown", (e) => {
  if (view !== "swipe" || busy || !queue.length || !settings.hidden || !requestsPanel.hidden) return;
  if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.target.isContentEditable || e.target.closest("input, textarea, select")) return;
  if (!["ArrowLeft", "ArrowRight", "ArrowUp"].includes(e.key)) return;
  const button = controls.querySelector('[aria-keyshortcuts="' + e.key + '"]');
  if (!button) return;
  e.preventDefault();
  button.click();
});

controls.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.tag) { picked.has(b.dataset.tag) ? picked.delete(b.dataset.tag) : picked.add(b.dataset.tag); drawChips(); return; }
  if (b.dataset.v) decide(b.dataset.v, 0, 0);
});

const requestsPanel = document.getElementById("requests");
const requestTheme = document.getElementById("request-theme");
const requestMessage = document.getElementById("request-message");
const requestList = document.getElementById("request-list");
async function loadRequests() {
  try {
    const res = await fetch("/me/batch-requests", { credentials: "same-origin" });
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    requestList.innerHTML = "";
    for (const r of data.requests) {
      const row = document.createElement("div"); row.className = "request-item";
      const title = document.createElement("b"); title.textContent = r.theme || "Sans thème";
      const detail = document.createElement("small");
      detail.textContent = new Date(r.requested_at).toLocaleString("fr-FR") + " · " + (r.status === "pending" ? "En cours" : "Livrée");
      row.append(title, detail); requestList.appendChild(row);
    }
  } catch { requestMessage.textContent = "Chargement des demandes impossible."; }
}
document.getElementById("new-batch").onclick = () => { requestsPanel.hidden = false; requestMessage.textContent = ""; loadRequests(); };
document.getElementById("request-cancel").onclick = () => { requestsPanel.hidden = true; };
document.getElementById("request-send").onclick = async (e) => {
  const button = e.currentTarget;
  button.disabled = true;
  try {
    const res = await fetch("/me/batch-requests", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ theme: requestTheme.value }) });
    if (!res.ok) throw new Error(String(res.status));
    requestTheme.value = ""; requestMessage.textContent = "Demande envoyée.";
    await loadRequests();
  } catch { requestMessage.textContent = "Demande non envoyée, réessaie."; }
  finally { button.disabled = false; }
};

const settings = document.getElementById("settings");
const quickInput = document.getElementById("quick");
const chanRows = document.getElementById("chan-rows");
function chanRow(c) {
  const row = document.createElement("div"); row.className = "chan-row"; row.dataset.id = c.id || "";
  const input = document.createElement("input"); input.value = c.name; input.maxLength = 30; input.placeholder = "Nom du canal";
  const del = document.createElement("button"); del.type = "button"; del.textContent = "Retirer";
  del.onclick = () => row.remove();
  row.append(input, del); chanRows.appendChild(row);
}
document.getElementById("chan-add").onclick = () => { if (chanRows.children.length < 8) chanRow({ id: "", name: "" }); };
document.getElementById("gear").onclick = () => {
  quickInput.value = quick.join(String.fromCharCode(10));
  chanRows.innerHTML = ""; channels.forEach(chanRow);
  settings.hidden = false;
};
document.getElementById("cancel").onclick = () => { settings.hidden = true; };
document.getElementById("save").onclick = async () => {
  const list = quickInput.value.split(String.fromCharCode(10)).map((t) => t.trim()).filter(Boolean).slice(0, 6);
  const chans = [...chanRows.children].map((r) => ({ id: r.dataset.id || undefined, name: r.querySelector("input").value.trim() })).filter((c) => c.name);
  const res = await fetch("/me/settings", { method: "PUT", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ quick_comments: list, channels: chans }) });
  if (!res.ok) { err.textContent = res.status === 400 ? "Réglages non enregistrés : garde 1 à 8 canaux nommés." : "Réglages non enregistrés (" + res.status + ")."; return; }
  const saved = await res.json();
  setQuick(saved.quick_comments); channels = saved.channels;
  if (last) { last.channels = last.channels.filter((c) => channels.some((k) => k.id === c)); if (!last.channels.length) last = null; }
  drawChanBar();
  settings.hidden = true;
  if (view === "post") loadPost();
};
load();
</script>
<script src="https://havesome-feedback.havesomecode.io/widget.js" data-project="meme-train" data-lang="fr" defer></script>
</body>
</html>`;
