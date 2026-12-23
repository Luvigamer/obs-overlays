# Overlay Twitch

Une page web pour créer son overlay de stream et l'envoyer dans OBS : alertes, chat, musique, objectif, sondages, zones floutées et écrans d'attente. Rien à installer, tout tient dans `index.html`.

## Version locale (conseillée)

Tout reste sur ton PC : pas d’hébergeur, et rien n’est accessible depuis un autre appareil.

1. Double-clique sur **Overlay Twitch.bat** (Windows) ou **Overlay Twitch.command** (Mac, Linux). La page de réglages s’ouvre. Laisse la fenêtre noire ouverte pendant le live.
2. Dans OBS, ajoute **une seule** source « Navigateur », de la taille de ton écran (1920 × 1080 par exemple), avec ce lien :
   `http://localhost:17171/?overlay=1`
3. Règle et place tout dans la page : OBS suit en direct, le lien ne change jamais.

- Lance le logiciel **avant** OBS. Sinon, clique sur « Actualiser » dans la source.
- Si Node.js manque, le lanceur le télécharge au premier démarrage (environ 90 Mo), dans le dossier `moteur`.
- Tes réglages et tes comptes sont dans `reglages.json` : ne partage pas ce fichier.
- Pour reprendre ceux du site : onglet Style, **Exporter** sur le site, puis **Importer** ici.
- Mac et Linux : si le double-clic ne marche pas, ouvre un terminal dans le dossier et tape `sh "Overlay Twitch.command"`.

## Version site

Mets `index.html` en ligne, écris le nom de ta chaîne, puis suis l’onglet **OBS**. Les anciens liens OBS marchent toujours.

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
