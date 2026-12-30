# OBS et TikTok Studio

[Retour au guide](README.md)

Il y a un lien par format. Tu les trouves dans l'onglet **OBS**, et ils ne changent jamais.

| Format | Taille | Lien |
|---|---|---|
| Horizontal | 1920 × 1080 | `http://localhost:17171/?overlay=1` |
| Vertical | 1080 × 1920 | `http://localhost:17171/?overlay=1&vertical=1` |

## Dans OBS

1. Ajoute une source **Navigateur** et colle le lien horizontal.
2. Mets la largeur à 1920 et la hauteur à 1080.
3. Place la source tout en haut de la liste.

Une seule source suffit : alertes, chat, musique et dispositions passent tous par elle.

## Dans TikTok Studio

1. Sur une scène verticale, ajoute une source **Lien** et colle le lien vertical.
2. Étire-la sur tout l'écran et place-la au-dessus des autres.

Si TikTok Studio refuse l'adresse, remplace `localhost` par `127.0.0.1`.

Ce lien affiche tes blocs. Le logiciel n'a pas de connexion à TikTok : pour que les blocs suivent ton live TikTok, il faut [un outil à part](Kick-et-autres-sites.md#autre-site).

## Les deux en même temps

Les deux liens marchent ensemble. Chaque format garde sa propre disposition : choisis **Horizontal** ou **Vertical** au-dessus de l'aperçu, puis place les blocs. **Dispositions > Copier l'autre format** reprend la disposition de l'autre.

## Vérifier

Le bouton en haut à droite indique **OBS à jour en direct** quand l'overlay est ouvert quelque part. Le **lien de test** (onglet OBS) montre les zones et l'état des connexions, puis lance une démo. Remets ensuite le lien normal.
