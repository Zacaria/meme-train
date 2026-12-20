#!/usr/bin/env python3
"""Route Notion drafts into Posts and validated memes/posts into Buffer drafts.

prepare synchronises Notion, then emits pending Buffer work (silent when empty).
done ITEM CHANNEL BUFFER_POST_ID and done-post POST_ID BUFFER_POST_ID record completion.
visual-requests emits pending instructions; answer-visual REQUEST_ID FILE submits template data.
demo runs offline assertions. Buffer scheduling remains gated by Pilotage validation.
Never touches ~/.hermes/cron/buffer_notes_state.json.
"""
import datetime as dt
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ORIGIN = os.environ.get("MEME_TRAIN_ORIGIN", "https://meme-train.havesomecode.io")
TOKEN_FILE = Path(os.environ.get("MEME_TRAIN_TOKEN_FILE", "~/.config/meme-train/comm-x-service-token.env")).expanduser()
STATE_FILE = Path(os.environ.get("MEME_TRAIN_ROUTE_STATE", "~/.local/state/meme-train/route-drafts.json")).expanduser()
IMG_DIR = STATE_FILE.parent / "img"
ENV_FILE = Path(os.environ.get("HERMES_HOME", "~/.hermes")).expanduser() / ".env"
DATA_SOURCE = "64c011c4-76f2-4120-a92e-ca8c61616dc8"
NOTION_API = os.environ.get("MEME_TRAIN_NOTION_API", "https://api.notion.com/v1").rstrip("/")
SNAPSHOT = Path(os.environ.get("MEME_TRAIN_SNAPSHOT", "~/.hermes/pilotage/communications.json")).expanduser()
SCHEMAS = {
    "flow": '{ title, steps: 2 à 5 × ("texte" | { label, detail }) }',
    "before_after": "{ title, metric?, before: { value, label? }, after: { value, label? }, delta? }",
    "compare": "{ title, left: { name, points[] }, right: { name, points[] } }",
    "meme": "{ top, bottom, title?, image_item_id? }",
}
# channel -> Buffer channel id, Notion Channels option, hour (Paris) used by the J-7 job
CHANNELS = {
    "linkedin": ("697a74ec31b76c40ca093733", "LinkedIn", "08:15"),
    "x": ("697a758631b76c40ca0939c5", "X", "18:30"),
}
EXT = {"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp"}


def env_file(path):
    return dict(l.split("=", 1) for l in path.read_text().splitlines() if "=" in l and not l.lstrip().startswith("#"))


def http(method, url, headers, body=None, raw=False):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={"User-Agent": "meme-train-route/1", **headers, **({"Content-Type": "application/json"} if data else {})})
    with urllib.request.urlopen(req, timeout=60) as res:
        return (res.read(), res.headers.get("content-type", "")) if raw else json.load(res)


def meme(method, path, body=None, raw=False):
    tok = env_file(TOKEN_FILE)
    h = {"CF-Access-Client-Id": tok["CF_ACCESS_CLIENT_ID"].strip(), "CF-Access-Client-Secret": tok["CF_ACCESS_CLIENT_SECRET"].strip()}
    return http(method, ORIGIN + path, h, body, raw)


def notion(method, path, body=None):
    key = os.environ.get("NOTION_API_KEY") or env_file(ENV_FILE)["NOTION_API_KEY"].strip().strip('"')
    return http(method, NOTION_API + path, {"Authorization": "Bearer " + key, "Notion-Version": "2025-09-03"}, body)


def load():
    return json.loads(STATE_FILE.read_text()) if STATE_FILE.exists() else {}


def save(state):
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=1))
    tmp.replace(STATE_FILE)


def para(text):
    # Notion caps one rich_text item at 2000 chars.
    return [{"type": "paragraph", "paragraph": {"rich_text": [{"type": "text", "text": {"content": text[i:i + 2000]}}]}} for i in range(0, max(len(text), 1), 2000)]


def due_at(hour, today=None):
    """First weekday at least 8 days out, at the channel's usual hour: J-7 fires only after his validation."""
    d = (today or dt.date.today()) + dt.timedelta(days=8)
    while d.weekday() >= 5:
        d += dt.timedelta(days=1)
    return f"{d.isoformat()}T{hour}:00+01:00"  # ponytail: winter offset, like the J-7 job; use zoneinfo if drafts are dated in summer


def plain(rich):
    return "".join(t.get("plain_text", "") for t in rich)


def children(page_id):
    result, cursor = [], None
    while True:
        query = {"page_size": 100}
        if cursor:
            query["start_cursor"] = cursor
        page = notion("GET", f"/blocks/{page_id}/children?" + urllib.parse.urlencode(query))
        result.extend(page["results"])
        if not page.get("has_more"):
            return result
        cursor = page["next_cursor"]


def extract_drafts(blocks):
    drafts, channel, parts, previous, count = {}, None, [], None, 0
    def finish():
        if channel is not None:
            drafts[channel] = "".join(parts).strip()
    for block in blocks:
        kind = block["type"]
        if kind.startswith("heading_") or kind == "divider":
            finish()
            channel, parts, previous, count = None, [], None, 0
            if kind.startswith("heading_"):
                match = re.match(r"^\s*Brouillon\s+(LinkedIn|X)\b", plain(block[kind].get("rich_text", [])), re.I)
                if match:
                    channel = match.group(1).lower()
            continue
        if channel is None or kind not in ("paragraph", "quote", "bulleted_list_item", "numbered_list_item"):
            continue
        text = plain(block[kind].get("rich_text", [])).strip()
        if not text:
            continue
        is_list = kind in ("bulleted_list_item", "numbered_list_item")
        if kind == "numbered_list_item":
            count = count + 1 if previous == kind else 1
            text = f"{count}. {text}"
        elif kind == "bulleted_list_item":
            text = "- " + text
        if parts:
            parts.append("\n" if is_list and previous in ("bulleted_list_item", "numbered_list_item") else "\n\n")
        parts.append(text)
        previous = kind
    finish()
    return drafts


def sync_notion(state):
    if "notion_since" not in state:
        state["notion_since"] = dt.datetime.now(dt.timezone.utc).isoformat()
        save(state)
    snapshot = json.loads(SNAPSHOT.read_text())
    sent = {(p.get("channel"), " ".join(p.get("text", "").split())) for p in snapshot["posts"]}  # any Buffer post, drafts included: validating would duplicate it
    sources = state.setdefault("posts_from_notion", {})
    cursor = None
    while True:
        body = {"filter": {"and": [{"property": "Stage", "select": {"equals": "Draft"}}, {"timestamp": "last_edited_time", "last_edited_time": {"on_or_after": state["notion_since"]}}]}, "page_size": 100}
        if cursor:
            body["start_cursor"] = cursor
        result = notion("POST", f"/data_sources/{DATA_SOURCE}/query", body)
        for page in result["results"]:
            title = plain(page["properties"]["Idea"]["title"])
            if title.startswith("meme-train · "):
                continue
            for channel, text in extract_drafts(children(page["id"])).items():
                source = f"notion:{page['id']}:{channel}"
                if source in sources:
                    continue
                if not text or len(text) > 5000 or (channel, " ".join(text.split())) in sent:
                    print(f"skip {source}: texte vide, trop long ou déjà dans Buffer", file=sys.stderr)
                    continue
                post = meme("POST", "/api/posts", {"text": text, "channel": channel, "title": title, "source_id": source})
                sources[source] = {"post_id": post["id"], "notion_url": page.get("url")}
                save(state)
        if not result.get("has_more"):
            break
        cursor = result["next_cursor"]


def create_page(d, label, img_link):
    page = notion("POST", "/pages", {
        "parent": {"data_source_id": DATA_SOURCE},
        "properties": {
            "Idea": {"title": [{"text": {"content": f"meme-train · {d.get('title') or d.get('item_id') or d['text'][:60]}"[:200]}}]},
            "Stage": {"select": {"name": "Draft"}},
            "Channels": {"multi_select": [{"name": label}]},
            "Origin": {"select": {"name": "Daily work"}},
            "Evidence URL": {"url": img_link},
            "Observed": {"date": {"start": (d.get("draft_at") or d.get("created_at") or dt.date.today().isoformat())[:10]}},
        },
        "children": [
            {"type": "heading_3", "heading_3": {"rich_text": [{"type": "text", "text": {"content": f"Texte {label} (Comm & X)"}}]}},
            *para(d["text"]),
            {"type": "paragraph", "paragraph": {"rich_text": [{"type": "text", "text": {"content": "Image (copie R2) : " + img_link, "link": {"url": img_link}}}]}},
        ],
    })
    # Read back: Stage, channel and the exact text must be stored.
    back = notion("GET", f"/pages/{page['id']}")
    blocks = notion("GET", f"/blocks/{page['id']}/children?page_size=100")["results"]
    stored = "".join(t["plain_text"] for b in blocks if b["type"] == "paragraph" for t in b["paragraph"]["rich_text"])
    ok = (back["properties"]["Stage"]["select"]["name"] == "Draft"
          and [o["name"] for o in back["properties"]["Channels"]["multi_select"]] == [label]
          and stored.startswith(d["text"]) and img_link in stored)
    if not ok:
        raise RuntimeError(f"Notion readback mismatch for page {page['id']}")
    return page["id"], page["url"]


def prepare():
    state = load()
    try:
        sync_notion(state)
    except Exception as exc:
        print(f"Notion sync: {str(exc).replace(chr(10), ' ')}", file=sys.stderr)
    out = []
    for d in meme("GET", "/api/to-post/drafts?state=pending_buffer")["drafts"]:
        if d["channel"] not in CHANNELS:
            print(f"skip {d['item_id']}: channel {d['channel']} has no Buffer channel", file=sys.stderr)
            continue
        buffer_channel, label, hour = CHANNELS[d["channel"]]
        key = f"{d['item_id']}:{d['channel']}"
        st = state.get(key)
        if st and st.get("text") != d["text"]:
            if st.get("buffer_post_id"):
                print(f"skip {key}: already in Buffer {st['buffer_post_id']}, text changed after", file=sys.stderr)
                continue
            st = None  # Comm & X replaced the text before Buffer: new Notion page
        if not st:
            img_link = f"{ORIGIN}/img/{d['item_id']}"  # Access-protected UI route: opens for Zacaria
            page_id, page_url = create_page(d, label, img_link)
            st = state[key] = {"item_id": d["item_id"], "channel": d["channel"], "text": d["text"], "notion_page_id": page_id, "notion_url": page_url}
            save(state)
        if st.get("buffer_post_id"):
            continue  # Buffer done, only the in-buffer call failed: `done` again
        if not st.get("image_path") or not Path(st["image_path"]).exists():
            body, ctype = meme("GET", f"/api/img/{d['item_id']}", raw=True)
            IMG_DIR.mkdir(parents=True, exist_ok=True)
            path = IMG_DIR / f"{d['item_id']}.{EXT.get(ctype.split(';')[0], 'png')}"
            path.write_bytes(body)
            st["image_path"] = str(path)
            save(state)
        out.append({"kind": "meme", "done": f"python3 -I ~/repos/meme-train/scripts/route_drafts.py done {d['item_id']} {d['channel']} <buffer_post_id>", "item_id": d["item_id"], "channel": d["channel"], "buffer_channel_id": buffer_channel,
                    "due_at": st.setdefault("due_at", due_at(hour)), "text": d["text"], "title": d["title"],
                    "image_path": st["image_path"], "image_size": Path(st["image_path"]).stat().st_size,
                    "notion_url": st["notion_url"]})
    for post in meme("GET", "/api/posts?state=pending_buffer")["posts"]:
        if post["channel"] not in CHANNELS:
            continue
        buffer_channel, label, hour = CHANNELS[post["channel"]]
        st = state.setdefault(f"post:{post['id']}", {})
        if st.get("buffer_post_id"):
            meme("POST", f"/api/posts/{post['id']}/in-buffer", {})
            st["in_buffer_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
            save(state)
            continue
        if not st.get("notion_url"):
            source = post.get("source_id") or ""
            entry = state.get("posts_from_notion", {}).get(source, {})
            if entry.get("notion_url"):
                st["notion_url"] = entry["notion_url"]
            elif source.startswith("notion:"):
                st["notion_url"] = "https://www.notion.so/" + source.split(":")[1].replace("-", "")
            else:
                st["notion_page_id"], st["notion_url"] = create_page(post, label, f"{ORIGIN}/visuals/{post['visual_id']}.png")
            save(state)
        path = IMG_DIR / f"post-{post['id']}-{post['visual_id']}.png"
        if not path.exists():
            body, _ = meme("GET", urllib.parse.urlparse(post["image_url"]).path, raw=True)
            IMG_DIR.mkdir(parents=True, exist_ok=True)
            path.write_bytes(body)
        out.append({"kind": "post", "post_id": post["id"], "channel": post["channel"], "buffer_channel_id": buffer_channel,
                    "due_at": st.setdefault("due_at", due_at(hour)), "text": post["text"], "title": post["title"],
                    "image_path": str(path), "image_size": path.stat().st_size, "notion_url": st["notion_url"],
                    "done": f"python3 -I ~/repos/meme-train/scripts/route_drafts.py done-post {post['id']} <buffer_post_id>"})
    save(state)
    for o in out:
        print(json.dumps(o, ensure_ascii=False))


def done(item_id, channel, post_id):
    state = load()
    st = state[f"{item_id}:{channel}"]
    st["buffer_post_id"] = post_id
    save(state)
    res = meme("POST", f"/api/to-post/{item_id}/in-buffer", {"channel": channel})
    st["in_buffer_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    save(state)
    print(json.dumps({"item_id": item_id, "channel": channel, "buffer_post_id": post_id, "notion_url": st["notion_url"], "meme_train": res}, ensure_ascii=False))


def done_post(post_id, buffer_post_id):
    state = load()
    st = state.setdefault(f"post:{post_id}", {})
    st["buffer_post_id"] = buffer_post_id
    save(state)
    res = meme("POST", f"/api/posts/{post_id}/in-buffer", {})
    st["in_buffer_at"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    save(state)
    print(json.dumps({"post_id": post_id, "buffer_post_id": buffer_post_id, "meme_train": res}, ensure_ascii=False))


def visual_requests():
    for r in meme("GET", "/api/visual-requests?status=pending")["requests"]:
        out = {k: r[k] for k in ("post_id", "channel", "instruction", "template", "ratio", "post_text", "base")}
        out.update(request_id=r["id"], schema=SCHEMAS[r["template"]], answer=f"python3 -I ~/repos/meme-train/scripts/route_drafts.py answer-visual {r['id']} <fichier.json>")
        print(json.dumps(out, ensure_ascii=False))


def answer_visual(request_id, filename):
    try:
        post = meme("POST", f"/api/visual-requests/{request_id}/visual", json.loads(Path(filename).read_text()))
    except urllib.error.HTTPError as exc:
        print(f"HTTP {exc.code}: {exc.read().decode('utf-8', errors='replace')}", file=sys.stderr)
        sys.exit(1)
    visual = next(v for v in reversed(post["visuals"]) if v["origin"] == "agent")
    print(json.dumps({"request_id": request_id, "post_id": post["id"], "visual_id": visual["id"], "image_url": visual["image_url"]}, ensure_ascii=False))


def demo():
    assert due_at("08:15", dt.date(2026, 12, 19)) == "2026-12-28T08:15:00+01:00"  # Sat + 8 = Sun -> Mon
    assert due_at("18:30", dt.date(2026, 12, 21)) == "2026-12-29T18:30:00+01:00"  # Mon + 8 = Tue
    assert len(para("a" * 4001)) == 3
    def block(kind, text):
        return {"type": kind, kind: {"rich_text": [{"plain_text": text}]}}
    assert extract_drafts([block("heading_2", "Brouillon LinkedIn v1"), block("paragraph", "ancien"),
                           block("heading_2", "Brouillon LinkedIn v2"), block("paragraph", "nouveau"),
                           block("bulleted_list_item", "un"), block("bulleted_list_item", "deux"),
                           {"type": "divider"}, block("paragraph", "privé")]) == {"linkedin": "nouveau\n\n- un\n- deux"}
    print("ok")


if __name__ == "__main__":
    cmd = sys.argv[1:2]
    if cmd == ["prepare"]:
        prepare()
    elif cmd == ["done"] and len(sys.argv) == 5:
        done(*sys.argv[2:])
    elif cmd == ["done-post"] and len(sys.argv) == 4:
        done_post(*sys.argv[2:])
    elif cmd == ["visual-requests"] and len(sys.argv) == 2:
        visual_requests()
    elif cmd == ["answer-visual"] and len(sys.argv) == 4:
        answer_visual(*sys.argv[2:])
    elif cmd == ["demo"]:
        demo()
    else:
        sys.exit(__doc__)
