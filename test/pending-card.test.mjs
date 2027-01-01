// scripts/pending_card.py against a fake /api/pending and a fake `hermes` that logs its calls.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "pending-card-"));
const log = join(dir, "calls.log");
const status = join(dir, "status");
writeFileSync(join(dir, "token.env"), "CF_ACCESS_CLIENT_ID=id\nCF_ACCESS_CLIENT_SECRET=secret\n");
writeFileSync(status, "blocked");
writeFileSync(
  join(dir, "hermes"),
  `#!/bin/sh
printf "%s " "$@" | tr "\\n" " " >> ${log}; echo >> ${log}
case "$*" in
  *" create "*) echo '{"id":"t_abc123"}' ;;
  *" show "*) echo '{"task":{"status":"'$(cat ${status})'"}}' ;;
  *" list "*) echo '[]' ;;
esac
`,
);
chmodSync(join(dir, "hermes"), 0o755);

let count = 2;
let seenHeaders;
const server = createServer((req, res) => {
  seenHeaders = req.headers;
  res
    .writeHead(200, { "content-type": "application/json" })
    .end(JSON.stringify({ count, oldest_date: count ? "2026-12-19" : null }));
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const exec = promisify(execFile);
// async: the fake API runs in this process, a sync call would block it
after(() => server.close());
const run = async (...args) =>
  (
    await exec("python3", ["-I", "scripts/pending_card.py", ...args], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        MEME_TRAIN_ORIGIN: `http://127.0.0.1:${server.address().port}`,
        MEME_TRAIN_TOKEN_FILE: join(dir, "token.env"),
        MEME_TRAIN_STATE_FILE: join(dir, "state.json"),
        HERMES_BIN: join(dir, "hermes"),
      },
    })
  ).stdout;
const calls = () =>
  existsSync(log)
    ? readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((l) => l.trim())
    : [];

test("one card follows the pending count and closes by itself", async () => {
  assert.match(await run("--dry-run"), /create card \(2\)/);
  assert.deepEqual(
    calls().filter((c) => / create /.test(c)),
    [],
  );

  assert.match(await run(), /create t_abc123 \(2\)/);
  const created = calls().find((c) => / create /.test(c));
  assert.match(
    created,
    /^kanban --board personal-projects create Swiper 2 memes qui t'attendent dans meme-train /,
  );
  assert.match(created, /--project meme-train/);
  assert.match(created, /--initial-status blocked/);
  assert.equal(seenHeaders["cf-access-client-id"], "id");
  assert.equal(seenHeaders["cf-access-client-secret"], "secret");

  assert.match(await run(), /unchanged t_abc123 \(2\)/);
  assert.equal(calls().filter((c) => / create /.test(c)).length, 1);

  count = 1;
  assert.match(await run(), /edit t_abc123 \(1\)/);
  assert.ok(
    calls().includes(
      "kanban --board personal-projects edit --title Swiper 1 meme qui t'attend dans meme-train t_abc123",
    ),
  );

  count = 0;
  assert.match(await run(), /complete t_abc123/);
  assert.ok(calls().some((c) => c.startsWith("kanban --board personal-projects complete --force")));
  assert.ok(!calls().some((c) => / unblock /.test(c)));
  assert.match(await run(), /nothing to do/);
});

test("a card closed by hand is replaced, not edited", async () => {
  count = 3;
  assert.match(await run(), /create t_abc123 \(3\)/);
  writeFileSync(status, "done");
  count = 4;
  assert.match(await run(), /create t_abc123 \(4\)/);
});
