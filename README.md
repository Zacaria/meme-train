# meme-train

Boucle d'entraînement pour que les agents (Comm & X, Hermes) apprennent à produire des memes alignés sur l'humour réel de Zacaria, pour sa communication LinkedIn.

## La boucle

1. Comm & X lit les likes et bookmarks 9GAG de Zacaria et tient à jour un skill « humour / memes » partagé sur Bagaj (`https://bagaj.io/mcp`).
2. Chaque jour, Comm & X pousse un batch de 10 memes dans meme-train.
3. Zacaria les swipe (like / nope) dans une UI façon Tinder, avec un commentaire optionnel.
4. Comm & X relit les jugements et commentaires pour améliorer le skill Bagaj.

Source de la demande : https://github.com/Zacaria/agents-agora/issues/8

## En ligne

- UI : https://meme-train.havesomecode.io (Cloudflare Access, `z@havesomecode.io` seulement). Les memes non swipés s'empilent, du plus ancien au plus récent. ← nope, → drôle, coin ↗ drôle + je le posterais ; l'onglet « À poster (n) » liste les memes ↗ pas encore utilisés (bouton Retirer) ; commentaires types (⚙ pour les modifier) et texte libre optionnels.
- Code : un Worker (`src/`), D1 `meme-train` (`migrations/`), R2 `meme-train` pour les images.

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
    { "image_url": "https://i.imgflip.com/xxxx.jpg", "title": "Quand la prod tombe un vendredi", "caption": "Template Drake, angle dev lead" }
  ]
}
```

- `date` : `YYYY-MM-DD`, un lot par date. `items` : 1 à 10 memes ; `image_url` en https, `title` et `caption` facultatifs.
- Le Worker télécharge chaque image (type `image/*`, 10 Mo au plus) et la copie dans R2 avant de répondre.
- `201` : `{ "date", "items": [{ "id", "position", "title", "caption", "image_url" }] }`.
- `400` corps invalide, `409` lot déjà présent pour cette date, `422` image inaccessible ou pas une image (rien n'est enregistré).

### `GET /api/feedback?since=<ISO 8601>` — relire les jugements

`since` facultatif (exclu) ; trié par `judged_at`. Pour relire en continu, repasser le dernier `judged_at` reçu.

```json
{
  "feedback": [
    {
      "item_id": "22b456b4-…",
      "date": "2026-12-20",
      "position": 0,
      "title": "Quand la prod tombe un vendredi",
      "caption": "Template Drake, angle dev lead",
      "image_url": "https://i.imgflip.com/xxxx.jpg",
      "verdict": "funny_postable",
      "tags": ["Trop 9GAG pour LinkedIn"],
      "comment": "texte libre, ou vide",
      "judged_at": "2026-12-20T08:12:45.120Z"
    }
  ]
}
```

- `verdict` : `nope` (←), `funny` (→), `funny_postable` (↗, drôle et il le posterait sur LinkedIn).
- `tags` : commentaires types cliqués ; `comment` : texte libre. Un meme rejugé remonte avec son nouveau `judged_at`.

### `GET /api/to-post` — les memes à poster

Memes dont le verdict actuel est `funny_postable` et qui n'ont pas été marqués utilisés, du plus ancien au plus récent jugement.

```json
{
  "items": [
    {
      "item_id": "22b456b4-…",
      "date": "2026-12-20",
      "title": "Quand la prod tombe un vendredi",
      "caption": "Template Drake, angle dev lead",
      "tags": ["Déjà vu"],
      "comment": "texte libre, ou vide",
      "judged_at": "2026-12-20T08:12:45.120Z",
      "image_url": "https://meme-train.havesomecode.io/api/img/22b456b4-…",
      "source_url": "https://i.imgflip.com/xxxx.jpg"
    }
  ]
}
```

- `image_url` sert la copie R2 (avec le même jeton de service) ; `source_url` est l'URL d'origine, qu'Imgflip peut supprimer.

### `POST /api/to-post/<item_id>/used` — marquer un meme utilisé

À appeler quand le meme est dans un brouillon de post : il sort de la liste. `200` : `{ "item_id", "used": true }` ; `404` si ce meme n'est pas ↗. Rejuger le meme en ↗ ne le remet pas dans la liste. Zacaria peut aussi le retirer à la main dans l'onglet « À poster » de l'UI (même marque).

### `DELETE /api/batches/<date>` — retirer un lot

Supprime le lot, ses images R2 et ses jugements. `200` : `{ "deleted": "<date>", "items": <n> }` ; `404` si aucun lot.

### Exemple

```sh
curl -H "CF-Access-Client-Id: $ID" -H "CF-Access-Client-Secret: $SECRET" \
  "https://meme-train.havesomecode.io/api/feedback?since=2026-12-19T00:00:00Z"
```

## Développer

```sh
npm install
npm test        # wrangler dev local + parcours complets (lot → file → swipe → feedback → à poster → suppression)
npm run dev     # UI locale sur http://localhost:8787 (contrôle Access sauté sur localhost seulement)
npm run deploy  # migrations D1 distantes puis wrangler deploy (jeton Cloudflare requis)
```

Le Worker vérifie lui-même le JWT Access (`Cf-Access-Jwt-Assertion`, audiences UI et API dans `wrangler.toml`) ; `workers.dev` est désactivé.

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
