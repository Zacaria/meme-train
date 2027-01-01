# meme-train

[Français](README.md)

meme-train helps the Comm & X and Hermes agents learn which memes match Zacaria's sense of humor for his LinkedIn posts.

## How it works

1. Comm & X reads Zacaria's likes and bookmarks on 9GAG and updates a shared humor and memes skill on Bagaj (`https://bagaj.io/mcp`).
2. Each day, Comm & X sends a batch of 10 memes to meme-train.
3. Zacaria swipes through the memes, rating each one and optionally leaving a comment.
4. Comm & X reads the ratings and comments to improve the Bagaj skill.

[Original request](https://github.com/Zacaria/agents-agora/issues/8)

## Live app

Cloudflare Access restricts https://meme-train.havesomecode.io to `z@havesomecode.io`. The interface is in French.

- **Swiper** shows unrated memes, oldest first. Swipe left (←) if the meme doesn't work, right (→) if it works or up and right (↗) if it works and you'd post it. For ↗, tap a channel to deselect it. LinkedIn and X start out selected. You can add a preset comment, a free-form comment or both.
- In **Swiper**, press ← for **Ça ne marche pas**, → for **Ça marche**, or ↑ for **Ça marche, je le posterais**. The shortcuts are inactive while you type or have a panel open.
- **À poster (n)** lists ↗ memes that still have at least one channel left. Filter by channel or use **Retirer** to remove a meme from a single channel.
- In **Swiper** and **À poster**, use **Refaire la visu** to request changes to an image. The new version goes into the swipe queue. The original ↗ meme stays in **À poster**.
- **⚙ Réglages** lets you edit preset comments and add, rename or remove channels.
- **Nouveau batch** lets you request a batch, optionally specify a theme and track requests.
- **Posts (n)** shows the copywriter's posts and their images (see [Posts and visuals](#posts-and-visuals)). Use the havesome-feedback button at the bottom of the page to report a bug or request a feature.

The app runs on a Cloudflare Worker (`src/`). It uses the `meme-train` D1 database (`migrations/`) and the `meme-train` R2 bucket for meme images and post visuals (`visuals/<id>.png`).

The page's content security policy allows only two third-party origins. The feedback widget script and form come from `https://havesome-feedback.havesomecode.io` (the `meme-train` project in its `projects` table). The form uses Turnstile from `https://challenges.cloudflare.com`. The page scripts get a fresh nonce on every response.

## API for Comm & X

The base URL is `https://meme-train.havesomecode.io/api`. Include the dedicated Cloudflare Access service token on every request. Without it, Access returns 403. Keep the secret out of this repository.

```
CF-Access-Client-Id: <client id>
CF-Access-Client-Secret: <client secret>
```

### `POST /api/batches` — submit the day's batch

```json
{
  "date": "2026-12-20",
  "items": [
    {
      "image_url": "https://i.imgflip.com/xxxx.jpg",
      "title": "Quand la prod tombe un vendredi",
      "caption": "Template Drake, angle dev lead",
      "lang": "fr"
    }
  ]
}
```

- `date` is required in `YYYY-MM-DD` format. Without `request_id`, the date is the `batch_id` and only one daily batch is allowed per date. With `request_id` (the string ID of a pending request), any number of batches can share a date.
- `items` holds 1 to 10 memes. Each needs an HTTPS `image_url`. The `title`, `caption` and `lang` fields are optional. Set `lang` (`fr` or `en`) to the language of the text in the image. For memegen.link the URL already contains the text. For other sources, omitting the language makes the image unusable on any channel.
- The Worker downloads each image (type `image/*`, up to 10 MB) and copies it into R2 before responding.
- `201` returns `{ "batch_id", "date", "request_id": null, "items": [{ "id", "position", "title", "caption", "image_url" }] }`. A requested batch includes its `request_id`.
- `400` means an invalid body, `404` an unknown request, `409` a duplicate daily batch or an already fulfilled request, and `422` an inaccessible image or a file that isn't an image.

### `GET /api/feedback?since=<ISO 8601>` — read ratings

The optional `since` parameter is exclusive. Results are sorted by `judged_at`. To keep polling, pass the last `judged_at` you received.

```json
{
  "feedback": [
    {
      "item_id": "22b456b4-…",
      "date": "2026-12-20",
      "batch_id": "2026-12-20",
      "position": 0,
      "title": "Quand la prod tombe un vendredi",
      "caption": "Template Drake, angle dev lead",
      "image_url": "https://i.imgflip.com/xxxx.jpg",
      "verdict": "funny_postable",
      "tags": ["Trop 9GAG pour LinkedIn"],
      "comment": "texte libre, ou vide",
      "channels": ["linkedin", "x"],
      "judged_at": "2026-12-20T08:12:45.120Z"
    }
  ]
}
```

- `channels` lists all target channel IDs for a ↗ meme in settings order, including channels already used. Other verdicts return `[]`. Changing the channels updates `judged_at`, so the meme comes up again on the next poll.
- `verdict` is `nope` (←), `funny` (→) or `funny_postable` (↗, it works and Zacaria would post it). The names are historical. A meme qualifies as `funny` if the idea comes across and the image catches the eye, even if it isn't funny (decision 16).
- `tags` lists the preset comments selected. The free-form text goes in `comment`. Rating a meme again gives it a new `judged_at`.

### `GET /api/to-post[?channel=<id>]` — list memes ready to post

Returns memes currently rated `funny_postable` with at least one unused channel, ordered from oldest to newest rating. Use `?channel=x` to keep only memes still available on that channel. An unknown or removed channel returns `400`.

```json
{
  "items": [
    {
      "item_id": "22b456b4-…",
      "date": "2026-12-20",
      "batch_id": "2026-12-20",
      "title": "Quand la prod tombe un vendredi",
      "caption": "Template Drake, angle dev lead",
      "tags": ["Déjà vu"],
      "comment": "texte libre, ou vide",
      "channels": ["linkedin", "x"],
      "judged_at": "2026-12-20T08:12:45.120Z",
      "lang": "fr",
      "images": { "linkedin": "https://meme-train.havesomecode.io/api/img/22b456b4-…", "x": null },
      "image_url": "https://meme-train.havesomecode.io/api/img/22b456b4-…",
      "source_url": "https://i.imgflip.com/xxxx.jpg"
    }
  ]
}
```

- `redo` is the theme of a pending request to revise this meme, or `null`. The meme stays on the list.
- `channels` always includes every remaining channel, even with a `?channel=` filter. Channel IDs are slugs, initially `linkedin` and `x`.
- `lang` is the original image's language (`fr`, `en` or `null` if unknown). For each remaining channel, `images` gives the image in that channel's language. A `null` entry means you must upload that version before sending the text (see the `image` route below).
- `image_url` serves the R2 copy of the original image using the same service token. The original `source_url` may disappear if Imgflip removes the image.

### Buffer drafts by channel

Each meme and channel pair has its own draft, so the text can vary by channel. Comm & X supplies the text. Hermes creates the draft in Buffer without scheduling or publishing it.

- `POST /api/to-post/<item_id>/image` accepts `{ "channel": "x", "image_url": "https://…", "lang"?: "en" }`. Supply the image in the channel's language (decision 18, French on LinkedIn and English elsewhere). A `200` response contains `{ "item_id", "channel", "lang", "image_url" }`. Sending the image again replaces it even after the draft reaches Buffer, where the existing draft keeps its own image. A wrong or unknown language returns `422`. Text in a memegen.link URL takes precedence over `lang`. An invalid body or unknown channel returns `400`. For a known channel, a meme without a ↗ rating or without that target channel returns `404`.
- `POST /api/to-post/<item_id>/draft` accepts `{ "channel": "linkedin", "text": "texte du post" }`. A `200` response contains `{ "item_id", "channel", "state": "pending_buffer", "draft_at" }`. The text is stored verbatim. Resubmitting it in `pending_buffer` replaces it. Invalid JSON, an empty channel or text that's blank after trimming returns `400`. A meme without a ↗ rating or without that target channel returns `404`. A draft already `in_buffer` returns `409`. A missing image in the channel's language returns `422`. Upload it first via the `image` route.
- `GET /api/to-post/drafts[?state=pending_buffer|in_buffer]` returns all drafts for currently ↗ memes by default, sorted by `draft_at` then `item_id`. A `200` response contains `{ "drafts": [{ "item_id", "channel", "state", "text", "draft_at", "date", "batch_id", "title", "caption", "image_url", "source_url" }] }`. The `image_url` points to the R2 copy in the channel's language and `source_url` to its original location. Both are `null` if there's no such image. An invalid `state` returns `400`.
- `POST /api/to-post/<item_id>/in-buffer` accepts `{ "channel": "linkedin" }`. Once Hermes has created the Buffer draft, this moves the draft from `pending_buffer` to `in_buffer`. The idempotent `200` response contains `{ "item_id", "channel", "state": "in_buffer" }`. Invalid JSON or a missing, blank or non-string channel returns `400`. A meme without a ↗ rating or a missing draft for that channel (including an unknown channel) returns `404`.

### `GET /api/pending` — count memes waiting for Zacaria

The `200` response, `{ "count": <n>, "oldest_date": "YYYY-MM-DD" | null }`, counts unrated memes with no revision request and gives the oldest batch date (`null` when `count` is 0). The [Kanban card](#kanban-card) script `scripts/pending_card.py` reads it every 15 minutes.

### `POST /api/to-post/<item_id>/used` — mark a meme as used

Call this when a draft for a channel includes the meme. Send `{ "channel": "x" }` to remove it from that channel's list while leaving it available on the others. Omitting the body or channel, or passing a null channel, marks all its channels as used. The idempotent `200` response contains `{ "item_id", "channel": "x" | null, "used": true }`. A meme without a ↗ rating or without that target channel returns `404`. A non-null `channel` of any type other than a string returns `400`. Rating the meme ↗ again doesn't restore used channels. Zacaria can set the same flag manually for each channel in **À poster**.

### `DELETE /api/batches/<batch_id>` — remove a batch

Deletes the batch, its R2 images and its ratings. The request status stays the same. A `200` response contains `{ "deleted": "<batch_id>", "items": <n> }`. A missing batch returns `404`. For a daily batch, `batch_id` is the date.

### Batch requests

- `POST /api/batch-requests` accepts `{ "theme": "angle facultatif" }`. The optional string is trimmed and limited to 500 characters. A `201` response contains `{ "request_id", "theme", "status": "pending", "requested_at", "webhook": "sent|failed|off" }`. An invalid theme returns `400`.
- `GET /api/batch-requests?status=pending|fulfilled` lists requests from oldest to newest. Omit the filter to list all requests. An invalid status returns `400`. The response contains `{ "requests": [{ "request_id", "theme", "status", "requested_at", "fulfilled_at", "batch_id", "item_id", "image_url" }] }`. Both `fulfilled_at` and `batch_id` are `null` until delivery. For regular batches, `item_id` and `image_url` are `null`.
- A revision request points to the original meme via `item_id` and its R2 copy via `image_url`. Comm & X sends **one** image via `POST /api/batches` with the `request_id`. The new version enters the swipe queue. This request neither requeues nor rates the original.
- `POST /me/items/<item_id>/redo` accepts `{ "instruction": "ce qu'il faut changer" }` (1 to 2,000 characters after collapsing whitespace). A `201` response matches a batch request with an `item_id`. An invalid instruction returns `400`, an unknown meme `404` and an existing pending request `409`.
- Send the `request_id` with the batch to mark the request as fulfilled.

### Webhook

Set both `BATCH_REQUEST_WEBHOOK_URL` and `BATCH_REQUEST_WEBHOOK_SECRET` with `wrangler secret put`. Keep the values out of the repository. The webhook is off unless both are set.

For each saved request, the Worker sends a JSON POST with the exact body `{"request_id":"…","theme":"…","requested_at":"…"}`. Two headers carry the same signature. Comm & X reads `X-Hub-Signature-256: sha256=<HMAC-SHA256 hex minuscule>` (lowercase hexadecimal). The Worker keeps `X-Meme-Train-Signature` for other consumers. Comm & X checks the HMAC over the raw request bytes using the shared secret and compares the signatures in constant time.

The timeout is five seconds. A delivery failure doesn't block the request. D1 stores the outcome (`sent`, `failed` or `off`). Only revision requests add `item_id` and `image_url` after `requested_at` in the body.

### Channels in the UI (behind Access)

D1 stores channels in `channels`, initially `linkedin` and `x`. Read them with `GET /me/settings` (`channels: [{ id, name }]`). To update settings, send `{ quick_comments?, channels? }` to `PUT /me/settings`. Supply `channels` as the entire ordered list of 1 to 8 channels, with names up to 30 characters long. A known `id` renames a channel. A name without an `id` creates a channel using the slug of that name. Omitting a channel from the list removes it and its flags.

For a ↗ rating, `POST /me/judgments` accepts `channels` as a list of IDs and defaults to all channels. Use `PUT /me/judgments/<item_id>/channels` to change a ↗ meme's target channels. Keep at least one.

### Example

```sh
curl -H "CF-Access-Client-Id: $ID" -H "CF-Access-Client-Secret: $SECRET" \
  "https://meme-train.havesomecode.io/api/feedback?since=2026-12-19T00:00:00Z"
```

## Posts and visuals

The copywriter submits a post. meme-train renders one or two “Blueprint Sombre” visuals as PNGs. Zacaria picks a version, requests another if needed and approves the post. Approved posts follow the same path as memes. Hermes creates a Buffer draft with the text and PNG, without scheduling or publishing it. If a draft with the same text already exists, Hermes reuses it and replaces the old image.

### Templates

Choose one of the four templates in `src/visuals.js`.

- `flow` for a process or architecture diagram with 2 to 5 steps.
- `before_after` for a numerical comparison. The difference is calculated when the units match.
- `compare` for two columns marked ✗ and ✓.
- `meme` for two panels (no/yes) or an R2 meme supplied via `image_item_id`. An existing meme keeps its original size and has no frame unless `title`, `top` or `bottom` adds text.

The channel sets the default aspect ratio. X uses `16:9` (1200×675) and LinkedIn uses `4:5` (1080×1350). The design uses a slate background, a technical grid, white text, monospace badges, cyan, emerald and indigo accents, and the signature `havesomecode.io` · `@ChtatarZacaria`.

Inside the Worker, resvg (WebAssembly) converts SVG to PNG using only the bundled Inter and JetBrains Mono fonts (OFL, subsets in `src/fonts/`, rebuilt by `scripts/build_fonts.py`). The same content produces identical bytes. Characters missing from these fonts, such as emoji, are stripped from the visual.

### Choosing a visual

Before a post from Notion is sent, an agent (`scripts/route_drafts.py`, prompt in `scripts/choose-visual.prompt.md`) reads the text, all ratings and comments, past visual instructions and the ↗ memes still available for the channel. It picks a meme or one of the four templates and explains the choice in one sentence below the visual.

An existing meme is used as is, without an added frame or caption. It leaves that channel's **À poster** list when the post reaches Buffer. Rule 17 excludes political memes even if they were approved.

If the agent fails or an API submission omits `visuals`, meme-train uses keywords and simple patterns. A sequence like `A → B → C` or architecture terms suggest `flow`. A pair of numbers such as “from 45 min to 4 min” or `10 → 2` suggests `before_after`. “A vs B” or ❌ / ✅ lists suggest `compare`. Otherwise it uses `meme`. A second template is offered only if it also scores points.

### Posts API

Use the same service token as for the rest of `/api`.

#### `POST /api/posts`

Send `{ "text", "channel", "title"?, "source_id"?, "visuals"? }`. The copywriter can supply content for one or two entries in `visuals`, for example `[{ "template": "flow", "ratio"?: "16:9", "data": { "title", "steps": ["…", { "label", "detail" }] } }]`.

The shape of `data` depends on the template.

- `before_after` takes `{ title, metric?, before: { value, label? }, after: { value, label? }, delta? }`.
- `compare` takes `{ title, left: { name, points[] }, right: { name, points[] } }`.
- `meme` takes `{ top, bottom, title?, image_item_id? }`. Both `top` and `bottom` are optional with `image_item_id`, which must identify a PNG or JPEG meme in R2.

Each visual accepts a `reason` of up to 200 characters, which sets `origin: "agent"`. If you omit `visuals`, meme-train extracts the content from the text. Alternatively, supply `image_url` (HTTPS, PNG/JPEG/GIF/WebP) to use the image unchanged as the sole visual. You cannot send it together with `visuals`.

A `201` response returns the post described below. Reusing a `source_id` returns `200` with the existing post unchanged. These conditions cause a `400` response.

- The text is empty or exceeds 5,000 characters.
- The channel is unknown or `data` doesn't fit the template.
- The text in a LinkedIn visual is in English.
- A reused meme lacks an image in the visual's language. LinkedIn requires French. X uses the language detected in the visual's text, falling back to the original image's language if detection is inconclusive.

#### Reading and updating posts

- `GET /api/posts[?state=draft|pending_buffer|in_buffer]` returns `{ "posts": [{ "id", "source_id", "title", "text", "channel", "state", "visual_id", "visual_lang", "image_url", "visuals": [{ "id", "version", "template", "ratio", "data", "instruction", "origin", "reason", "image_url" }], "requests": […], "created_at", "updated_at", "validated_at" }] }`, newest first. Hermes Comm uses `visual_lang` to adapt the copy for X to the selected visual's language (`fr`, `en` or `null` if unknown or absent). For a reused meme, the original image's language is the fallback. The `image_url` points to the selected version (`/api/visuals/<id>.png`) or is `null` for a post without a visual. Hermes reads `?state=pending_buffer` to create Buffer drafts.
- `PUT /api/posts/<id>` accepts `{ "text" }` to edit a post before it reaches Buffer. Changing an approved post's text sends it back to `draft` for approval. Identical text has no effect. A post already in Buffer returns `409`.
- `POST /api/posts/<id>/visuals` creates and selects a new version. Send `{ "template", "data", "reason"?, "ratio"? }` to render the supplied content or `{ "template", "ratio", "instruction"? }` to do the same as **Demander une nouvelle visu**. A post that is no longer a draft returns `409`.
- `PUT /api/posts/<id>/visual` accepts `{ "visual_id" }` to select a version. Choose `null` for a post without a visual. A post that is no longer a draft returns `409`.
- `POST /api/posts/<id>/validate` accepts `{ "validated": true | false }`. Call this only in response to Zacaria clicking the button. A post already in Buffer returns `409`. Approval also fails with this status if the selected LinkedIn visual is in English or a reused meme no longer has an image in the required language.
- `POST /api/posts/<id>/in-buffer` records that the Buffer draft has been created. The `pending_buffer` → `in_buffer` transition is idempotent. An unapproved post returns `409`.

#### Visual requests and images

- `GET /api/visual-requests[?status=pending|done]` lists Zacaria's free-form instructions for an agent, including the post text and the starting version (`base: { visual_id, template, data, image_url }`).
- `POST /api/visual-requests/<id>/visual` accepts `{ "data", "template"?, "ratio"?, "reason"? }`. Defaults come from the request. This adds an `origin: "agent"` version, selects it if the post is still a draft and closes the request. An already processed request returns `409`.
- `GET /api/visuals/<id>.png` serves generated visuals as PNGs. Unmodified memes keep their format (PNG or JPEG), and external images can also be GIF or WebP. Check the `content-type` header.

### Posts UI (behind Access)

The **Posts** tab shows the text, the selected visual, an image download and thumbnails of the versions. While the post is a draft, tap a thumbnail to switch versions or **Valider · brouillon Buffer** to approve it. Use **Annuler la validation** to undo approval before Hermes creates the Buffer draft.

Choose **Demander une nouvelle visu** to pick a template and aspect ratio and optionally enter a one-line instruction. A new version renders immediately. “titre : …” updates the title right away. Other instructions go to `GET /api/visual-requests`. The agent's revision appears in the history later.

The UI uses `GET /me/posts`, `POST /me/posts/<id>/visuals` with `{ template, ratio, instruction? }`, `PUT /me/posts/<id>/visual` with `{ visual_id }`, `POST /me/posts/<id>/validate` with `{ validated }` and `GET /visuals/<id>.png`.

Run `node scripts/render-samples.mjs <dossier>` to render all four templates in both aspect ratios from sample posts.

| Flow / architecture                          | Before and after in numbers                             |
| -------------------------------------------- | ------------------------------------------------------- |
| ![Flow](docs/visuals/flow-16x9.png)          | ![Before and after](docs/visuals/before_after-16x9.png) |
| **Two-column comparison**                    | **Meme**                                                |
| ![Comparison](docs/visuals/compare-16x9.png) | ![Meme](docs/visuals/meme-16x9.png)                     |

See the [4:5 comparison for LinkedIn](docs/visuals/compare-4x5.png).

## Kanban card

On the Hermes VM, `scripts/pending_card.py` runs every 15 minutes without an LLM (`meme-train-pending.timer`, units in `scripts/systemd/`). It calls `GET /api/pending` with the service token from `~/.config/meme-train/comm-x-service-token.env` and maintains a single blocked card on the `personal-projects` board for the `meme-train` project. The card appears in **À toi** in Pilotage.

- When `count > 0` and no card is open, it creates “Swiper les N memes qui t'attendent dans meme-train”.
- When the count changes, it updates the title.
- When `count = 0`, it completes the card with `complete --force`. It never calls `unblock`.

The open card ID lives in `~/.local/state/meme-train/pending-card.json`. Run `python3 scripts/pending_card.py --dry-run` to see the proposed action without writing anything.

## Comm & X copy and posts → Notion → Buffer

As described in decision 14, the Hermes cron job `meme-train : textes Comm & X → Notion → brouillon Buffer` runs `python3 -I scripts/route_drafts.py prepare` every 15 minutes under the `default` profile. The agent wakes only when the list changes.

### Importing drafts from Notion

The monitor first syncs **Editorial ideas** pages in Draft that have changed since its first run. For each page it takes the last **Brouillon LinkedIn** section and the last **Brouillon X** section, so one page can yield two posts. It skips text already in Buffer according to the Pilotage snapshot, including drafts, scheduled posts and published posts.

The imported text becomes a post awaiting approval in meme-train. To choose a visual, the agent runs `claude -p` without tools (override the binary with `MEME_TRAIN_CLAUDE`). It falls back to keywords after three minutes. Run `python3 -I scripts/route_drafts.py choose-visual <post_id>` to repeat the selection for a draft. Later Notion edits don't resync a post that has already been sent.

Configure the snapshot with `MEME_TRAIN_SNAPSHOT` and the Notion API with `MEME_TRAIN_NOTION_API`. The `NOTION_API_KEY` environment variable takes precedence over the key in `~/.hermes/.env`.

### Preparing Buffer drafts

The monitor then emits one JSON line per meme or approved post waiting for a Buffer draft. It emits nothing while Buffer refuses requests (see `retry_at` in the Pilotage snapshot). The `asked_on` field changes the list once a day so a failed draft is requested again the next day. The monitor creates and rereads a Notion page if needed and downloads the image to `~/.local/state/meme-train/img/`.

The agent reuses a Buffer draft on the same channel with exactly the same text, regardless of its tag, and attaches the PNG. Otherwise it creates a draft. Only memes get the `meme-train` tag.

Each line includes `kind` and a `done` command. The command invokes the routing script with the subcommand `done <item_id> <channel> <buffer_post_id>` for a meme or `done-post <post_id> <buffer_post_id>` for a post. An optional `note` indicates a post without a visual or an existing Buffer draft based on an earlier version. In the latter case, the corrected post is sent again and the old draft is flagged for deletion.

### Project priorities

Notion sync and pending items follow the Hermes Comm project order in `project-priorities.json` under `HERMES_COMM_DATA_DIR`. The default directory is `~/.hermes/plugin-data/hermes-comm`, with `HERMES_HOME` overriding `~/.hermes`.

The project comes from the `Project` select field or, failing that, the `Idea` title. If `/usr/bin/python3` has PyYAML, the monitor also recognizes project names and aliases from `hermes-comm.yaml`. Otherwise it recognizes only names in the priorities file. It rereads older pending Notion sources without a project as needed, leaving Notion unchanged.

Items without a known project keep their relative order after known projects. Memes have no project and stay in this group. If the priorities file is missing, unreadable or invalid, the monitor preserves the original order and makes no extra Notion reads. Previously recorded dates stay the same. Run `node --test test/priority-prepare.test.mjs` to test locally without external services.

### Approval and scheduling

This job never schedules posts. Zacaria approves them in Pilotage under **À valider**. The usual J-7 job then schedules them. The script leaves `~/.hermes/cron/buffer_notes_state.json` untouched. See `scripts/cron/route-drafts.prompt.md` for the job prompt. Run `python3 -I scripts/route_drafts.py demo` for the self-test.

### Free-form instructions for the agent

A second cron job uses `python3 -I scripts/route_drafts.py visual-requests` as a silent monitor. Each line describes the instruction and the template schema. The agent prepares a JSON file containing `{data, template?, ratio?}` and runs the `answer` command, which invokes the routing script (`answer-visual <request_id> <fichier.json>`). The Worker renders the PNG. See `scripts/cron/visual-requests.prompt.md` for the prompt.

## Development

Run the commands from the repository root. The examples retain the original French comments. The last two commands deploy to Cloudflare and are optional for local development.

```sh
npm install
npm test        # wrangler dev local + parcours complets (lot → file → swipe → feedback → à poster → canaux → suppression, posts → visuels → validation), gabarits et PNG, logique de la carte Kanban
npm run dev     # UI locale sur http://localhost:8787 (contrôle Access sauté sur localhost seulement)
npm run deploy  # migrations D1 distantes puis wrangler deploy (jeton Cloudflare requis)
npm run deploy:preview  # idem vers https://meme-train-preview.havesomecode.io (même accès, base et images séparées, sans webhook)
```

The tests run local Wrangler workflows for batches, swipes, feedback, channel selection, deletion, posts, visuals and approval. They also cover templates, PNGs and Kanban card logic. The development UI runs at http://localhost:8787. Only localhost skips Access checks.

Deployment runs remote D1 migrations and then deploys the Worker. It requires a Cloudflare token. The preview deployment uses the same access controls at https://meme-train-preview.havesomecode.io with separate data and images and no webhook.

The Worker verifies the Access JWT itself (`Cf-Access-Jwt-Assertion`, UI and API audiences in `wrangler.toml`). The `workers.dev` endpoint is disabled.

## Releases

See [`CONTRIBUTING.md`](CONTRIBUTING.md#releases) for the release process and [`CHANGELOG.md`](CHANGELOG.md) for published versions.

## Contributors

[![Contributors](https://contrib.rocks/image?repo=Zacaria/meme-train)](https://github.com/Zacaria/meme-train/graphs/contributors)

## Decisions

See the [decision log in French](README.md#decisions).
