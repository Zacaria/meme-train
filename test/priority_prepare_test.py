import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("route_drafts", ROOT / "scripts/route_drafts.py")
route = importlib.util.module_from_spec(spec)
spec.loader.exec_module(route)


def page(name, project):
    return {
        "id": name,
        "url": "https://notion.so/" + name,
        "properties": {
            "Idea": {"title": [{"plain_text": name}]},
            "Project": {"type": "select", "select": {"name": project} if project else None},
        },
    }


class PreparePriorityTest(unittest.TestCase):
    def test_old_sources_and_returned_renames(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            route.STATE_FILE = root / "state.json"
            route.IMG_DIR = root / "img"
            route.SNAPSHOT = root / "snapshot.json"
            route.SNAPSHOT.write_text('{"posts": []}')
            route.PRIORITIES = root / "priorities.json"
            route.PRIORITIES.write_text('["Pilotage", "Towako"]')
            route.COMM_CONFIG = root / "comm.yaml"
            route.COMM_CONFIG.write_text(
                "projects:\n  - {name: Pilotage, aliases: [hermes-pilotage]}\n  - {name: Towako, aliases: [jeu de voiture]}\n"
            )
            sources = {
                f"notion:{name}:linkedin": {"post_id": name, "project": project}
                for name, project in [("old", None), ("title", None), ("failed", None), ("renamed", "Towako")]
            }
            route.STATE_FILE.write_text(
                json.dumps(
                    {
                        "notion_since": "2026-01-01",
                        "posts_from_notion": sources,
                        **{f"post:{name}": {"due_at": "2030-01-01"} for name in ["old", "title", "failed", "renamed"]},
                    }
                )
            )
            returned = page("renamed", "hermes-pilotage")
            old = page("old", "jeu de voiture")
            title = page("title", None)
            title["properties"]["Idea"]["title"][0]["plain_text"] = "News about hermes-pilotage"
            lookups, writes = [], []

            def notion(method, path, body=None):
                if "/query" in path:
                    return {"results": [returned], "has_more": False}
                if path.startswith("/blocks/"):
                    return {"results": [], "has_more": False}
                lookups.append(path)
                if path == "/pages/failed":
                    raise OSError("offline")
                return {"/pages/old": old, "/pages/title": title}[path]

            pending = [
                {
                    "id": name,
                    "source_id": f"notion:{name}:linkedin",
                    "channel": "linkedin",
                    "text": name,
                    "title": name,
                    "visual_id": None,
                }
                for name in ["old", "failed", "title", "renamed"]
            ]

            def meme(method, path, body=None, raw=False):
                if method != "GET":
                    writes.append((method, path))
                    raise AssertionError("unexpected publication")
                return {"drafts": []} if path.startswith("/api/to-post/") else {"posts": pending}

            route.notion, route.meme = notion, meme
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                route.prepare()
            rows = [json.loads(line) for line in output.getvalue().splitlines()]
            self.assertEqual([row["post_id"] for row in rows], ["title", "renamed", "old", "failed"])
            self.assertTrue(all(row["due_at"] == "2030-01-01" for row in rows))
            self.assertCountEqual(lookups, ["/pages/old", "/pages/title", "/pages/failed"])
            self.assertEqual(writes, [])
            route.PRIORITIES.write_text("{")
            lookups.clear()
            with contextlib.redirect_stdout(io.StringIO()):
                route.prepare()
            self.assertEqual(lookups, [])

    def test_paginated_sync_and_pending_order(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            route.STATE_FILE = root / "state.json"
            route.IMG_DIR = root / "img"
            route.SNAPSHOT = root / "snapshot.json"
            route.SNAPSHOT.write_text(
                '{"posts": [{"channel": "linkedin", "text": "duplicate", "status": "scheduled"}]}'
            )
            route.PRIORITIES = root / "project-priorities.json"
            for content in (None, "{", "{}", '["Towako", 1]', '["Towako", "Towako"]'):
                if content is not None:
                    route.PRIORITIES.write_text(content)
                self.assertEqual(route.project_priorities(), {})
            route.PRIORITIES.write_text(json.dumps(["Towako", "Bagaj"]))
            image = root / "image.png"
            image.write_bytes(b"fake")
            route.STATE_FILE.write_text(
                json.dumps(
                    {
                        "notion_since": "2026-01-01",
                        "post:old": {"due_at": "2030-01-01"},
                        "meme:linkedin": {
                            "text": "meme",
                            "image_path": str(image),
                            "notion_url": "https://notion.so/meme",
                        },
                    }
                )
            )
            created = []
            pages = [
                page("bagaj", "Bagaj"),
                page("unknown", None),
                page("towako", "Towako"),
                page("duplicate", "Towako"),
            ]

            def notion(method, path, body=None):
                if "/query" in path:
                    return {
                        "results": pages[2:] if body.get("start_cursor") else pages[:2],
                        "has_more": not body.get("start_cursor"),
                        "next_cursor": "next",
                    }
                ident = path.split("/")[2]
                return {
                    "results": [
                        {"type": "heading_2", "heading_2": {"rich_text": [{"plain_text": "Brouillon LinkedIn"}]}},
                        {"type": "paragraph", "paragraph": {"rich_text": [{"plain_text": ident}]}},
                    ],
                    "has_more": False,
                }

            pending = [
                {
                    "id": "unknown",
                    "source_id": "notion:unknown:linkedin",
                    "channel": "linkedin",
                    "text": "unknown",
                    "title": "unknown",
                    "visual_id": None,
                },
                {
                    "id": "old",
                    "source_id": "notion:bagaj:linkedin",
                    "channel": "linkedin",
                    "text": "old",
                    "title": "old",
                    "visual_id": None,
                },
                {
                    "id": "high",
                    "source_id": "notion:towako:linkedin",
                    "channel": "linkedin",
                    "text": "high",
                    "title": "high",
                    "visual_id": None,
                },
            ]

            def meme(method, path, body=None, raw=False):
                if method == "POST" and path == "/api/posts":
                    created.append(body["title"])
                    return {"id": body["title"]}
                if path.startswith("/api/to-post/drafts"):
                    return {
                        "drafts": [
                            {
                                "item_id": "meme",
                                "channel": "linkedin",
                                "image_url": "https://local/image",
                                "text": "meme",
                                "title": "meme",
                            }
                        ]
                    }
                if path.startswith("/api/posts?"):
                    return {"posts": pending}
                raise AssertionError((method, path))

            route.notion, route.meme, route.propose_visuals = notion, meme, lambda *args: None
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                route.prepare()
            self.assertEqual(created, ["towako", "bagaj", "unknown"])
            rows = [json.loads(line) for line in output.getvalue().splitlines()]
            self.assertEqual(
                [row.get("post_id", row.get("item_id")) for row in rows], ["high", "old", "meme", "unknown"]
            )
            self.assertEqual(rows[1]["due_at"], "2030-01-01")
            route.PRIORITIES.write_text("{")
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                route.prepare()
            self.assertEqual(
                [row.get("post_id", row.get("item_id")) for row in map(json.loads, output.getvalue().splitlines())],
                ["meme", "unknown", "old", "high"],
            )
            route.SNAPSHOT.write_text('{"posts": [], "retry_at": 99999999999}')
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                route.prepare()
            self.assertEqual(output.getvalue(), "")


if __name__ == "__main__":
    unittest.main()
