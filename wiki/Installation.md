# Installation

[Retour au guide](README.md)

Les fichiers sont sur la page des [versions](https://github.com/Luvigamer/obs-overlays/releases/latest). Le logiciel doit rester ouvert pendant le live.

## Windows

1. Télécharge `Overlay-Twitch-Windows.exe` et lance-le.
2. Si Windows affiche « Windows a protégé votre ordinateur », clique sur **Informations complémentaires**, puis **Exécuter quand même**. Le logiciel n'est pas signé, car un certificat est payant.

Pour l'ouvrir avec le PC : icône **Application** en haut à droite, puis **Lancer avec Windows**.

**Smart App Control** peut bloquer complètement le logiciel. Dans ce cas, [télécharge le code](https://github.com/Luvigamer/obs-overlays/archive/refs/heads/main.zip), décompresse-le et lance `Overlay Twitch.bat` : mêmes fonctions, dans ton navigateur.

## Mac

1. Télécharge la version **Apple** (puce M1 ou plus récente) ou **Intel**, puis décompresse-la.
2. Ouvre **Overlay Twitch**. Au premier lancement, macOS le bloque : va dans **Réglages Système > Confidentialité et sécurité**, puis clique sur **Ouvrir quand même**.

Une fenêtre de terminal reste ouverte et les réglages s'affichent dans ton navigateur.

## Linux

Pour PC 64 bits (x64) :

```
tar xzf Overlay-Twitch-Linux.tar.gz
"./Overlay Twitch"
```

## Android

L'appli est une télécommande : il faut aussi le logiciel sur ton PC. Voir [Téléphone](Telephone.md).

## Mettre à jour

**Windows :** au démarrage, le logiciel regarde s'il y a une nouvelle version et te propose de l'installer. Clique sur **Oui** : il la télécharge, vérifie que c'est bien le fichier publié sur GitHub, puis se relance. Ça marche à partir de la version 2.6.0.

**Mac, Linux, ou version plus ancienne :** ferme le logiciel et remplace le fichier par le nouveau.

Tes réglages sont rangés ailleurs et restent en place.

## Où sont les réglages

| Version | Dossier |
|---|---|
| Windows | `%LOCALAPPDATA%\Overlay Twitch` |
| Mac | `~/Library/Application Support/Overlay Twitch` |
| Linux | `~/.config/overlay-twitch` |
| Depuis le code | `reglages.json`, à côté de `serveur.mjs` |

Ce dossier contient ta connexion Twitch : ne le partage pas. Pour partager ton overlay, utilise plutôt **Style > Exporter**, qui n'emporte pas tes comptes.

## Désinstaller

- **Windows :** icône **Application** en haut à droite, puis **Désinstaller**. Tes réglages et tes connexions sont supprimés, puis le dossier du programme s'ouvre pour que tu le mettes à la corbeille. Il reste seulement `Composants` dans le dossier ci-dessus : trois fichiers de Microsoft, sans rien de personnel, que tu peux effacer aussi.
- **Mac et Linux :** supprime le programme et le dossier ci-dessus.
