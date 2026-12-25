# Musique

[Retour au guide](README.md)

## Choisir la source

| Source | Pour | À faire |
|---|---|---|
| **Ce PC** | Windows : Spotify, Deezer, YouTube, VLC… | Rien |
| **Spotify** | Mac, Linux, ou musique jouée ailleurs que sur le PC | Créer une application Spotify |
| **Last.fm** | Deezer, Apple Music et les autres, sur tout système | Compte et clé Last.fm |
| **Plugin Tuna** | Si tu l'utilises déjà dans OBS | Activer son serveur web |

Avec **Ce PC**, le logiciel lit ce que Windows affiche dans ses commandes de lecture. Si plusieurs logiciels jouent, choisis lequel dans **Logiciel**.

### Spotify

1. Sur [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard), crée une application avec **Web API** coché.
2. **URL de redirection** : colle celle affichée dans l'onglet Musique.
3. Dans **User Management**, ajoute le compte Spotify que tu écoutes, sinon Spotify répond « accès refusé ».
4. Copie l'ID client dans l'onglet Musique, puis connecte-toi.

### Last.fm

1. Crée un compte sur [last.fm](https://www.last.fm), puis une [clé d'API](https://www.last.fm/api/account/create) gratuite.
2. Relie ton lecteur à Last.fm, avec l'application Last.fm Scrobbler ou l'extension Web Scrobbler.
3. Copie ton pseudo et la clé dans l'onglet Musique.

Cette source n'a pas de barre de progression, et un petit délai est normal.

### Tuna

Dans Tuna, active le serveur web local sur le port 1608 et choisis ta source.

## Présentation

- **Carte**, **Vinyle**, **Fine** ou **Texte seul**.
- **Masquer après** : affiche le morceau quelques secondes à chaque changement. 0 : toujours affiché.
- **Couleur de la pochette** : la carte prend la couleur de l'album.
