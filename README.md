<div align="center">

<img src="docs/logo.png" width="96" alt="">

# Overlay Twitch

**Ton overlay de stream, réglé en direct depuis ton PC.**<br>
Alertes, chat, musique, Discord, sondages : un lien à coller dans OBS ou TikTok Studio, et c'est tout.

[![Télécharger pour Windows](https://img.shields.io/badge/T%C3%A9l%C3%A9charger-Windows-2f74c0?style=for-the-badge)](https://github.com/Luvigamer/obs-overlays/releases/latest/download/Overlay-Twitch-Windows.exe)

[Mac (Apple Silicon)](https://github.com/Luvigamer/obs-overlays/releases/latest/download/Overlay-Twitch-Mac-Apple.zip) &nbsp;|&nbsp;
[Mac (Intel)](https://github.com/Luvigamer/obs-overlays/releases/latest/download/Overlay-Twitch-Mac-Intel.zip) &nbsp;|&nbsp;
[Linux](https://github.com/Luvigamer/obs-overlays/releases/latest/download/Overlay-Twitch-Linux.tar.gz) &nbsp;|&nbsp;
[Télécommande Android](https://github.com/Luvigamer/obs-overlays/releases/latest/download/Overlay-Twitch-Android.apk) &nbsp;|&nbsp;
[Toutes les versions](https://github.com/Luvigamer/obs-overlays/releases)

**[Lire le guide complet](wiki/README.md)**

<img src="docs/apercu.png" alt="Un overlay complet : alerte de raid, chat, musique, sondage, objectif et cadre webcam">

</div>

## Pourquoi celui-ci

- **Gratuit et open source.** Pas de compte à créer, pas de version payante.
- **Tout reste chez toi.** Le logiciel tourne sur ton PC. Il n'est pas accessible depuis internet, sauf si tu l'autorises toi-même pour quelqu'un.
- **Un lien par format.** Horizontal pour OBS, vertical pour TikTok Studio. Ils ne changent jamais, et chaque réglage s'applique en direct.
- **Twitch, Kick et les autres.** Chaque format suit son compte : par exemple Twitch en horizontal et Kick en vertical. Un autre site se branche avec une simple adresse.
- **Mises à jour en un clic** sur Windows : le logiciel te prévient et s'en occupe.
- **La musique est détectée toute seule** sur Windows : Spotify, Deezer, YouTube, VLC…
- **Ton téléphone devient la télécommande** sur le même Wi-Fi, avec tes propres raccourcis (Android). Un QR code suffit pour l'associer.
- **Quelqu'un peut piloter ton overlay à distance**, depuis son PC, avec une [invitation que tu acceptes et que tu coupes quand tu veux](wiki/A-distance.md).
- **Tes propres dispositions** : jeu, discussion, pause… Crée des onglets et passe de l'un à l'autre en direct.
- **Mode studio** : prépare tes changements à côté de l'écran en direct, puis envoie-les d'un clic.

## Démarrer

1. [Télécharge](https://github.com/Luvigamer/obs-overlays/releases/latest) le logiciel, lance-le et laisse-le ouvert pendant le live.
2. Dans OBS, ajoute une source **Navigateur** de la taille de ton écran avec ce lien :
   ```
   http://localhost:17171/?overlay=1
   ```
3. Écris le nom de ta chaîne, puis place tes blocs. OBS suit en direct.

**Tu streames aussi en vertical ?** Dans TikTok Studio, ajoute une source **Lien** sur une scène verticale (1080 × 1920) avec cet autre lien :
```
http://localhost:17171/?overlay=1&vertical=1
```
Les deux liens marchent en même temps, et chaque format garde sa propre disposition. Pour relier Kick ou un autre site, suis [ce guide](wiki/Kick-et-autres-sites.md).

<details>
<summary><b>Windows affiche un avertissement</b></summary>

Cet avertissement ne veut pas dire qu'un virus a été trouvé : Windows se méfie des programmes récents et sans signature, car un certificat est payant. Tout le code est ici, et GitHub fabrique lui-même le programme à partir de ce code.

- « Windows a protégé votre ordinateur » : clique sur **Informations complémentaires**, puis **Exécuter quand même**.
- Si **Smart App Control** est activé, Windows le bloque complètement. [Télécharge le code](https://github.com/Luvigamer/obs-overlays/archive/refs/heads/main.zip), décompresse-le et lance `Overlay Twitch.bat` : mêmes fonctions, dans ton navigateur.

</details>

<details>
<summary><b>Mac</b></summary>

Décompresse le fichier et ouvre **Overlay Twitch**. Au premier lancement, macOS le bloque : va dans **Réglages Système > Confidentialité et sécurité**, puis clique sur **Ouvrir quand même**. Une fenêtre de terminal reste ouverte et les réglages s'affichent dans ton navigateur.

</details>

<details>
<summary><b>Linux</b></summary>

```
tar xzf Overlay-Twitch-Linux.tar.gz
"./Overlay Twitch"
```

Pour PC 64 bits (x64). Les réglages s'affichent dans ton navigateur.

</details>

## L'éditeur

<img src="docs/editeur.png" alt="L'éditeur : onglets en haut, aperçu à gauche, réglages à droite">

| | |
|---|---|
| **Blocs** | Alertes, chat, musique, objectif, sondage, serveur Discord, réseaux sociaux, derniers événements, compteur, bandeau défilant, webcam avec effets, écran du téléphone, combo d'emotes, textes, images, zones de couleur ou floues. Tu peux les superposer et les grouper |
| **Alertes** | Follow, sub, Prime, réabo, subs offerts, raid, bits, points de chaîne, shoutout. Texte, image ou GIF et son pour chacune |
| **Kick et autres sites** | Kicks et cadeaux, classements, bocal à cadeaux, cadeau souhaité, bilan du live, 3 modèles verticaux |
| **Musique** | Détection sur Windows, ou Spotify, Last.fm et Tuna. Carte, vinyle, fine ou texte seul |
| **Chat** | Emotes 7TV, BetterTTV et FrankerFaceZ, rôles, mots et liens masqués |
| **Styles** | 9 styles, la couleur de ta chaîne, des profils et des modèles prêts |
| **Dispositions** | Autant d'onglets que tu veux, chacun avec ses blocs, fond d'attente, compte à rebours, mode subathon |
| **Formats** | Horizontal et vertical, chacun avec sa disposition et son compte |

<img src="docs/vertical.png" alt="Le format vertical relié à Kick">

<img src="docs/styles.png" alt="Les 9 styles, ici avec le style Papier">

## Télécommande Android

Pour Android 8 ou plus récent, sur le même Wi-Fi que le PC. Tout est expliqué dans [le guide](wiki/Telephone.md).

<img src="docs/telephone.png" width="300" alt="L'onglet Contrôle du logiciel, avec un code d'association">

1. Télécharge [Overlay-Twitch-Android.apk](https://github.com/Luvigamer/obs-overlays/releases/latest/download/Overlay-Twitch-Android.apk) sur le téléphone et ouvre-le. Android demande d'autoriser l'installation, car l'appli ne vient pas du Play Store.
2. Sur le PC, onglet **Contrôle** : active **Autoriser mes téléphones**, puis clique sur **Associer un téléphone**.
3. Dans l'appli, touche **Scanner le QR code**, ou tape le code.

L'appli te propose ensuite ses mises à jour toute seule.

Touche **Modifier** pour ajouter, renommer, déplacer ou supprimer un raccourci, ou le mettre sur l'écran d'accueil.

<details>
<summary><b>Sécurité</b></summary>

- **Fermé par défaut.** Rien n'écoute sur le Wi-Fi tant que tu n'as pas coché la case, et seules les adresses du réseau local sont acceptées.
- **Chiffré, sans serveur au milieu.** Le téléphone retient l'identité du PC et refuse tout autre appareil qui se ferait passer pour lui.
- **Un code par association** : 2 minutes, un seul usage, annulé après 5 erreurs.
- **Une clé par téléphone**, gardée dans la puce de sécurité quand il en a une. Elle ne peut pas être copiée. Si le téléphone a un code ou une empreinte, il doit avoir été déverrouillé depuis moins d'une heure.
- **Commandes limitées.** Un téléphone change l'écran, les blocs, le son, les sondages, les tirages et les compteurs. Il ne voit jamais tes comptes ni tes fichiers.
- **Téléphone perdu ?** Clique sur **Retirer** sur le PC : il est coupé tout de suite.

</details>

**« PC introuvable » ?** Vérifie que les deux sont sur le même Wi-Fi, pas un réseau invité, et accepte la demande du pare-feu Windows. Sinon, tape l'adresse affichée dans l'onglet Contrôle.

## Commandes du chat

| Commande | Effet | Qui |
|---|---|---|
| `!sondage Question \| A \| B` | Lance un sondage, on vote en tapant 1, 2, 3… | Modos |
| `!finsondage` | Termine le sondage | Modos |
| `!cadeau Lot` puis `!tirage` | Ouvre un tirage au sort, puis choisit un gagnant | Modos |
| `!participer` | S'inscrit au tirage | Tout le monde |
| `!rebours 10` | Compte à rebours en minutes, 0 pour arrêter | Modos |
| `!so pseudo` | Présente un autre streamer | Modos |
| `!mort`, `!mort -1`, `!mort =0` | Change le compteur (nom au choix) | Modos |

## Questions fréquentes

**Comment afficher qui parle dans Discord ?**
Discord ne permet pas de l'intégrer ici. Ajoute une deuxième source Navigateur avec le lien créé sur [StreamKit](https://streamkit.discord.com/overlay).

**Où sont mes réglages ?**

| Version | Dossier |
|---|---|
| Windows | `%LOCALAPPDATA%\Overlay Twitch` |
| Mac | `~/Library/Application Support/Overlay Twitch` |
| Linux | `~/.config/overlay-twitch` |
| Depuis le code | `reglages.json`, à côté de `serveur.mjs` |

Ce dossier contient tes connexions (Twitch, Spotify…) : ne le partage pas.

**Comment désinstaller ?**
Sur Windows : icône **Application** en haut à droite, puis **Désinstaller**. Sur Mac et Linux : supprime le programme et le dossier ci-dessus.

**À quels sites se connecte-t-il ?**
Twitch, les services d'emotes et Google Fonts. GitHub, pour savoir s'il y a une mise à jour (Windows et Android). Kick, Spotify, Last.fm et Discord seulement si tu t'en sers.

## Participer

Une idée ou un bug : [ouvre une issue](https://github.com/Luvigamer/obs-overlays/issues). Les pull requests sont bienvenues.

Il n'y a aucune dépendance à installer, seulement [Node.js](https://nodejs.org) 22 ou plus récent :

```
node serveur.mjs    # lancer
node test.mjs       # tester (demande Chrome)
```

<details>
<summary><b>Organisation du code et fabrication</b></summary>

| Fichier | Rôle |
|---|---|
| `index.html` | Toute la page : l'éditeur, et l'overlay avec `?overlay=1` |
| `serveur.mjs` | Serveur local pour Mac, Linux et le lancement depuis le code |
| `app/Serveur.cs` | Le même serveur pour Windows. **À modifier en même temps que `serveur.mjs`** |
| `app/Telephone.cs` | Liaison avec le téléphone sur Windows, même chose que la partie « Téléphone » de `serveur.mjs` |
| `app/Distance.cs` | Contrôle depuis un autre PC, même chose que la partie « À distance » de `serveur.mjs` |
| `telephone/` | L'appli Android, en Java, et son APK signé. Une seule bibliothèque, [ZXing](https://github.com/zxing/zxing) (Apache 2.0), lit le QR code |
| `wiki/` | Le guide d'utilisation |
| `app/Musique.cs` | Détection de la musique sur Windows |
| `app/Fenetre.cs` | Fenêtre Windows (WebView2) |
| `app/MiseAJour.cs` | Mise à jour du programme Windows depuis GitHub |

- Windows : `powershell -ExecutionPolicy Bypass -File app\construire.ps1`
- Mac et Linux : `node app/construire.mjs` (Node 26)
- Android : `node telephone/construire.mjs`, avec les outils Android et Java indiqués dans le fichier. GitHub ne fabrique pas l'APK, car la clé de signature reste privée : copie `sortie/Overlay-Twitch-Android.apk` dans `telephone/`, il sera joint à la version suivante.
- Nouvelle version : envoyer une étiquette comme `v2.9.0`. GitHub teste, fabrique les programmes et publie la version.

`index.html` marche aussi seul, hébergé sur un site, sans la détection de musique ni les fichiers du PC.

</details>

**Idées pour la suite :** Stream Deck, lecture des messages à voix haute, dons, YouTube, interface en anglais.

## Licence

[MIT](LICENSE). Projet indépendant, sans lien avec Twitch, Kick, TikTok, Discord, Spotify ou OBS.
