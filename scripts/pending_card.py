#!/usr/bin/env python3
"""Keep one blocked Kanban card in sync with the number of memes waiting for Zacaria (no LLM).

Reads GET /api/pending with the Comm & X service token, then:
  count > 0, no open card -> create it (personal-projects, project meme-train, blocked)
  count > 0, count changed -> edit the card title
  count = 0               -> complete --force the card (never unblock: a worker would claim it)
The open card id lives in a state file. Run it outside a card worker (the Kanban fence blocks writes there).
"""

import argparse
import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

ORIGIN = os.environ.get("MEME_TRAIN_ORIGIN", "https://meme-train.havesomecode.io")
BOARD = "personal-projects"
PROJECT = "meme-train"
WORKSPACE = "worktree:/srv/hermes-ssd/workspaces/meme-train/pending-count"
HERMES = os.environ.get("HERMES_BIN", "hermes")
TOKEN_FILE = Path(os.environ.get("MEME_TRAIN_TOKEN_FILE", "~/.config/meme-train/comm-x-service-token.env")).expanduser()
STATE_FILE = Path(os.environ.get("MEME_TRAIN_STATE_FILE", "~/.local/state/meme-train/pending-card.json")).expanduser()
TITLE_RE = re.compile(r"^Swiper \d+ memes? qui t'attend")
BODY = f"""**Next action:** Ouvre {ORIGIN} et swipe les memes en attente.

Cette carte se met à jour toute seule (toutes les 15 min) et se ferme toute seule quand tout est swipé."""


def title(count):
    return f"Swiper {count} meme{'s' if count > 1 else ''} qui t'attend{'ent' if count > 1 else ''} dans meme-train"


def read_token():
    env = dict(
        line.split("=", 1) for line in TOKEN_FILE.read_text().splitlines() if "=" in line and not line.startswith("#")
    )
    return env["CF_ACCESS_CLIENT_ID"].strip(), env["CF_ACCESS_CLIENT_SECRET"].strip()


def fetch_pending():
    cid, secret = read_token()
    req = urllib.request.Request(
        ORIGIN + "/api/pending",
        headers={
            "CF-Access-Client-Id": cid,
            "CF-Access-Client-Secret": secret,
            "User-Agent": "meme-train-pending-card/1",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as res:
        data = json.load(res)
    if not isinstance(data.get("count"), int) or data["count"] < 0:
        raise ValueError("unexpected /api/pending answer")
    return data


def kanban(*args):
    env = {k: v for k, v in os.environ.items() if k not in ("HERMES_KANBAN_DB", "HERMES_KANBAN_BOARD")}
    out = subprocess.run(
        [HERMES, "kanban", "--board", BOARD, *args], check=False, capture_output=True, text=True, env=env, timeout=120
    )
    if out.returncode != 0:
        raise RuntimeError(f"hermes kanban {args[0]} failed: {(out.stderr or out.stdout).strip()}")
    return out.stdout


def card_status(card_id):
    try:
        return json.loads(kanban("show", "--json", card_id))["task"]["status"]
    except (RuntimeError, ValueError, KeyError):
        return None


def adopt_open_card():
    """State file lost: reuse an open card of ours instead of creating a second one."""
    for task in json.loads(kanban("list", "--json", "--status", "blocked")):
        if TITLE_RE.match(task.get("title", "")) and task.get("title", "").endswith("dans meme-train"):
            return task["id"]
    return None


def create_card(count):
    out = kanban(
        "create",
        title(count),
        "--body",
        BODY,
        "--assignee",
        "default",
        "--project",
        PROJECT,
        "--workspace",
        WORKSPACE,
        "--initial-status",
        "blocked",
        "--json",
    )
    try:
        data = json.loads(out)
        card_id = data["id"] if isinstance(data, dict) and "id" in data else data["task"]["id"]
    except (ValueError, KeyError, TypeError):
        found = re.search(r"\bt_[0-9a-f]+\b", out)
        if not found:
            raise RuntimeError("could not read the new card id: " + out.strip()[:200])
        card_id = found.group(0)
    return card_id


def load_state():
    try:
        return json.loads(STATE_FILE.read_text())
    except (OSError, ValueError):
        return {}


def save_state(state):
    STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state))
    tmp.replace(STATE_FILE)


def sync(count, state, dry_run=False):
    """Returns (new state, action) and performs the Kanban change unless dry_run."""
    card_id = state.get("card_id")
    if card_id and card_status(card_id) in ("done", "archived"):
        card_id = None
    if count == 0:
        if not card_id:
            return {}, "nothing to do"
        if not dry_run:
            kanban(
                "complete", "--force", "--summary", "Plus aucun meme en attente : carte fermée toute seule.", card_id
            )
        return {}, f"complete {card_id}"
    if not card_id and not state.get("card_id") and not dry_run:
        card_id = adopt_open_card()
        if card_id:
            state = {"card_id": card_id, "count": None}
    if not card_id:
        if dry_run:
            return state, f"create card ({count})"
        card_id = create_card(count)
        return {"card_id": card_id, "count": count}, f"create {card_id} ({count})"
    if state.get("count") == count and state.get("card_id") == card_id:
        return state, f"unchanged {card_id} ({count})"
    if not dry_run:
        kanban("edit", "--title", title(count), card_id)
    return {"card_id": card_id, "count": count}, f"edit {card_id} ({count})"


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="print the action, change nothing")
    args = ap.parse_args(argv)
    pending = fetch_pending()
    state, action = sync(pending["count"], load_state(), args.dry_run)
    if not args.dry_run:
        save_state(state)
    print(f"pending={pending['count']} oldest={pending.get('oldest_date')} -> {action}")


if __name__ == "__main__":
    try:
        main()
    except Exception as err:  # noqa: BLE001 - a timer run reports and retries 15 min later
        print(f"pending_card: {err}", file=sys.stderr)
        sys.exit(1)
