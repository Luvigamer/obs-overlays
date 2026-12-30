# Blocs et style

[Retour au guide](README.md)

<img src="../docs/editeur.png" alt="L'éditeur : aperçu à gauche, réglages à droite">

## Placer un bloc

- **Déplacer** : glisse-le dans l'aperçu. Il s'aligne sur le centre et les bords.
- **Agrandir** : tire le coin blanc.
- **Au pixel près** : flèches du clavier, 10 pixels à la fois avec Maj.
- **Annuler / rétablir** : Ctrl+Z et Ctrl+Y.
- **Afficher ou masquer** : l'interrupteur à côté de son nom, dans l'onglet **Blocs**.
- **Régler** : clique dessus, dans la liste ou dans l'aperçu.

**Image de fond**, au-dessus de l'aperçu, met une capture de ton jeu derrière les blocs pour mieux les placer. Elle n'apparaît pas dans OBS.

## Mode studio

<img src="../docs/studio.png" alt="Le mode studio : la préparation à gauche, l'écran réel à droite">

Au-dessus de l'aperçu, **Mode studio** affiche deux écrans : à gauche ce que tu prépares, à droite ce que tes spectateurs voient. Rien ne part avant **Envoyer**. **Annuler** revient à ce qui est à l'écran.

Les boutons du direct (disposition à l'écran, tests d'alerte, sondages) agissent toujours tout de suite. Si tu fermes le logiciel, tes changements préparés sont gardés, sans être envoyés. Si tu quittes le mode studio, ils sont envoyés.

## Les blocs de base

Alertes, chat, musique, objectif et sondage. L'**objectif** compte les followers, les nouveaux subs ou les bits, avec un départ et un but.

## Les blocs à ajouter

| Bloc | Ce qu'il fait |
|---|---|
| **Texte** | Un texte, avec des infos en direct |
| **Image** | Un logo ou un GIF, par adresse ou depuis ton PC. Tu peux aussi glisser l'image sur l'aperçu, ou la coller avec Ctrl+V |
| **Serveur Discord** | Présente ton serveur à partir de son invitation |
| **Réseaux sociaux** | Une ligne par réseau, qui tournent toutes les 6 secondes |
| **Derniers événements** | Les derniers soutiens reçus |
| **Compteur** | Un nombre à faire monter, comme tes morts dans un jeu |
| **Bandeau défilant** | Un texte qui traverse l'écran |
| **Cadre webcam** | Un cadre vide à poser autour de ta caméra |
| **Zone** | Un rectangle de couleur, plus ou moins transparent, pour [cacher quelque chose](Zones.md) |
| **Combo d'emotes** | Apparaît quand la même emote revient dans 3 messages de suite |

Un format relié à Kick ou à un autre site a [des blocs en plus](Kick-et-autres-sites.md#cadeaux-et-classements).

**Montrer ce que TikTok recouvre**, en vertical, colorie les zones cachées par l'interface de TikTok. C'est approximatif, car ça change selon les téléphones.

### Infos en direct

À écrire dans un texte, un bandeau ou les réseaux sociaux :

| Code | Affiche |
|---|---|
| `{heure}` | L'heure |
| `{rebours}` | Le compte à rebours |
| `{followers}`, `{viewers}` | Le nombre de followers, de viewers |
| `{duree}`, `{jeu}` | La durée du live, le jeu en cours |
| `{dernier_follow}`, `{dernier_sub}` | Le dernier follow, le dernier sub |
| `{dernier_raid}`, `{derniers_bits}` | Le dernier raid, les derniers bits |
| `{musique}` | Le morceau en cours |
| `{top_chat}` | La personne qui écrit le plus |

### Compteur

Choisis le nom de sa commande, par exemple `mort`. Toi et tes modos écrivez `!mort` pour ajouter 1, `!mort -1` pour retirer, `!mort =0` pour remettre à zéro.

## Modèles

**Jeu**, **Discussion** et **Minimal** placent tous les blocs d'un coup. Ctrl+Z revient en arrière.

## Style

<img src="../docs/styles.png" alt="Les 9 styles, ici avec le style Papier">

Neuf thèmes : Îlot, Voile, Néon, Bulle, Pixel, Affiche, Discord, Terminal et Papier. Choisis ensuite ta couleur. Tu peux aussi activer la pluie d'emotes, et les confettis pour les subs et les raids.

**Profils** garde plusieurs styles, un par jeu par exemple. **Exporter** crée un fichier avec ton style et ta disposition, sans tes comptes.

## Ordre et groupes

En haut de la page de chaque bloc, ouvre **Placement et groupe**.

- **Premier plan** et **Arrière-plan** choisissent quel bloc passe par-dessus les autres.
- **Grouper avec** met deux blocs ou plus dans le même cadre, par exemple la musique et l'objectif. Ils restent alignés et se déplacent ensemble.
- Un sondage ou une alerte dans un groupe s'ouvre dedans, avec une animation, puis le cadre se referme. L'alerte ne passe donc plus par-dessus l'objectif.
- Décoche **Un seul cadre** pour garder des blocs séparés mais alignés.

## Fond de l'aperçu

**Fond**, en haut à droite, met derrière l'aperçu ton écran en direct ou une image. Il ne se voit jamais dans OBS.
