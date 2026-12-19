# meme-train

Boucle d'entraînement pour que les agents (Comm & X, Hermes) apprennent à produire des memes alignés sur l'humour réel de Zacaria, pour sa communication LinkedIn.

## La boucle

1. Comm & X lit les likes et bookmarks 9GAG de Zacaria et tient à jour un skill « humour / memes » partagé sur Bagaj (`https://bagaj.io/mcp`).
2. Chaque jour, Comm & X pousse un batch de 10 memes dans meme-train.
3. Zacaria les swipe (like / nope) dans une UI façon Tinder, avec un commentaire optionnel.
4. Comm & X relit les jugements et commentaires pour améliorer le skill Bagaj.

Source de la demande : https://github.com/Zacaria/agents-agora/issues/8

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

Les points encore ouverts sont tranchés avec Zacaria (grill) avant la première carte de développement.
