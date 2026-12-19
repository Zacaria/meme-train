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
</style>
</head>
<body>
<header><b>meme-train</b><div class="right"><span id="progress"></span><button id="new-batch">Nouveau batch</button><button id="gear" aria-label="Réglages">⚙</button></div></header>
<div id="tabs"><button id="tab-swipe" aria-pressed="true">Swiper</button><button id="tab-post" aria-pressed="false">À poster (<span id="postn">0</span>)</button></div>
<div id="filter" hidden></div>
<div id="list" hidden></div>
<div id="chanbar" hidden></div>
<div id="stage"></div>
<div class="controls" id="controls" hidden>
  <div class="chips" id="chips"></div>
  <textarea id="comment" placeholder="Commentaire (optionnel)" maxlength="2000"></textarea>
  <div class="actions">
    <button class="nope" data-v="nope">← Ça ne marche pas</button>
    <button class="funny" data-v="funny">Ça marche →</button>
    <button class="post" data-v="funny_postable">↗ Ça marche, je le posterais</button>
  </div>
</div>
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
const chips = document.getElementById("chips");
const list = document.getElementById("list");
const postn = document.getElementById("postn");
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
  render();
}

function setPostCount(n) { postCount = n; postn.textContent = n; }

async function showView(v) {
  view = v;
  document.getElementById("tab-swipe").setAttribute("aria-pressed", String(v === "swipe"));
  document.getElementById("tab-post").setAttribute("aria-pressed", String(v === "post"));
  list.hidden = v !== "post";
  filterBar.hidden = v !== "post";
  chanBar.hidden = v !== "swipe" || !last;
  stage.hidden = v !== "swipe";
  controls.hidden = v !== "swipe" || !queue.length;
  err.textContent = "";
  if (v === "post") await loadPost();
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
    el.querySelector(".chans").textContent = "À poster : " + it.channels.map(chanName).join(" · ");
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
  controls.hidden = false;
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
  busy = true; err.textContent = "";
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
  return d ? new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "";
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
</body>
</html>`;
