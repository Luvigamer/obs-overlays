# Overlay Twitch

Une page web pour créer son overlay de stream et l'envoyer dans OBS : alertes, chat, musique, objectif, sondages, zones floutées et écrans d'attente. Rien à installer, tout tient dans `index.html`.

## Démarrer

1. Ouvre la page et écris le nom de ta chaîne.
2. Dans OBS : **Outils > Paramètres du serveur WebSocket**, active le serveur et copie le mot de passe.
3. Dans la page, onglet **OBS** : colle le mot de passe, clique sur **Relier à OBS**, puis sur **Installer l'overlay**.

Ensuite, chaque réglage s'applique en direct dans OBS. Les anciens liens OBS marchent toujours.

La connexion avec Twitch (follows, points de chaîne) et Spotify a besoin d'une adresse en `https` : elle ne marche pas en ouvrant le fichier par double-clic.

## Ce qui a été ajouté

**OBS**
- [x] Liaison directe avec OBS : installation en un clic, réglages en direct, plus de lien à recopier
- [x] Les touches de test et « Rejouer » déclenchent l'alerte dans OBS
- [x] Création automatique des scènes Début, Pause et Fin

**Nouveaux blocs**
- [x] Objectif : followers, subs ou bits
- [x] Sondage dans le chat, avec vote en tapant 1, 2, 3…
- [x] Textes avec infos en direct : heure, rebours, viewers, dernier follow…
- [x] Images et logos
- [x] Écrans d'attente avec compte à rebours
- [x] Pluie d'emotes

**Alertes et chat**
- [x] Texte et son par type d'alerte, volume, son personnel, seuil pour les raids et les bits
- [x] Journal des dernières alertes, à rejouer
- [x] Emotes 7TV, BetterTTV et FrankerFaceZ
- [x] Rôles, bots ignorés, mots et liens masqués
- [x] Commandes pour les modos : `!sondage Question | A | B`, `!finsondage`, `!rebours 10`

**Éditeur**
- [x] Nouvelle interface avec onglets et touches de test
- [x] 6 styles et la couleur de la chaîne
- [x] Afficher ou masquer chaque bloc, dans chaque format
- [x] Annuler et rétablir (Ctrl+Z, Ctrl+Y)
- [x] Aimantation au centre et aux marges (Alt pour la couper)
- [x] Reprendre la disposition de l'autre format
- [x] Capture de son jeu en fond pour bien placer les blocs
- [x] Export et import du style, sans les comptes ni les clés

## Ce qui a été corrigé

- Un message supprimé par un modo restait affiché dans l'overlay.
- L'éditeur pouvait couper la musique Spotify dans OBS en renouvelant le jeton.
- Ouvrir la page sans internet effaçait la connexion Twitch.
- Un jeton Twitch expiré relançait la connexion en boucle.
- Une coupure réseau silencieuse pouvait figer le chat.
- Avec plusieurs sources ouvertes, le son d'une alerte jouait plusieurs fois.

## Tester

`node test.mjs` (Node 22 ou plus récent, et Chrome). Twitch et OBS y sont simulés.
