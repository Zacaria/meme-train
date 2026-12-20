#!/usr/bin/env python3
"""Route Comm & X texts (meme-train `pending_buffer`) into the usual communications path.

  prepare  For each pending (item, channel): create its Notion « Editorial ideas » page (Stage Draft)
           once, read it back, download the R2 image, then print one JSON line per entry that still
           needs its Buffer draft. Prints nothing when there is nothing to do (cron monitor = silent).
  done ITEM CHANNEL BUFFER_POST_ID
           Record the Notion <-> Buffer link in the state file, then POST /api/to-post/ITEM/in-buffer.

The Buffer draft itself is created by the cron agent with the Buffer MCP (no API key for scripts).
Never touches ~/.hermes/cron/buffer_notes_state.json: Zacaria's validation in Pilotage does that.
"""
import datetime as dt
import json
import os
import sys
import urllib.request
from pathlib import Path

ORIGIN = os.environ.get("MEME_TRAIN_ORIGIN", "https://meme-train.havesomecode.io")
TOKEN_FILE = Path(os.environ.get("MEME_TRAIN_TOKEN_FILE", "~/.config/meme-train/comm-x-service-token.env")).expanduser()
STATE_FILE = Path(os.environ.get("MEME_TRAIN_ROUTE_STATE", "~/.local/state/meme-train/route-drafts.json")).expanduser()
IMG_DIR = STATE_FILE.parent / "img"
ENV_FILE = Path(os.environ.get("HERMES_HOME", "~/.hermes")).expanduser() / ".env"
DATA_SOURCE = "64c011c4-76f2-4120-a92e-ca8c61616dc8"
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
    return http(method, "https://api.notion.com/v1" + path, {"Authorization": "Bearer " + key, "Notion-Version": "2025-09-03"}, body)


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


def create_page(d, label, img_link):
    page = notion("POST", "/pages", {
        "parent": {"data_source_id": DATA_SOURCE},
        "properties": {
            "Idea": {"title": [{"text": {"content": f"meme-train · {d['title'] or d['item_id']}"[:200]}}]},
            "Stage": {"select": {"name": "Draft"}},
            "Channels": {"multi_select": [{"name": label}]},
            "Origin": {"select": {"name": "Daily work"}},
            "Evidence URL": {"url": img_link},
            "Observed": {"date": {"start": d["draft_at"][:10]}},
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
        out.append({"item_id": d["item_id"], "channel": d["channel"], "buffer_channel_id": buffer_channel,
                    "due_at": st.setdefault("due_at", due_at(hour)), "text": d["text"], "title": d["title"],
                    "image_path": st["image_path"], "image_size": Path(st["image_path"]).stat().st_size,
                    "notion_url": st["notion_url"]})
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


def demo():
    assert due_at("08:15", dt.date(2026, 12, 19)) == "2026-12-28T08:15:00+01:00"  # Sat + 8 = Sun -> Mon
    assert due_at("18:30", dt.date(2026, 12, 21)) == "2026-12-29T18:30:00+01:00"  # Mon + 8 = Tue
    assert len(para("a" * 4001)) == 3
    print("ok")


if __name__ == "__main__":
    cmd = sys.argv[1:2]
    if cmd == ["prepare"]:
        prepare()
    elif cmd == ["done"] and len(sys.argv) == 5:
        done(*sys.argv[2:])
    elif cmd == ["demo"]:
        demo()
    else:
        sys.exit(__doc__)
