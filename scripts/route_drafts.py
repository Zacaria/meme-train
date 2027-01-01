#!/usr/bin/env python3
"""Route Notion drafts into Posts and validated memes/posts into Buffer drafts.

prepare synchronises Notion, then emits pending Buffer work (silent when empty).
done ITEM CHANNEL BUFFER_POST_ID and done-post POST_ID BUFFER_POST_ID record completion.
visual-requests emits pending instructions; answer-visual REQUEST_ID FILE submits template data.
choose-visual POST_ID chooses and adds a visual to a draft post.
demo runs offline assertions. Buffer scheduling remains gated by Pilotage validation.
Never touches ~/.hermes/cron/buffer_notes_state.json.
"""

import datetime as dt
import json
import os
import re
import subprocess
import sys
import textwrap
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ORIGIN = os.environ.get("MEME_TRAIN_ORIGIN", "https://meme-train.havesomecode.io")
TOKEN_FILE = Path(os.environ.get("MEME_TRAIN_TOKEN_FILE", "~/.config/meme-train/comm-x-service-token.env")).expanduser()
STATE_FILE = Path(os.environ.get("MEME_TRAIN_ROUTE_STATE", "~/.local/state/meme-train/route-drafts.json")).expanduser()
IMG_DIR = STATE_FILE.parent / "img"
CLAUDE = str(Path(os.environ.get("MEME_TRAIN_CLAUDE", "~/.local/bin/claude")).expanduser())
CHOICE_PROMPT = (Path(__file__).resolve().parent / "choose-visual.prompt.md").read_text()
ENV_FILE = Path(os.environ.get("HERMES_HOME", "~/.hermes")).expanduser() / ".env"
DATA_SOURCE = "64c011c4-76f2-4120-a92e-ca8c61616dc8"
NOTION_API = os.environ.get("MEME_TRAIN_NOTION_API", "https://api.notion.com/v1").rstrip("/")
SNAPSHOT = Path(os.environ.get("MEME_TRAIN_SNAPSHOT", "~/.hermes/pilotage/communications.json")).expanduser()
PRIORITIES = (
    Path(
        os.environ.get("HERMES_COMM_DATA_DIR")
        or (Path(os.environ.get("HERMES_HOME", "~/.hermes")).expanduser() / "plugin-data/hermes-comm")
    ).expanduser()
    / "project-priorities.json"
)
COMM_CONFIG = Path(
    os.environ.get("HERMES_COMM_CONFIG")
    or (Path(os.environ.get("HERMES_HOME", "~/.hermes")).expanduser() / "hermes-comm.yaml")
).expanduser()
SCHEMAS = {  # lengths mirror LIMITS in src/visuals.js
    "flow": '{ title (120), steps: 2 à 5 × ("texte" (48) | { label (48), detail (90) }) }',
    "before_after": "{ title (120), metric? (40), before: { value (16), label? (90) }, after: { value (16), label? (90) }, delta? (12) }",
    "compare": "{ title (120), left: { name (40), points: 1 à 5 × (80) }, right: { name (40), points: 1 à 5 × (80) } }",
    "meme": "{ top? (110), bottom? (110), title? (120), image_item_id? } (top et bottom requis sans image ; image_item_id seul = le mème tel quel, sans cadre ; tout texte ajouté remet le cadre)",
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
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={
            "User-Agent": "meme-train-route/1",
            **headers,
            **({"Content-Type": "application/json"} if data else {}),
        },
    )
    with urllib.request.urlopen(req, timeout=60) as res:
        return (res.read(), res.headers.get("content-type", "")) if raw else json.load(res)


def meme(method, path, body=None, raw=False):
    tok = env_file(TOKEN_FILE)
    h = {
        "CF-Access-Client-Id": tok["CF_ACCESS_CLIENT_ID"].strip(),
        "CF-Access-Client-Secret": tok["CF_ACCESS_CLIENT_SECRET"].strip(),
    }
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
    return [
        {"type": "paragraph", "paragraph": {"rich_text": [{"type": "text", "text": {"content": text[i : i + 2000]}}]}}
        for i in range(0, max(len(text), 1), 2000)
    ]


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
                match = re.match(
                    r"^\s*Brouillon\s+(LinkedIn|X)\b", plain(block[kind].get("rich_text", [])), re.IGNORECASE
                )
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


def choose_visual(text, channel):
    feedback = meme("GET", "/api/feedback")["feedback"]
    posts = meme("GET", "/api/posts")["posts"]
    drafts = meme("GET", "/api/to-post/drafts")["drafts"]
    items = meme("GET", "/api/to-post?" + urllib.parse.urlencode({"channel": channel}))["items"]
    words = lambda url: urllib.parse.unquote(urllib.parse.urlparse(url or "").path)
    excluded = {d["item_id"] for d in drafts if d["channel"] == channel}
    for post in posts:
        if post["channel"] == channel:
            selected = next((v for v in post["visuals"] if v["id"] == post["visual_id"]), None)
            if selected and selected["data"].get("image_item_id"):
                excluded.add(selected["data"]["image_item_id"])
    memes = [
        {
            "image_item_id": i["item_id"],
            "title": i["title"],
            "caption": i["caption"],
            "words": words(i["source_url"]),
            "comment": i["comment"],
            **({"lang": i["lang"]} if channel != "linkedin" else {}),
        }
        for i in items
        if i["item_id"] not in excluded
        and (i["images"].get(channel) is not None if channel == "linkedin" else i["lang"] in ("fr", "en"))
    ]
    payload = {
        "channel": channel,
        "language": "français" if channel == "linkedin" else "celle de `post`, ou celle du mème repris",
        "post": text,
        "templates": SCHEMAS,
        "judgments": [
            {**{k: f[k] for k in ("title", "caption", "verdict", "tags", "comment")}, "words": words(f["image_url"])}
            for f in feedback
        ],
        "visual_feedback": [
            {"post_title": p["title"], "template": r["template"], "instruction": r["instruction"]}
            for r, p in sorted(((r, p) for p in posts for r in p["requests"]), key=lambda x: x[0]["requested_at"])
        ],
        "memes": memes,
    }
    schema = {
        "type": "object",
        "properties": {
            "template": {"type": "string", "enum": list(SCHEMAS)},
            "data": {"type": "object"},
            "reason": {"type": "string", "maxLength": 200},
        },
        "required": ["template", "data", "reason"],
    }
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    # The agent deliberately has no tools: it can only choose from the supplied context.
    result = subprocess.run(
        [
            CLAUDE,
            "-p",
            "--tools",
            "",
            "--strict-mcp-config",
            "--setting-sources",
            "",
            "--no-session-persistence",
            "--model",
            "opus",
            "--system-prompt",
            CHOICE_PROMPT,
            "--output-format",
            "json",
            "--json-schema",
            json.dumps(schema),
        ],
        input=json.dumps(payload, ensure_ascii=False),
        text=True,
        capture_output=True,
        timeout=180,
        cwd=STATE_FILE.parent,
        check=False,
    )
    if result.returncode:
        raise RuntimeError(f"Claude exit {result.returncode}: {result.stderr.strip()}")
    output = json.loads(result.stdout)
    choice = output.get("structured_output")
    if (
        output.get("is_error")
        or not isinstance(choice, dict)
        or choice.get("template") not in SCHEMAS
        or not isinstance(choice.get("data"), dict)
        or not isinstance(choice.get("reason"), str)
        or not choice["reason"].strip()
    ):
        raise ValueError("réponse structurée invalide")
    image_id = choice["data"].get("image_item_id")
    if image_id is not None and image_id not in {i["image_item_id"] for i in memes}:
        raise ValueError("meme non disponible pour ce canal")
    return {
        "template": choice["template"],
        "data": choice["data"],
        "reason": textwrap.shorten(choice["reason"], 200, placeholder="…"),
    }


def propose_visuals(text, channel):
    try:
        return choose_visual(text, channel)
    except Exception as exc:  # noqa: BLE001 - without a choice, the Worker falls back on keywords
        print(f"choix du visuel : {str(exc).replace(chr(10), ' ')}", file=sys.stderr)
        return None


def project_priorities():
    try:
        names = json.loads(PRIORITIES.read_text(encoding="utf-8"))
        if (
            not isinstance(names, list)
            or any(not isinstance(name, str) or not name.strip() for name in names)
            or len(set(names)) != len(names)
        ):
            return {}
        return {name: index for index, name in enumerate(names)}
    except (OSError, UnicodeError, ValueError):
        return {}


def project_settings(ranks):
    # shortcut: aliases require system PyYAML; use priority names alone when unavailable.
    try:
        result = subprocess.run(
            [
                "/usr/bin/python3",
                "-I",
                "-c",
                'import json,sys,yaml; print(json.dumps((yaml.safe_load(open(sys.argv[1], encoding="utf-8")) or {}).get("projects", [])))',
                str(COMM_CONFIG),
            ],
            capture_output=True,
            text=True,
            check=True,
            timeout=5,
        )
        entries = json.loads(result.stdout)
        if not isinstance(entries, list):
            raise ValueError("invalid projects")  # noqa: TRY004 - caught below to fall back on priority names
        return [
            entry
            for entry in entries
            if isinstance(entry, dict)
            and isinstance(entry.get("name"), str)
            and isinstance(entry.get("aliases", []), list)
            and all(isinstance(a, str) and a for a in entry.get("aliases", []))
        ]
    except (OSError, ValueError, subprocess.SubprocessError):
        return [{"name": name} for name in ranks]


def match_project(value, title, projects):
    text = value or title
    for entry in projects:
        for name in [entry["name"], *entry.get("aliases", [])]:
            if re.search(r"(?<!\w)" + re.escape(name) + r"(?!\w)", text or "", re.IGNORECASE):
                return entry["name"]
    return value


def page_project(page, projects):
    props = page.get("properties", {})
    value = (props.get("Project", {}).get("select") or {}).get("name")
    return match_project(value, plain(props.get("Idea", {}).get("title", [])), projects)


def sync_notion(state, ranks, projects):
    if "notion_since" not in state:
        state["notion_since"] = dt.datetime.now(dt.UTC).isoformat()
        save(state)
    snapshot = json.loads(SNAPSHOT.read_text())
    sent = {
        (p.get("channel"), " ".join(p.get("text", "").split())) for p in snapshot["posts"]
    }  # any Buffer post, drafts included: validating would duplicate it
    sources = state.setdefault("posts_from_notion", {})
    cursor, pages = None, []
    while True:
        body = {
            "filter": {
                "and": [
                    {"property": "Stage", "select": {"equals": "Draft"}},
                    {"timestamp": "last_edited_time", "last_edited_time": {"on_or_after": state["notion_since"]}},
                ]
            },
            "page_size": 100,
        }
        if cursor:
            body["start_cursor"] = cursor
        result = notion("POST", f"/data_sources/{DATA_SOURCE}/query", body)
        pages.extend(result["results"])
        if not result.get("has_more"):
            break
        cursor = result["next_cursor"]
    for page in sorted(pages, key=lambda page: ranks.get(page_project(page, projects), len(ranks))):
        project = page_project(page, projects)
        for source, entry in sources.items():
            if source.startswith(f"notion:{page['id']}:") and entry.get("project") != project:
                entry["project"] = project
                save(state)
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
            payload = {"text": text, "channel": channel, "title": title, "source_id": source}
            choice = propose_visuals(text, channel)
            if choice:
                payload["visuals"] = [choice]
            try:
                post = meme("POST", "/api/posts", payload)
            except urllib.error.HTTPError as exc:
                if exc.code != 400 or not choice:
                    raise
                print("visuel refusé, reprise avec les mots-clés", file=sys.stderr)
                del payload["visuals"]
                post = meme("POST", "/api/posts", payload)
            sources[source] = {"post_id": post["id"], "notion_url": page.get("url"), "project": project}
            save(state)
    return {page["id"] for page in pages}


def create_page(d, label, img_link):
    page = notion(
        "POST",
        "/pages",
        {
            "parent": {"data_source_id": DATA_SOURCE},
            "properties": {
                "Idea": {
                    "title": [
                        {
                            "text": {
                                "content": f"meme-train · {d.get('title') or d.get('item_id') or d['text'][:60]}"[:200]
                            }
                        }
                    ]
                },
                "Stage": {"select": {"name": "Draft"}},
                "Channels": {"multi_select": [{"name": label}]},
                "Origin": {"select": {"name": "Daily work"}},
                **({"Evidence URL": {"url": img_link}} if img_link else {}),
                "Observed": {
                    "date": {"start": (d.get("draft_at") or d.get("created_at") or dt.date.today().isoformat())[:10]}
                },
            },
            "children": [
                {
                    "type": "heading_3",
                    "heading_3": {"rich_text": [{"type": "text", "text": {"content": f"Texte {label} (Comm & X)"}}]},
                },
                *para(d["text"]),
                *(
                    [
                        {
                            "type": "paragraph",
                            "paragraph": {
                                "rich_text": [
                                    {
                                        "type": "text",
                                        "text": {
                                            "content": "Image (copie R2) : " + img_link,
                                            "link": {"url": img_link},
                                        },
                                    }
                                ]
                            },
                        }
                    ]
                    if img_link
                    else []
                ),
            ],
        },
    )
    # Read back: Stage, channel and the exact text must be stored.
    back = notion("GET", f"/pages/{page['id']}")
    blocks = notion("GET", f"/blocks/{page['id']}/children?page_size=100")["results"]
    stored = "".join(t["plain_text"] for b in blocks if b["type"] == "paragraph" for t in b["paragraph"]["rich_text"])
    ok = (
        back["properties"]["Stage"]["select"]["name"] == "Draft"
        and [o["name"] for o in back["properties"]["Channels"]["multi_select"]] == [label]
        and stored.startswith(d["text"])
        and (not img_link or img_link in stored)
    )
    if not ok:
        raise RuntimeError(f"Notion readback mismatch for page {page['id']}")
    return page["id"], page["url"]


def prepare():
    state = load()
    ranks = project_priorities()
    projects = project_settings(ranks) if ranks else []
    seen_pages = set()
    try:
        seen_pages = sync_notion(state, ranks, projects)
    except Exception as exc:  # noqa: BLE001 - a Notion failure must not stop the Buffer drafts
        print(f"Notion sync: {str(exc).replace(chr(10), ' ')}", file=sys.stderr)
    # Before any due_at is set: a date chosen while Buffer refuses calls would be past once it answers again.
    if SNAPSHOT.exists() and (json.loads(SNAPSHOT.read_text()).get("retry_at") or 0) > time.time():
        return
    out = []
    drafts = meme("GET", "/api/to-post/drafts?state=pending_buffer")["drafts"]
    posts = meme("GET", "/api/posts?state=pending_buffer")["posts"]
    sources = state.get("posts_from_notion", {})
    if ranks:
        fetched = {}
        for post in posts:
            source = post.get("source_id") or ""
            entry = sources.get(source)
            parts = source.split(":")
            if (
                entry is None
                or entry.get("project")
                or len(parts) != 3
                or parts[0] != "notion"
                or not parts[1]
                or parts[1] in seen_pages
            ):
                continue
            page_id = parts[1]
            if page_id not in fetched:
                try:
                    fetched[page_id] = page_project(notion("GET", f"/pages/{page_id}"), projects)
                except Exception as exc:  # noqa: BLE001 - one unreadable page must not stop the others
                    print(f"Notion project {page_id}: {str(exc).replace(chr(10), ' ')}", file=sys.stderr)
                    fetched[page_id] = None
            if fetched[page_id]:
                entry["project"] = fetched[page_id]
                save(state)
    pending = [("meme", draft) for draft in drafts] + [("post", post) for post in posts]
    pending.sort(
        key=lambda item: ranks.get(
            match_project(sources.get(item[1].get("source_id"), {}).get("project"), None, projects), len(ranks)
        )
    )
    for kind, item in pending:
        if kind == "meme":
            d = item
            if d["channel"] not in CHANNELS:
                print(f"skip {d['item_id']}: channel {d['channel']} has no Buffer channel", file=sys.stderr)
                continue
            buffer_channel, label, hour = CHANNELS[d["channel"]]
            key = f"{d['item_id']}:{d['channel']}"
            if not d["image_url"]:
                print(f"skip {key}: pas d'image dans la langue du canal", file=sys.stderr)
                continue
            image_path = urllib.parse.urlparse(d["image_url"]).path
            image_key = image_path.rsplit("/", 1)[-1]
            st = state.get(key)
            if st and st.get("text") != d["text"]:
                if st.get("buffer_post_id"):
                    print(f"skip {key}: already in Buffer {st['buffer_post_id']}, text changed after", file=sys.stderr)
                    continue
                st = None  # Comm & X replaced the text before Buffer: new Notion page
            if not st:
                img_link = f"{ORIGIN}/img/{image_key}"  # Access-protected UI route: opens for Zacaria
                page_id, page_url = create_page(d, label, img_link)
                st = state[key] = {
                    "item_id": d["item_id"],
                    "channel": d["channel"],
                    "text": d["text"],
                    "notion_page_id": page_id,
                    "notion_url": page_url,
                }
                save(state)
            if st.get("buffer_post_id"):
                continue  # Buffer done, only the in-buffer call failed: `done` again
            if (
                not st.get("image_path")
                or not Path(st["image_path"]).exists()
                or Path(st["image_path"]).stem != image_key
            ):
                body, ctype = meme("GET", image_path, raw=True)
                IMG_DIR.mkdir(parents=True, exist_ok=True)
                path = IMG_DIR / f"{image_key}.{EXT.get(ctype.split(';')[0], 'png')}"
                path.write_bytes(body)
                st["image_path"] = str(path)
                save(state)
            out.append(
                {
                    "kind": "meme",
                    "done": f"python3 -I ~/repos/meme-train/scripts/route_drafts.py done {d['item_id']} {d['channel']} <buffer_post_id>",
                    "item_id": d["item_id"],
                    "channel": d["channel"],
                    "buffer_channel_id": buffer_channel,
                    "due_at": st.setdefault("due_at", due_at(hour)),
                    "text": d["text"],
                    "title": d["title"],
                    "image_path": st["image_path"],
                    "image_size": Path(st["image_path"]).stat().st_size,
                    "notion_url": st["notion_url"],
                }
            )
        else:
            post = item
            if post["channel"] not in CHANNELS:
                continue
            buffer_channel, label, hour = CHANNELS[post["channel"]]
            st = state.setdefault(f"post:{post['id']}", {})
            notes = []
            if (
                st.get("buffer_post_id")
                and "text" in st
                and "visual_id" in st
                and (st["text"] != post["text"] or st["visual_id"] != post["visual_id"])
            ):
                stale = st.pop("buffer_post_id")
                st["stale_buffer_post_id"] = stale
                save(state)
            if st.get("stale_buffer_post_id"):
                notes.append(
                    f"Le brouillon Buffer {st['stale_buffer_post_id']} porte une ancienne version : signale-le dans ta réponse, à supprimer."
                )
            if st.get("buffer_post_id"):
                meme("POST", f"/api/posts/{post['id']}/in-buffer", {})
                st["in_buffer_at"] = dt.datetime.now(dt.UTC).isoformat(timespec="seconds")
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
                    st["notion_page_id"], st["notion_url"] = create_page(
                        post, label, f"{ORIGIN}/visuals/{post['visual_id']}.png" if post["visual_id"] else None
                    )
                save(state)
            path = None
            if post["visual_id"]:
                name = f"post-{post['id']}-{post['visual_id']}"
                path = next(IMG_DIR.glob(f"{name}.*"), None)
                if not path:
                    body, ctype = meme("GET", urllib.parse.urlparse(post["image_url"]).path, raw=True)
                    IMG_DIR.mkdir(parents=True, exist_ok=True)
                    path = IMG_DIR / f"{name}.{EXT.get(ctype.split(';')[0], 'png')}"
                    path.write_bytes(body)
                # Buffer adds an upload to the images already there, and step 1 may reuse an older draft of this post.
                notes.append(
                    "Si le brouillon réutilisé a déjà une image, retire-la avant l'étape 2 : à l'étape 3 il ne doit en rester qu'une, image_path."
                )
            else:
                notes.append("Post sans visuel : saute l'étape 2 et ne vérifie pas d'image.")
            st["text"], st["visual_id"] = post["text"], post["visual_id"]
            out.append(
                {
                    "kind": "post",
                    "post_id": post["id"],
                    "channel": post["channel"],
                    "buffer_channel_id": buffer_channel,
                    "due_at": st.setdefault("due_at", due_at(hour)),
                    "text": post["text"],
                    "title": post["title"],
                    "image_path": str(path) if path else None,
                    "image_size": path.stat().st_size if path else 0,
                    "notion_url": st["notion_url"],
                    **({"note": " ".join(notes)} if notes else {}),
                    "done": f"python3 -I ~/repos/meme-train/scripts/route_drafts.py done-post {post['id']} <buffer_post_id>",
                }
            )
    save(state)
    for o in out:
        # The monitor wakes the agent only when this output changes: the date retries a failed draft once a day.
        print(json.dumps({**o, "asked_on": dt.date.today().isoformat()}, ensure_ascii=False))


def done(item_id, channel, post_id):
    state = load()
    st = state[f"{item_id}:{channel}"]
    st["buffer_post_id"] = post_id
    save(state)
    res = meme("POST", f"/api/to-post/{item_id}/in-buffer", {"channel": channel})
    st["in_buffer_at"] = dt.datetime.now(dt.UTC).isoformat(timespec="seconds")
    save(state)
    print(
        json.dumps(
            {
                "item_id": item_id,
                "channel": channel,
                "buffer_post_id": post_id,
                "notion_url": st["notion_url"],
                "meme_train": res,
            },
            ensure_ascii=False,
        )
    )


def done_post(post_id, buffer_post_id):
    state = load()
    st = state.setdefault(f"post:{post_id}", {})
    st["buffer_post_id"] = buffer_post_id
    save(state)
    if "text" in st and "visual_id" in st:
        current = next((p for p in meme("GET", "/api/posts")["posts"] if p["id"] == post_id), None)
        if not current or current["text"] != st["text"] or current["visual_id"] != st["visual_id"]:
            sys.exit("Le post a changé depuis la création du brouillon Buffer ; il reste à reprendre.")
    res = meme("POST", f"/api/posts/{post_id}/in-buffer", {})
    st["in_buffer_at"] = dt.datetime.now(dt.UTC).isoformat(timespec="seconds")
    save(state)
    print(json.dumps({"post_id": post_id, "buffer_post_id": buffer_post_id, "meme_train": res}, ensure_ascii=False))


def visual_requests():
    for r in meme("GET", "/api/visual-requests?status=pending")["requests"]:
        out = {k: r[k] for k in ("post_id", "channel", "instruction", "template", "ratio", "post_text", "base")}
        out.update(
            request_id=r["id"],
            schema=SCHEMAS[r["template"]],
            answer=f"python3 -I ~/repos/meme-train/scripts/route_drafts.py answer-visual {r['id']} <fichier.json>",
        )
        print(json.dumps(out, ensure_ascii=False))


def answer_visual(request_id, filename):
    try:
        post = meme("POST", f"/api/visual-requests/{request_id}/visual", json.loads(Path(filename).read_text()))
    except urllib.error.HTTPError as exc:
        print(f"HTTP {exc.code}: {exc.read().decode('utf-8', errors='replace')}", file=sys.stderr)
        sys.exit(1)
    visual = next(v for v in reversed(post["visuals"]) if v["origin"] == "agent")
    print(
        json.dumps(
            {
                "request_id": request_id,
                "post_id": post["id"],
                "visual_id": visual["id"],
                "image_url": visual["image_url"],
            },
            ensure_ascii=False,
        )
    )


def choose_visual_command(post_id):
    try:
        post = next((p for p in meme("GET", "/api/posts")["posts"] if p["id"] == post_id), None)
        if not post:
            raise ValueError("post inconnu")
        if post["state"] != "draft":
            raise ValueError("le post n'est pas en brouillon")
        choice = choose_visual(post["text"], post["channel"])
        updated = meme("POST", f"/api/posts/{post_id}/visuals", choice)
        visual = next(v for v in updated["visuals"] if v["id"] == updated["visual_id"])
        print(
            json.dumps(
                {
                    "post_id": post_id,
                    "visual_id": visual["id"],
                    "template": visual["template"],
                    "reason": visual["reason"],
                    "image_url": visual["image_url"],
                },
                ensure_ascii=False,
            )
        )
    except Exception as exc:  # noqa: BLE001 - command line: any failure becomes one readable line
        sys.exit(f"choix du visuel : {str(exc).replace(chr(10), ' ')}")


def demo():
    assert due_at("08:15", dt.date(2026, 12, 19)) == "2026-12-28T08:15:00+01:00"  # Sat + 8 = Sun -> Mon
    assert due_at("18:30", dt.date(2026, 12, 21)) == "2026-12-29T18:30:00+01:00"  # Mon + 8 = Tue
    assert len(para("a" * 4001)) == 3

    def block(kind, text):
        return {"type": kind, kind: {"rich_text": [{"plain_text": text}]}}

    assert extract_drafts(
        [
            block("heading_2", "Brouillon LinkedIn v1"),
            block("paragraph", "ancien"),
            block("heading_2", "Brouillon LinkedIn v2"),
            block("paragraph", "nouveau"),
            block("bulleted_list_item", "un"),
            block("bulleted_list_item", "deux"),
            {"type": "divider"},
            block("paragraph", "privé"),
        ]
    ) == {"linkedin": "nouveau\n\n- un\n- deux"}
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
    elif cmd == ["choose-visual"] and len(sys.argv) == 3:
        choose_visual_command(sys.argv[2])
    elif cmd == ["demo"]:
        demo()
    else:
        sys.exit(__doc__)
