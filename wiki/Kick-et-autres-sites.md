# Kick et autres sites

[Retour au guide](README.md)

<img src="../docs/vertical.png" alt="Le format vertical relié à Kick, avec le modèle Complet">

Chaque format suit son propre compte. Par exemple : l'horizontal sur Twitch et le vertical sur Kick, en même temps.

Onglet **Connexion**, tout en haut : choisis **Twitch**, **Kick** ou **Autre site** pour **Horizontal** et pour **Vertical**. Le chat, les alertes, l'objectif et les boutons **Tester** suivent le compte du format affiché.

## Kick

Écris le nom de ta chaîne dans l'onglet **Connexion**. C'est tout : pas de clé, pas de compte à relier.

Tu as le chat avec ses emotes, les subs, les subs offerts, les raids, les points de chaîne, les Kicks et les compteurs `{followers}` `{viewers}` `{jeu}` `{duree}`.

**Pas d'alerte de follow :** Kick n'envoie pas le nom des nouveaux followers, seulement leur nombre. L'objectif Followers marche.

Le logiciel lit les mêmes informations publiques que le site kick.com. Ce n'est pas une connexion officielle : elle peut s'arrêter de marcher si Kick change quelque chose.

## Autre site

Pour YouTube, TikTok ou n'importe quel autre site, il faut un outil qui envoie les événements de ton live à une adresse WebSocket. Colle cette adresse dans **Connexion > Autre site**, par exemple `ws://localhost:1234`. L'overlay s'y connecte tout seul, et réessaie toutes les 5 secondes si rien ne répond.

L'overlay ne fournit pas cet outil. C'est à toi de le choisir ou de l'écrire.

### Les messages à envoyer

Chaque message est un texte JSON avec `event` et `data` :

```json
{ "event": "chat", "data": { "uniqueId": "zoe", "nickname": "Zoé", "comment": "Salut !" } }
```

Tous les messages peuvent avoir `uniqueId` (identifiant), `nickname` (nom affiché), `profilePictureUrl` (photo, en `https`) et `msgId`. Avec `msgId`, un message envoyé deux fois ne compte qu'une fois.

| `event` | Quand | Champs de `data` |
|---|---|---|
| `chat` | Un message | `comment`, et si besoin `isHost`, `isModerator`, `isSubscriber` |
| `follow` | Un nouvel abonné | |
| `subscribe` | Un abonnement payant | `subMonth` |
| `gift` | Un cadeau ou un don | `giftName`, `diamondCount` (valeur d'un cadeau), `repeatCount` (nombre), `giftPictureUrl` |
| `like` | Des j'aime | `likeCount`, et `totalLikeCount` si le site le donne |
| `share` | Un partage | |
| `raid` | Un raid | `viewerCount` |
| `roomUser` | Le nombre de spectateurs change | `viewerCount` |
| `member` | Quelqu'un arrive | |

Pour des cadeaux envoyés en rafale, mets `giftType` à `1`, envoie le total dans `repeatCount` à chaque fois, puis `repeatEnd` à `true` à la fin : une seule alerte s'affiche, avec le total.

## Les alertes

| Alerte | Kick | Autre site | Infos à mettre dans le texte |
|---|---|---|---|
| **Follow** | | oui | `{nom}` |
| **Sub** et **Réabo** | oui | oui | `{nom}` `{mois}` |
| **Subs offerts** | oui | | `{nom}` `{nb}` |
| **Raid** | oui | oui | `{nom}` `{nb}` |
| **Points** | oui | | `{nom}` `{recompense}` |
| **Cadeau** | oui, les Kicks | oui | `{nom}` `{nb}` `{cadeau}` `{pieces}` |
| **J'aime** et **Partage** | | oui | `{nb}` ou `{nom}` |

Le **minimum** de l'alerte Cadeau évite d'être noyé sous les petits cadeaux. Ils comptent quand même dans les classements.

## Cadeaux et classements

Onglet **Blocs**, quand le format affiché ne suit pas Twitch :

| Bloc | Ce qu'il fait |
|---|---|
| **Spectateurs** | Combien de personnes regardent |
| **Top cadeaux** | Le classement des plus généreux, de 1 à 10 places |
| **Dernier cadeau** | Le dernier cadeau et qui l'a envoyé |
| **Cadeau souhaité** | Une barre pour un cadeau précis |
| **Bilan du live** | Les totaux du live |
| **Appel à l'action** | Des messages qui tournent |
| **Bocal à cadeaux** | Chaque cadeau reçu tombe dedans |
| **J'aime**, **Top j'aime**, **Pluie de cœurs** | Autre site seulement |
| **Combo de cadeaux**, **Arrivées** | Autre site seulement |

En vertical, dans **Dispositions**, les modèles **Complet**, **Cadeaux** et **Léger** placent tout d'un coup.

Dans un texte, tu peux écrire `{pieces}` `{dernier_cadeau}` `{top_cadeau}`, et sur un autre site `{jaime}` `{partages}` `{top_jaime}`.

**Subathon :** onglet **Dispositions**, **100 pièces** ajoute des minutes au compte à rebours tous les 100 Kicks ou pièces.

## Essayer sans être en live

**Faux live**, sous l'aperçu, simule 20 secondes de live. Rien n'est gardé, et un vrai live l'arrête aussitôt.

## Entre deux lives

Les totaux repartent de zéro à chaque nouveau live sur Kick. Sur un autre site, c'est après 6 heures sans live. Sinon : **Remettre le live à zéro**, dans l'onglet Blocs.
