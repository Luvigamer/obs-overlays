# Téléphone

[Retour au guide](README.md)

L'appli Android est une télécommande pour l'overlay. Il faut Android 8 ou plus récent, et le même Wi-Fi que le PC. Il n'y a pas de version iPhone.

## Installer l'appli

1. Sur le téléphone, télécharge [Overlay-Twitch-Android.apk](https://github.com/Luvigamer/obs-overlays/releases/latest/download/Overlay-Twitch-Android.apk) et ouvre-le.
2. Android demande d'autoriser l'installation, car l'appli ne vient pas du Play Store.

## Relier le téléphone au PC

<img src="../docs/telephone.png" width="340" alt="L'onglet Contrôle, avec un QR code et un code d'association">

1. Sur le PC, onglet **Contrôle**, active **Autoriser mes téléphones**. Si Windows demande l'autorisation, clique sur **Autoriser**.
2. Clique sur **Associer un téléphone**.
3. Dans l'appli, touche **Scanner le QR code** et vise l'écran du PC. Tu peux aussi taper le code.

Le code marche une seule fois, pendant 2 minutes. Ne le montre pas en live, le QR code non plus.

L'appli trouve le PC toute seule. Sinon, tape l'adresse affichée dans l'onglet Contrôle.

## Ce que tu peux faire

| Groupe | Raccourcis |
|---|---|
| **Dispositions** | Les onglets que tu as créés sur le PC |
| **Afficher ou masquer** | Alertes, son, chat, musique, objectif, sondage, en horizontal ou en vertical |
| **Actions** | Vider le chat, sondage, tirage au sort, compte à rebours |
| **Compteurs** | Ajouter, retirer ou remettre à zéro |
| **Tester une alerte** | Chaque type d'alerte |

## Changer les raccourcis

Touche **Modifier** :

- touche un raccourci pour le renommer, changer son contenu, le supprimer ou le mettre sur l'écran d'accueil ;
- appuie longtemps pour le déplacer.

Pour un sondage, un tirage ou un compte à rebours, enregistre le contenu à l'avance, ou laisse vide pour l'écrire à chaque appui.

## Mettre à jour l'appli

À l'ouverture, l'appli regarde s'il y a une nouvelle version et te demande si tu veux l'installer. La première fois, Android demande d'autoriser Overlay Twitch à installer des applis. Ensuite, rouvre l'appli : tes raccourcis et ton PC sont gardés.

Tu peux aussi chercher toi-même : **Modifier**, puis **Chercher une mise à jour**. La version 1.0 ne sait pas encore le faire : installe la suivante à la main, par-dessus.

## Sécurité

- Rien n'écoute sur le Wi-Fi tant que tu n'as pas coché la case, et seules les adresses du réseau local sont acceptées.
- La liaison est chiffrée et passe directement du téléphone au PC.
- La caméra ne sert qu'au QR code. Aucune image n'est gardée ni envoyée.
- Une mise à jour n'est acceptée que si elle a la même signature que l'appli installée.
- Un téléphone ne voit jamais tes comptes ni tes fichiers.
- Si le téléphone a un code ou une empreinte, il doit avoir été déverrouillé depuis moins d'une heure.
- **Téléphone perdu ?** Clique sur **Retirer** dans l'onglet Contrôle : il est coupé tout de suite.

Tu peux associer 10 téléphones au maximum.
