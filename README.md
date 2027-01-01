# meme-train

[English](README.en.md)

Boucle d'entraînement pour que les agents (Comm & X, Hermes) apprennent à produire des memes alignés sur l'humour réel de Zacaria, pour sa communication LinkedIn.

## La boucle

1. Comm & X lit les likes et bookmarks 9GAG de Zacaria et tient à jour un skill « humour / memes » partagé sur Bagaj (`https://bagaj.io/mcp`).
2. Chaque jour, Comm & X pousse un batch de 10 memes dans meme-train.
3. Zacaria les swipe (ça marche / ça ne marche pas) dans une UI façon Tinder, avec un commentaire optionnel.
4. Comm & X relit les jugements et commentaires pour améliorer le skill Bagaj.

Source de la demande : https://github.com/Zacaria/agents-agora/issues/8

## En ligne

- UI : https://meme-train.havesomecode.io (Cloudflare Access, `z@havesomecode.io` seulement). Les memes non swipés s'empilent, du plus ancien au plus récent. ← ça ne marche pas, → ça marche, coin ↗ ça marche + je le posterais, puis des pastilles de canaux (LinkedIn, X, cochées par défaut) pour en décocher d'un toucher ; l'onglet « À poster (n) » liste les memes ↗ pas encore utilisés, avec leurs canaux restants, un filtre par canal et un bouton Retirer par canal ; les canaux se modifient dans ⚙ Réglages (ajouter, renommer, retirer) ; commentaires types (⚙ pour les modifier) et texte libre optionnels. « Nouveau batch » permet de demander un lot avec un thème facultatif et de suivre les demandes. L'onglet « Posts (n) » montre les posts du copywriter avec leur visuel (voir « Posts et visuels ») ; le bouton de retour du widget havesome-feedback, en bas de page, sert à signaler un bug ou demander une amélioration.
- Dans « Swiper », les flèches ←, → et ↑ correspondent à « Ça ne marche pas », « Ça marche » et « Ça marche, je le posterais ». Les raccourcis restent inactifs pendant la saisie et quand un panneau est ouvert.
- Dans « Swiper » et « À poster », « Refaire la visu » transmet une consigne pour une nouvelle version ; elle reviendra à swiper. Le meme ↗ reste dans « À poster ».
- Code : un Worker (`src/`), D1 `meme-train` (`migrations/`), R2 `meme-train` pour les images et les visuels (`visuals/<id>.png`).
- Page : CSP stricte, seules origines tierces `https://havesome-feedback.havesomecode.io` (script et formulaire du widget, projet `meme-train` dans sa table `projects`) et `https://challenges.cloudflare.com` (Turnstile du formulaire). Les scripts de la page portent un nonce tiré à chaque réponse.

## API pour Comm & X

Base : `https://meme-train.havesomecode.io/api`. Chaque appel porte le jeton de service Cloudflare Access dédié ; sans lui, Access répond 403. Le secret n'est jamais dans ce repo.

```
CF-Access-Client-Id: <client id>
CF-Access-Client-Secret: <client secret>
```

### `POST /api/batches` — pousser le lot du jour

```json
{
  "date": "2026-12-20",
  "items": [
    { "image_url": "https://i.imgflip.com/xxxx.jpg", "title": "Quand la prod tombe un vendredi", "caption": "Template Drake, angle dev lead", "lang": "fr" }
  ]
}
```

- `date` : `YYYY-MM-DD`, obligatoire. Sans `request_id`, le lot quotidien a pour `batch_id` sa date et il est unique par date. Avec `request_id` (chaîne identifiant une demande en attente), plusieurs lots peuvent partager la même date, sans limite.
- `items` : 1 à 10 memes ; `image_url` en https, `title`, `caption` et `lang` facultatifs. `lang` (`fr` ou `en`) est la langue des mots de l'image : inutile pour memegen.link, dont l'URL contient le texte ; nécessaire pour les autres sources, sinon l'image ne peut servir sur aucun canal.
- Le Worker télécharge chaque image (type `image/*`, 10 Mo au plus) et la copie dans R2 avant de répondre.
- `201` : `{ "batch_id", "date", "request_id": null, "items": [{ "id", "position", "title", "caption", "image_url" }] }` (`request_id` est renseigné pour un lot demandé).
- `400` corps invalide, `404` demande inconnue, `409` lot quotidien déjà présent ou demande déjà livrée, `422` image inaccessible ou pas une image.

### `GET /api/feedback?since=<ISO 8601>` — relire les jugements

`since` facultatif (exclu) ; trié par `judged_at`. Pour relire en continu, repasser le dernier `judged_at` reçu.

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

- `channels` : pour un meme ↗, les canaux visés (ids, ordre des réglages), y compris ceux déjà utilisés ; `[]` pour les autres verdicts. Changer les canaux d'un meme remet son `judged_at` à jour, il remonte donc dans la relecture.
- `verdict` : `nope` (←), `funny` (→), `funny_postable` (↗, ça marche et il le posterait). Les valeurs gardent leur nom historique : `funny` veut dire « ça marche » (l'idée passe, l'image accroche), drôle ou non (décision 16).
- `tags` : commentaires types cliqués ; `comment` : texte libre. Un meme rejugé remonte avec son nouveau `judged_at`.

### `GET /api/to-post[?channel=<id>]` — les memes à poster

Memes dont le verdict actuel est `funny_postable` et qui ont encore au moins un canal non utilisé, du plus ancien au plus récent jugement. `?channel=x` ne garde que ceux encore à poster sur ce canal (`400` si le canal n'existe pas ou plus).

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

- `redo` : thème de la demande de nouvelle version en attente pour ce meme, ou `null` ; le meme reste dans cette liste.
- `channels` : les canaux sur lesquels il reste à poster ce meme (filtre `?channel=` ou non : toujours la liste complète des canaux restants). Les ids sont les slugs des canaux, `linkedin` et `x` au départ.
- `lang` : langue de l'image d'origine (`fr`, `en` ou `null` si inconnue). `images` : l'image à utiliser sur chaque canal restant, dans la langue du canal ; `null` = version à envoyer avant le texte (route `image` ci-dessous).
- `image_url` sert la copie R2 de l'image d'origine (avec le même jeton de service) ; `source_url` est l'URL d'origine, qu'Imgflip peut supprimer.

### Brouillons Buffer par canal

Les brouillons sont propres à chaque paire (meme, canal), avec un texte distinct possible par canal. Comm & X dépose le texte ; Hermes crée le brouillon dans Buffer, sans jamais le programmer ni le publier.

- `POST /api/to-post/<item_id>/image` : corps JSON `{ "channel": "x", "image_url": "https://…", "lang"?: "en" }`, la version de l'image dans la langue du canal (décision 18 : français sur LinkedIn, anglais ailleurs). `200` : `{ "item_id", "channel", "lang", "image_url" }` ; un nouvel envoi la remplace, même après l'entrée dans Buffer (le brouillon Buffer, lui, garde son image). `422` si l'image est dans une autre langue ou de langue inconnue ; le texte lu dans une URL memegen.link l'emporte sur `lang`. `400` corps invalide, `404` si le meme n'est pas ↗ ou ne vise pas ce canal.
- `POST /api/to-post/<item_id>/draft` : corps JSON `{ "channel": "linkedin", "text": "texte du post" }`. `200` : `{ "item_id", "channel", "state": "pending_buffer", "draft_at" }`. Le texte est conservé tel quel ; un nouvel envoi en `pending_buffer` le remplace. `400` pour un JSON invalide, un canal vide ou un texte vide après retrait des espaces ; `404` si le meme n'est pas ↗ ou ne vise pas ce canal ; `409` si le brouillon est déjà `in_buffer` ; `422` si le meme n'a pas d'image dans la langue du canal (l'envoyer d'abord par la route `image`).
- `GET /api/to-post/drafts[?state=pending_buffer|in_buffer]` : sans filtre, tous les brouillons des memes actuellement ↗, triés par `draft_at` puis `item_id`. `200` : `{ "drafts": [{ "item_id", "channel", "state", "text", "draft_at", "date", "batch_id", "title", "caption", "image_url", "source_url" }] }`. `image_url` est la copie R2 de l'image dans la langue du canal et `source_url` son URL d'origine, `null` tous les deux s'il n'y en a pas. `400` si `state` est invalide.
- `POST /api/to-post/<item_id>/in-buffer` : corps JSON `{ "channel": "linkedin" }`. Après création du brouillon Buffer par Hermes, passe de `pending_buffer` à `in_buffer`. `200` : `{ "item_id", "channel", "state": "in_buffer" }` (idempotent) ; `400` si le corps ou le canal est invalide ; `404` si le meme n'est pas ↗ ou si ce canal n'a pas de brouillon.

### `GET /api/pending` — combien de memes attendent Zacaria

`200` : `{ "count": <n>, "oldest_date": "YYYY-MM-DD" | null }` : memes pas encore swipés et sans demande de nouvelle version, date du lot le plus ancien (`null` si `count` vaut 0). Lu toutes les 15 min par `scripts/pending_card.py` (voir « Carte Kanban »).

### `POST /api/to-post/<item_id>/used` — marquer un meme utilisé

À appeler quand le meme est dans un brouillon de post pour un canal : corps `{ "channel": "x" }`. Le meme sort de la liste de ce canal et reste à poster sur les autres. Sans corps, tous les canaux du meme sont marqués. `200` : `{ "item_id", "channel": "x" | null, "used": true }` (idempotent) ; `404` si ce meme n'est pas ↗ ou ne vise pas ce canal ; `400` si `channel` n'est pas une chaîne. Rejuger le meme en ↗ ne remet pas un canal utilisé dans la liste. Zacaria peut aussi le retirer à la main dans l'onglet « À poster » de l'UI (même marque, par canal).

### `DELETE /api/batches/<batch_id>` — retirer un lot

Supprime le lot, ses images R2 et ses jugements, sans modifier l'état de sa demande. `200` : `{ "deleted": "<batch_id>", "items": <n> }` ; `404` si aucun lot. Pour un lot quotidien, `batch_id` est la date.

### Demandes de lots

- `POST /api/batch-requests` : `{ "theme": "angle facultatif" }` (chaîne facultative, espaces retirés, 500 caractères au plus). `201` : `{ "request_id", "theme", "status": "pending", "requested_at", "webhook": "sent|failed|off" }`. Un thème invalide donne `400`.
- `GET /api/batch-requests?status=pending|fulfilled` : filtre facultatif ; sans filtre, toutes les demandes, de la plus ancienne à la plus récente. `400` pour un statut invalide. Réponse : `{ "requests": [{ "request_id", "theme", "status", "requested_at", "fulfilled_at", "batch_id", "item_id", "image_url" }] }`. `fulfilled_at` et `batch_id` valent `null` avant livraison ; `item_id` et `image_url` valent `null` pour un lot normal.
- Une demande de nouvelle version pointe vers le meme d'origine par `item_id` et sa copie R2 par `image_url`. Comm & X répond avec UNE image via `POST /api/batches` et le `request_id`. L'ancien meme ne revient pas dans la file et ne reçoit pas de jugement par cette demande ; la nouvelle version arrive à swiper.
- `POST /me/items/<item_id>/redo` : `{ "instruction": "ce qu'il faut changer" }` (espaces regroupés, 1 à 2000 caractères). `201` : même réponse qu'une demande de lot avec `item_id` ; `400` consigne invalide, `404` meme inconnu, `409` demande déjà en attente.
- Envoyer le `request_id` avec le lot pour marquer la demande livrée.

### Webhook

Renseigner les deux secrets `BATCH_REQUEST_WEBHOOK_URL` et `BATCH_REQUEST_WEBHOOK_SECRET` avec `wrangler secret put` (valeurs jamais dans le repo). Sans les deux, le webhook est désactivé. À chaque demande enregistrée, le Worker envoie un POST JSON avec le corps exact `{"request_id":"…","theme":"…","requested_at":"…"}` et deux en-têtes de même valeur : `X-Hub-Signature-256: sha256=<HMAC-SHA256 hex minuscule>` (celui que lit Comm & X) et `X-Meme-Train-Signature`, identique, gardé pour les autres consommateurs. Délai maximal : 5 s. Un échec ne bloque pas la demande ; son résultat (`sent`, `failed`, `off`) est conservé dans D1. Comm & X vérifie le HMAC sur les octets bruts du corps reçu avec le secret partagé, puis compare les signatures en temps constant.

Pour une demande de nouvelle version seulement, le corps ajoute `item_id` et `image_url` après `requested_at`.

### Canaux (UI, derrière Access)

Les canaux sont une donnée D1 (`channels`), `linkedin` et `x` au départ. `GET /me/settings` les renvoie (`channels: [{ id, name }]`) ; `PUT /me/settings` accepte `{ quick_comments?, channels? }`, `channels` étant la liste complète dans l'ordre voulu (1 à 8, nom de 30 caractères au plus) : un `id` connu renomme le canal, un nom sans `id` en crée un (id = slug du nom), un canal absent de la liste est retiré avec ses marques. `POST /me/judgments` accepte `channels` (ids) pour un ↗, tous les canaux par défaut ; `PUT /me/judgments/<item_id>/channels` change les canaux d'un meme ↗ (au moins un).

### Exemple

```sh
curl -H "CF-Access-Client-Id: $ID" -H "CF-Access-Client-Secret: $SECRET" \
  "https://meme-train.havesomecode.io/api/feedback?since=2026-12-19T00:00:00Z"
```

## Posts et visuels

Le copywriter dépose un post ; meme-train lui propose 1 à 2 visuels « Blueprint Sombre » rendus en PNG ; Zacaria choisit une version, en demande une autre si besoin, puis valide. Un post validé suit le même circuit Buffer que les memes : Hermes crée le brouillon Buffer (texte + PNG), sans programmer ni publier. Un brouillon de ce texte déjà présent est repris, et son ancienne image remplacée.

**Gabarits** (`src/visuals.js`) : `flow` (Flux / Architecture, 2 à 5 étapes), `before_after` (Avant / Après chiffré, écart calculé quand les unités concordent), `compare` (Comparatif 2 colonnes, ✗ / ✓), `meme` (deux panneaux non / oui, ou un meme R2 via `image_item_id` : tel quel, à sa taille d'origine, sans cadre ; encadré seulement si `title`, `top` ou `bottom` ajoute un texte). Ratios `16:9` (1200×675, X) et `4:5` (1080×1350, LinkedIn) ; le canal choisit le ratio par défaut. Charte : fond ardoise et grille technique, texte blanc, badges monospace, accents cyan / émeraude / indigo, signature `havesomecode.io` · `@ChtatarZacaria`. Le SVG est converti en PNG dans le Worker par resvg (WebAssembly) avec les seules polices du repo (Inter, JetBrains Mono, OFL, sous-ensembles dans `src/fonts/`, refaits par `scripts/build_fonts.py`) : même contenu, mêmes octets. Les caractères que ces polices n'ont pas (emoji) sont retirés du visuel.

**Choix du visuel** : avant l'envoi d'un post venu de Notion, un agent (`scripts/route_drafts.py`, prompt `scripts/choose-visual.prompt.md`) lit le texte, tous les jugements avec leurs commentaires, les consignes déjà données sur des visuels et les mèmes ↗ encore libres sur le canal. Il choisit un de ces mèmes ou un des 4 gabarits, avec une raison en une phrase affichée sous le visuel. Un mème repris part tel quel, sans cadre ni légende ajoutée ; il quitte la liste « À poster » de ce canal quand le post entre dans Buffer. La règle 17 s'applique : un mème validé qui parle de politique n'est pas repris.

**Secours** (choix de l'agent) : si l'agent échoue, ou pour un post déposé par l'API sans `visuals`, mots-clés et motifs simples. Une chaîne `A → B → C` ou du vocabulaire d'architecture donne `flow` ; une paire de chiffres (« de 45 min à 4 min », `10 → 2`) donne `before_after` ; « A vs B » ou des listes ❌ / ✅ donnent `compare` ; sinon `meme`. Le second gabarit n'est proposé que s'il marque lui aussi des points.

### API (jeton de service, comme le reste de `/api`)

- `POST /api/posts` : `{ "text", "channel", "title"?, "source_id"?, "visuals"? }`. `visuals` (1 ou 2) laisse le copywriter donner son contenu : `[{ "template": "flow", "ratio"?: "16:9", "data": { "title", "steps": ["…", { "label", "detail" }] } }]` ; formes de `data` : `before_after` `{ title, metric?, before: { value, label? }, after: { value, label? }, delta? }`, `compare` `{ title, left: { name, points[] }, right: { name, points[] } }`, `meme` `{ top, bottom, title?, image_item_id? }` (`top` et `bottom` facultatifs avec `image_item_id`, qui doit être un mème PNG ou JPEG présent dans R2). Chaque visuel accepte `reason` (200 caractères au plus), qui le marque `origin: "agent"`. Sans `visuals`, meme-train extrait le contenu du texte. `201` : le post (ci-dessous). Même `source_id` déjà reçu : `200` avec le post existant, inchangé. `400` si le texte est vide ou dépasse 5 000 caractères, si le canal est inconnu, si `data` ne remplit pas le gabarit, si les textes du visuel LinkedIn sont en anglais ou si le mème repris n'a pas d'image dans la langue du visuel (français sur LinkedIn ; sur X, langue détectée dans ses textes, ou langue de l'image d'origine si indéterminée).
  `image_url` (HTTPS, PNG/JPEG/GIF/WebP) peut remplacer `visuals` : l'image est le seul visuel, sans modification. Les deux champs sont exclusifs.
- `GET /api/posts[?state=draft|pending_buffer|in_buffer]` : `{ "posts": [{ "id", "source_id", "title", "text", "channel", "state", "visual_id", "visual_lang", "image_url", "visuals": [{ "id", "version", "template", "ratio", "data", "instruction", "origin", "reason", "image_url" }], "requests": […], "created_at", "updated_at", "validated_at" }] }`, du plus récent au plus ancien. `visual_lang` est la langue détectée du visuel choisi (`fr`, `en` ou `null` si indéterminée ou sans visuel), sinon celle de l'image d'origine du mème repris. `image_url` est l'image de la version choisie (`/api/visuals/<id>.png`), `null` pour un post sans visuel. Hermes lit `?state=pending_buffer` pour créer les brouillons Buffer.
- `PUT /api/posts/<id>` : `{ "text" }`, corrige le texte d'un post pas encore dans Buffer. Un post validé dont le texte change repasse en `draft` : il faut le valider à nouveau. Texte identique : rien ne change. `409` si le post est dans Buffer.
- `POST /api/posts/<id>/visuals` : nouvelle version, sélectionnée. Avec `{ "template", "data", "reason"?, "ratio"? }`, le contenu fourni est rendu ; avec `{ "template", "ratio", "instruction"? }`, même effet que « Demander une nouvelle visu ». `409` si le post n'est plus en brouillon.
- `PUT /api/posts/<id>/visual` : `{ "visual_id" }`, choisit une version ; `null` pour un post sans visuel. `409` si le post n'est plus en brouillon.
- `POST /api/posts/<id>/validate` : `{ "validated": true | false }`, comme le bouton de l'UI. À n'appeler que pour un clic de Zacaria. `409` si le visuel choisi sur LinkedIn est détecté en anglais ou si le mème repris n'a plus d'image dans la langue requise.
- `POST /api/posts/<id>/in-buffer` : brouillon Buffer créé, `pending_buffer` → `in_buffer` (idempotent). `409` si le post n'est pas validé.
- `GET /api/visual-requests[?status=pending|done]` : les consignes libres de Zacaria pour un agent, avec le texte du post et la version de départ (`base: { visual_id, template, data, image_url }`).
- `POST /api/visual-requests/<id>/visual` : `{ "data", "template"?, "ratio"?, "reason"? }` (par défaut ceux de la demande). Ajoute une version `origin: "agent"`, la sélectionne tant que le post est en brouillon et ferme la demande. `409` si déjà traitée.
- `GET /api/visuals/<id>.png` : l'image d'une version, en PNG ; un mème repris tel quel garde son format (PNG ou JPEG, voir `content-type`).

### UI (derrière Access)

Onglet « Posts » : texte, visuel choisi, image téléchargeable, versions en vignettes (un toucher change la version), « Valider · brouillon Buffer » et « Annuler la validation » tant que Hermes n'a pas créé le brouillon. « Demander une nouvelle visu » : gabarit, ratio, consigne d'une ligne facultative. La nouvelle version est rendue tout de suite ; « titre : … » change le titre sur-le-champ, toute autre consigne part dans `GET /api/visual-requests` et la version revue de l'agent arrive ensuite dans l'historique. Routes : `GET /me/posts`, `POST /me/posts/<id>/visuals` `{ template, ratio, instruction? }`, `PUT /me/posts/<id>/visual` `{ visual_id }`, `POST /me/posts/<id>/validate` `{ validated }`, `GET /visuals/<id>.png`.

`node scripts/render-samples.mjs <dossier>` rend les 4 gabarits dans les 2 ratios à partir de posts d'exemple. Rendus actuels :

| Flux / Architecture | Avant / Après chiffré |
| --- | --- |
| ![Flux](docs/visuals/flow-16x9.png) | ![Avant / Après](docs/visuals/before_after-16x9.png) |
| **Comparatif 2 colonnes** | **Mème** |
| ![Comparatif](docs/visuals/compare-16x9.png) | ![Mème](docs/visuals/meme-16x9.png) |

Format LinkedIn 4:5 : [comparatif](docs/visuals/compare-4x5.png).

## Carte Kanban « memes qui t'attendent »

`scripts/pending_card.py` (sans LLM) tourne sur la VM Hermes toutes les 15 min (`meme-train-pending.timer`, unités dans `scripts/systemd/`). Il lit `GET /api/pending` avec le jeton de service (`~/.config/meme-train/comm-x-service-token.env`) et tient une seule carte bloquée sur le board `personal-projects` (projet `meme-train`), donc dans « À toi » de Pilotage : `count > 0` sans carte ouverte → création « Swiper les N memes qui t'attendent dans meme-train » ; nombre changé → titre mis à jour ; `count = 0` → carte terminée (`complete --force`, jamais `unblock`). L'id de la carte ouverte est dans `~/.local/state/meme-train/pending-card.json`. `python3 scripts/pending_card.py --dry-run` affiche l'action sans rien écrire.

## Textes Comm & X et Posts → Notion → Buffer

Décision 14. Le job cron Hermes `meme-train : textes Comm & X → Notion → brouillon Buffer` (profil `default`, toutes les 15 min) lance le moniteur `python3 -I scripts/route_drafts.py prepare` ; l'agent ne se réveille que si la liste change. Le moniteur synchronise d'abord les pages « Editorial ideas » en Draft modifiées depuis son premier passage : dernière section « Brouillon LinkedIn » ou « Brouillon X » par page, sans reprendre les textes déjà dans Buffer (brouillon, programmé ou publié) selon le snapshot Pilotage. Les textes deviennent des posts à valider dans meme-train, avec le visuel choisi par l'agent : `claude -p` sans aucun outil (binaire modifiable par `MEME_TRAIN_CLAUDE`), 3 minutes au plus, sinon mots-clés. `python3 -I scripts/route_drafts.py choose-visual <post_id>` relance ce choix sur un post en brouillon. Une modification Notion après l'envoi ne resynchronise pas le post. Le snapshot se configure par `MEME_TRAIN_SNAPSHOT`, l'API Notion par `MEME_TRAIN_NOTION_API` ; la clé `NOTION_API_KEY` reste prioritaire sur celle de `~/.hermes/.env`.

Puis le moniteur émet une ligne JSON par meme ou post validé en attente de brouillon Buffer. Tant que Buffer refuse les appels (`retry_at` du snapshot Pilotage), il n'émet rien. `asked_on` change la liste une fois par jour : un brouillon qui a échoué est redemandé le lendemain. Il crée et relit une page Notion si nécessaire et télécharge l'image dans `~/.local/state/meme-train/img/`. L'agent réutilise un brouillon Buffer du même canal au texte exactement identique, quel que soit son tag, et lui attache le PNG ; sinon il crée un brouillon (tag `meme-train` pour les memes seulement). Les lignes portent `kind` et la commande `done` : `done <item_id> <channel> <buffer_post_id>` pour un meme, `done-post <post_id> <buffer_post_id>` pour un post. Une ligne peut porter `note` : post sans visuel, ou brouillon Buffer déjà créé avec une ancienne version. Dans ce second cas, le post corrigé est renvoyé et l'ancien brouillon est signalé pour suppression.

La synchronisation Notion et les éléments en attente suivent les priorités de projets de Hermes Comm : `project-priorities.json` dans `HERMES_COMM_DATA_DIR`, ou `~/.hermes/plugin-data/hermes-comm` par défaut (`HERMES_HOME` remplace `~/.hermes`). Le projet vient du select `Project`, sinon du titre `Idea`, avec les noms et alias de `hermes-comm.yaml` si PyYAML est disponible dans `/usr/bin/python3` ; sinon seuls les noms prioritaires sont reconnus. Les anciennes sources Notion en attente sans projet sont relues au besoin, sans modifier Notion. Les autres restent dans leur ordre d'origine après les projets connus. Les memes n'exposent pas de projet et restent dans le groupe sans projet. Fichier de priorités absent, illisible ou invalide : ordre d'origine, sans lecture Notion supplémentaire. Les dates déjà enregistrées ne changent pas. Test local sans services : `node --test test/priority-prepare.test.mjs`.

Rien n'est programmé ici : Zacaria valide dans Pilotage (« À valider »), puis le job J-7 habituel programme. Le script ne touche pas `~/.hermes/cron/buffer_notes_state.json`. Prompt du job : `scripts/cron/route-drafts.prompt.md`. `python3 -I scripts/route_drafts.py demo` lance l'auto-test.

### Consignes libres → agent

Un second job cron utilise `python3 -I scripts/route_drafts.py visual-requests` comme moniteur silencieux : chaque ligne décrit la consigne et le schéma du gabarit. L'agent prépare un fichier JSON `{data, template?, ratio?}` puis exécute la commande `answer` (`answer-visual <request_id> <fichier.json>`). Le Worker rend le PNG, pas l'agent. Prompt : `scripts/cron/visual-requests.prompt.md`.

## Développer

```sh
npm install
npm test        # wrangler dev local + parcours complets (lot → file → swipe → feedback → à poster → canaux → suppression, posts → visuels → validation), gabarits et PNG, logique de la carte Kanban
npm run dev     # UI locale sur http://localhost:8787 (contrôle Access sauté sur localhost seulement)
npm run deploy  # migrations D1 distantes puis wrangler deploy (jeton Cloudflare requis)
npm run deploy:preview  # idem vers https://meme-train-preview.havesomecode.io (même accès, base et images séparées, sans webhook)
```

Le Worker vérifie lui-même le JWT Access (`Cf-Access-Jwt-Assertion`, audiences UI et API dans `wrangler.toml`) ; `workers.dev` est désactivé.

## Releases

La procédure est dans [`CONTRIBUTING.md`](CONTRIBUTING.md#releases) ; les versions publiées sont dans [`CHANGELOG.md`](CHANGELOG.md).

## Contributeurs

[![Contributors](https://contrib.rocks/image?repo=Zacaria/meme-train)](https://github.com/Zacaria/meme-train/graphs/contributors)

## Decisions

1. Repo public `Zacaria/meme-train` (Zacaria, 19 déc. 2026).
2. Stack habituelle : Cloudflare Workers + D1 (+ R2 pour les images) (Zacaria, 19 déc. 2026).
3. Un seul utilisateur pour l'instant, Zacaria : l'UI est derrière Cloudflare Access (Zacaria, 19 déc. 2026).
4. Comm & X (agent cloud) appelle l'API avec un jeton de service dédié (Cloudflare Access service token), jamais en anonyme (choix de l'agent).
5. Deux signaux par meme, en un seul geste : « drôle » et « je le posterais sur LinkedIn ». Swipe ← nope, → drôle, coin ↗ drôle + je le posterais ; commentaire optionnel (Zacaria, 19 déc. 2026 ; attribution des directions : choix de l'agent).
6. Génération des memes avec Memelord (MCP `https://www.memelord.com/api/mcp`) ou Imgflip (`caption_image`, gratuit ; le filigrane ne gêne pas) (Zacaria, 19 déc. 2026).
7. C'est Comm & X qui génère les 10 memes du jour et les pousse par l'API ; Hermes construit et héberge meme-train (Zacaria, 19 déc. 2026).
8. Comm & X envoie l'URL de l'image ; le Worker la copie dans R2 à la réception, car Imgflip supprime les images peu vues (choix de l'agent).
9. Les lots non swipés s'empilent ; Zacaria les reprend dans l'ordre (Zacaria, 19 déc. 2026).
10. Pendant le swipe : 3 commentaires types cliquables + texte libre optionnel (Zacaria, 19 déc. 2026). Par défaut « Trop 9GAG pour LinkedIn », « Déjà vu », « Pas compris », modifiables dans les réglages de l'UI (choix de l'agent).
11. Un meme ↗ entre dans une liste « à poster » dans meme-train ; Comm & X la reprend pour préparer les posts LinkedIn, Zacaria publie lui-même (Zacaria, 19 déc. 2026).
12. Un meme ↗ vise une ou plusieurs plateformes : après le swipe, des pastilles LinkedIn et X apparaissent, cochées par défaut ; un toucher en retire une. La liste des canaux est une donnée modifiable dans les réglages, pour en ajouter d'autres plus tard (Zacaria, 19 déc. 2026).
13. Le nombre de memes qui attendent Zacaria apparaît dans une carte Kanban dédiée (dans sa liste « À toi », donc dans Pilotage), pas par Discord ni notification (Zacaria, 19 déc. 2026). Une seule carte ouverte à la fois, titre mis à jour avec le nombre, fermée toute seule quand il ne reste rien ; synchro toutes les 15 min depuis la VM, sans LLM (choix de l'agent).
14. Un post tiré d'un meme ↗ suit le chemin normal des communications : le texte de Comm & X (déposé dans meme-train) entre dans la base Notion « Editorial ideas » (Stage Draft, canal, image), puis devient un brouillon Buffer, validé dans Pilotage, et le job habituel le programme à J-7. Rien n'est publié ni programmé sans sa validation (Zacaria, 19 déc. 2026 : « on passe par Notion pour toutes les communications, puis par le scheduler habituel »).
15. Rythme : 2 à 3 posts memes par semaine. Un meme n'est pas forcément drôle : il porte une idée par une image connue et accroche le regard pour que le lecteur lise le post en entier (Zacaria, 19 déc. 2026). Comm & X juge donc un meme sur l'idée qu'il porte et l'accroche, pas seulement sur l'humour.
16. → veut dire « ça marche » : l'idée passe et l'image accroche, drôle ou non ; ← « ça ne marche pas » ; ↗ « ça marche, je le posterais ». Seuls les libellés changent ; les valeurs d'API `nope | funny | funny_postable` restent pour ne pas casser Comm & X (Zacaria, 19 déc. 2026 ; noms d'API gardés : choix de l'agent).
17. Jamais, même si le meme marche : un client, un employeur ou un collègue reconnaissable (nom, logo, visage, capture), ni politique ni religion. Les posts restent ceux d'un Lead Dev qui pilote ses projets, pas de quelqu'un qui tape sur quelqu'un (Zacaria, 19 déc. 2026). Comm & X filtre avant de pousser un lot ; un meme hors règle ne doit pas arriver au swipe.
18. Langue : le 19 déc. 2026, Zacaria choisit le français sur LinkedIn et l'anglais sur X, avec une version par canal pour un meme ↗ sur les deux. Le 26 déc., le Worker contrôle la langue par mots courants français/anglais (`src/lang.js`), un texte sans mot reconnu restant indéterminé. Depuis le 27 déc. 2026 (demande de Zacaria), sur X la langue du post suit celle du visuel : le visuel peut être français ou anglais et un mème repris utilise l'image dans la langue détectée du visuel, ou son image d'origine si indéterminée. LinkedIn reste en français. meme-train ne réécrit pas le texte : Hermes Comm le fait d'après `visual_lang`. Les memes publiés directement via `/api/to-post` gardent une version par langue de canal.
13. Zacaria demande un lot à la volée depuis l'UI, avec un thème/angle optionnel ; plusieurs lots par jour ; Comm & X est réveillé par webhook signé (Zacaria, 19 déc. 2026, https://github.com/Zacaria/agents-agora/issues/10 ; header, signature et timeout : choix de l'agent).
14. Les canaux visés par un meme ↗ sont une table modifiable ; après ↗ tous sont cochés, au moins un reste requis ; « utilisé » se marque par canal ; ajouter un canal ne touche pas aux memes déjà jugés (Zacaria, 19 déc. 2026 ; ids = slugs, filtre `?channel=`, `channels` = canaux restants dans `/api/to-post` : choix de l'agent).
16. meme-train devient le studio média : widget havesome-feedback, onglet « Posts » avec 1 à 2 visuels par post, 4 gabarits « Blueprint Sombre » (Flux / Architecture, Avant / Après chiffré, Comparatif 2 colonnes, Mème), PNG 1200×675 et 1080×1350, « Demander une nouvelle visu » avec gabarit, ratio, consigne d'une ligne et historique ; « Communications prévues » de Pilotage reste en place tant que l'onglet n'est pas adopté (Zacaria, 19 déc. 2026, https://github.com/Zacaria/agents-agora/issues/19).
17. Rendu sans IA dans le Worker, PNG déterministe par resvg avec polices du repo ; routage des gabarits par mots-clés ; une consigne libre va à un agent par `GET /api/visual-requests`, seule « titre : … » s'applique sur place (choix de l'agent).
19. Brouillons du copywriter → Posts : pages « Editorial ideas » Stage Draft modifiées après le premier passage, dernière section « Brouillon LinkedIn/X » de la page, `source_id` `notion:<page>:<canal>` ; un texte déjà dans Buffer, même en brouillon, n'est pas repris (le valider créerait un doublon) ; un texte modifié dans Notion après l'envoi n'est pas resynchronisé (choix de l'agent).
20. Valider un post dans meme-train crée (ou complète avec le PNG) le brouillon Buffer ; la programmation reste à la validation Pilotage puis au job J-7 (choix de l'agent).
21. Les consignes libres sont traitées par un job cron agent séparé qui renvoie des données de gabarit, jamais une image générée (choix de l'agent).
22. Le visuel d'un post est choisi par un agent (Claude, sans outil) d'après les swipes, commentaires et consignes de Zacaria ; mots-clés en secours ; corriger le texte d'un post validé le remet à valider (décision 26 de hermes-comm, 25 déc. 2026 ; détails : choix de l'agent).
23. Bouton d'itération sur les memes pour demander une nouvelle version de l'image (Zacaria, 27 déc. 2026) ; réutilisation des demandes de lots (choix de l'agent).
24. Pas de cadre « Blueprint Sombre » systématique : un meme repris pour un post part tel quel (Zacaria, 27 déc. 2026) ; le cadre revient seulement quand un texte est ajouté autour (choix de l'agent).
