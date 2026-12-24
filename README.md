# Overlay Twitch

Un logiciel gratuit et open source pour créer son overlay de stream : alertes, chat, musique, Discord, sondages, compteurs, écrans d'attente. Une seule source dans OBS, et tout se règle en direct depuis ton PC.

![L'éditeur](docs/editeur.png)

- **Tout reste sur ton PC.** Pas de compte à créer, pas de serveur à nous.
- **Un seul lien dans OBS**, qui ne change jamais.
- **La musique est détectée toute seule** sur Windows : Spotify, Deezer, YouTube, VLC…

## Installer

### Windows

1. Lance **Overlay Twitch.exe** et laisse-le ouvert (ou réduit) pendant le live.
2. Dans OBS, ajoute une source « Navigateur » de la taille de ton écran avec ce lien :
   `http://localhost:17171/?overlay=1`
3. Place et règle tout dans le logiciel : OBS suit en direct.

L'exe n'est pas signé. Windows peut afficher « Windows a protégé votre ordinateur » : Informations complémentaires, puis Exécuter quand même. Si **Smart App Control** est activé, il bloque l'exe complètement : utilise alors `Overlay Twitch.bat`.

### Mac et Linux (ou Windows sans l'exe)

Télécharge le dépôt et lance **Overlay Twitch.command** (Mac, Linux) ou **Overlay Twitch.bat** (Windows). Les réglages s'ouvrent dans le navigateur. Si Node.js manque, il est téléchargé dans le dossier `moteur` (environ 90 Mo).

### En ligne

`index.html` marche aussi seul, hébergé sur n'importe quel site. L'onglet **OBS** explique la suite. La détection de musique du PC et les fichiers du PC n'existent que dans la version locale.

## Ce qu'il y a dedans

**Musique**
- Détection de ce qui joue sur le PC, avec pochette et progression (Windows 10 et 11, rien à connecter)
- Sinon Spotify, Last.fm ou le plugin Tuna
- 4 présentations : carte, vinyle, fine, texte seul
- Barre à la couleur de la pochette, affichage seulement au changement de morceau

**Blocs à placer où tu veux**
- Serveur Discord : icône, nombre de personnes en ligne, invitation
- Réseaux sociaux qui tournent, bandeau défilant, cadre de webcam
- Derniers événements, compteur (morts, victoires…), combo d'emotes
- Objectif de followers, subs ou bits
- Textes avec infos en direct : heure, viewers, dernier follow, musique, top du chat…
- Images et logos, zones floutées

**Alertes**
- Follow, sub, Prime, réabo, subs offerts, raid, bits, points de chaîne, shoutout
- Texte, image ou GIF, son et seuil pour chaque type
- Confettis, journal des dernières alertes à rejouer

**Chat**
- Emotes 7TV, BetterTTV et FrankerFaceZ, rôles, mots et liens masqués, pluie d'emotes
- Sondage et tirage au sort

**Éditeur**
- 9 styles, dont Discord, Terminal et Papier
- Formats horizontal et vertical, modèles prêts à l'emploi, profils
- Annuler et rétablir, aimantation, export et import sans tes comptes
- Écrans Début, Pause et Fin, compte à rebours, mode subathon

![Les styles](docs/styles.png)

## Commandes du chat

Pour toi et tes modos, sauf `!participer` et le vote.

| Commande | Effet |
|---|---|
| `!sondage Question \| A \| B` | Lance un sondage. On vote en tapant 1, 2, 3… |
| `!finsondage` | Termine le sondage |
| `!cadeau Lot` | Ouvre un tirage au sort |
| `!participer` | S'inscrire au tirage (tout le monde) |
| `!tirage` | Tire un gagnant |
| `!rebours 10` | Compte à rebours en minutes, 0 pour arrêter |
| `!so pseudo` | Présente un autre streamer |
| `!mort`, `!mort -1`, `!mort =0` | Compteur : ajoute, retire, remet à zéro. Le nom se choisit dans le bloc. |

## Afficher qui parle dans Discord

Discord interdit d'intégrer son affichage vocal dans une autre page. Ajoute-le comme deuxième source « Navigateur » dans OBS, avec le lien créé sur [streamkit.discord.com/overlay](https://streamkit.discord.com/overlay).

## Tes données

- Réglages et comptes sont dans `%LOCALAPPDATA%\Overlay Twitch` (exe) ou `reglages.json` et `fichiers` (autres versions). Ils contiennent ta connexion Twitch : **ne les partage pas**.
- Le serveur n'écoute que sur ton PC et refuse les demandes des autres sites.
- La page contacte seulement Twitch, les services d'emotes, Google Fonts, et ceux que tu actives (Spotify, Last.fm, Discord).
- Désinstaller : onglet **Application**. Le programme et tous les réglages sont supprimés.

## Développer

Aucune dépendance à installer.

| Fichier | Rôle |
|---|---|
| `index.html` | Toute la page : l'éditeur, et l'overlay avec `?overlay=1` |
| `serveur.mjs` | Serveur local en Node (Mac, Linux, Windows) |
| `app/Serveur.cs` | Le même serveur pour l'exe. **À modifier en même temps que `serveur.mjs`.** |
| `app/Musique.cs` | Détection de la musique jouée sur Windows |
| `app/Fenetre.cs` | Fenêtre de l'application (WebView2) |

```
node serveur.mjs                                              # lancer
node test.mjs                                                 # tester (Node 22+ et Chrome)
powershell -ExecutionPolicy Bypass -File app\construire.ps1   # fabriquer l'exe
```

Les tests simulent Twitch et OBS. `node test.mjs sondage` ne lance que les scénarios dont le nom contient ce mot.

## Idées pour la suite

- [ ] Raccourcis clavier et Stream Deck
- [ ] Lecture des messages à voix haute
- [ ] Alertes de dons
- [ ] YouTube et Kick
- [ ] Interface en anglais
- [ ] Exe signé

Une idée ou un bug : ouvre une *issue*. Les *pull requests* sont bienvenues, avec `node test.mjs` qui passe.

## Licence

[MIT](LICENSE). Projet indépendant, sans lien avec Twitch, Discord, Spotify ou OBS.
