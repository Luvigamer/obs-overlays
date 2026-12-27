# TikTok

[Retour au guide](README.md)

<img src="../docs/tiktok.png" alt="Le format vertical relié à TikTok, avec le modèle TikTok complet">

Chaque format suit son propre compte. Par exemple : l'horizontal sur Twitch dans OBS, et le vertical sur TikTok dans TikTok Studio, en même temps.

## Choisir le compte

Onglet **Connexion**, tout en haut : choisis **Twitch** ou **TikTok** pour **Horizontal** et pour **Vertical**. Le chat, les alertes, l'objectif et les boutons **Tester** suivent le compte du format affiché.

## Relier TikTok

Rien à télécharger, mais il te faut une clé gratuite :

1. Crée un compte gratuit sur [eulerstream.com](https://www.eulerstream.com), puis une clé d'API. Elle n'est montrée qu'une fois : copie-la.
2. Dans Overlay Twitch, onglet **Connexion**, écris ton pseudo TikTok et colle la clé.

Garde cette clé pour toi, et ne la montre pas en live.

TikTok n'a pas de connexion officielle pour les lives. Euler Stream est un service indépendant : il peut s'arrêter de marcher si TikTok change quelque chose. Sans clé, le reste du logiciel marche normalement.

Le compte gratuit suffit pour un stream normal. Hors live, l'overlay réessaie de moins en moins souvent, jusqu'à toutes les 5 minutes. Si ton live commence et que rien ne vient, actualise la source dans TikTok Studio.

## Les alertes

| Alerte | Quand | Infos à mettre dans le texte |
|---|---|---|
| **Follow** | Quelqu'un s'abonne à ton compte | `{nom}` |
| **Cadeau** | Quelqu'un envoie un cadeau, avec son image | `{nom}` `{nb}` `{cadeau}` `{pieces}` |
| **J'aime** | Tous les 1 000 j'aime, nombre au choix | `{nb}` |
| **Partage** | Quelqu'un partage le live | `{nom}` |
| **Sub** et **Réabo** | Abonnement payant au live | `{nom}` `{mois}` |

Des cadeaux envoyés en rafale donnent une seule alerte, à la fin, avec le total. Le **minimum** de l'alerte Cadeau, en pièces, évite d'être noyé sous les roses : les petits cadeaux comptent quand même dans les classements.

## Les blocs TikTok

Onglet **Blocs**, quand le format affiché suit TikTok :

| Bloc | Ce qu'il fait |
|---|---|
| **J'aime** | Le total de j'aime du live |
| **Spectateurs** | Combien de personnes regardent |
| **Top cadeaux**, **Top j'aime** | Le classement des plus généreux, de 1 à 10 places |
| **Dernier cadeau** | Le dernier cadeau et qui l'a envoyé |
| **Combo de cadeaux** | Le compteur qui monte pendant une rafale |
| **Cadeau souhaité** | Une barre pour un cadeau précis, par exemple 50 roses |
| **Bilan du live** | J'aime, pièces, nouveaux abonnés et partages |
| **Appel à l'action** | Des messages qui tournent : liker, s'abonner, partager |
| **Arrivées** | Qui vient d'entrer |
| **Bocal à cadeaux** | Chaque cadeau reçu tombe dedans |
| **Pluie de cœurs** | Des cœurs montent à chaque salve de j'aime |

Les autres blocs marchent aussi : chat avec photos de profil, sondage, tirage au sort, compteur, musique…

**Modèles** : **TikTok complet**, **TikTok cadeaux** et **TikTok léger** placent tout d'un coup, en vertical.

**Montrer ce que TikTok recouvre** colorie les zones cachées par l'interface de TikTok. C'est approximatif, car ça change selon les téléphones.

### Objectif

L'objectif peut compter les j'aime, les pièces, les nouveaux abonnés, les partages ou les abonnements payants. Une fois atteint, il repart plus haut tout seul.

### Infos à écrire dans un texte

`{jaime}` `{pieces}` `{partages}` `{viewers}` `{dernier_follow}` `{dernier_cadeau}` `{top_cadeau}` `{top_jaime}`

### Subathon

Onglet **Écrans** : **Min / 100 pièces TikTok** ajoute du temps au compte à rebours à chaque cadeau.

## Essayer sans être en live

**Faux live**, sous l'aperçu, simule 20 secondes de live : j'aime, cadeaux, combo, chat. Rien n'est gardé, et un vrai live l'arrête aussitôt.

## Entre deux lives

Les compteurs repartent de zéro tout seuls après 6 heures sans live, ou quand TikTok recommence à compter les j'aime. Sinon : **Remettre le live à zéro**, dans l'onglet Blocs.

## Ce que TikTok ne permet pas

- Afficher le nombre total d'abonnés de ton compte : seuls les nouveaux du live sont comptés.
- Retirer de l'overlay un message que tu supprimes sur TikTok.
