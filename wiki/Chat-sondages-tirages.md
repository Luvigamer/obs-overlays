# Chat, sondages et tirages

[Retour au guide](README.md)

## Le chat

- **Taille du texte**.
- **Disparition** : efface un message après quelques secondes. 0 : les messages restent.
- **Emotes** 7TV, BetterTTV et FrankerFaceZ.
- **Rôles** : modo, VIP, sub.
- **Filtres** : masquer les `!commandes`, les liens, certains mots ou certains bots.

Un message supprimé par un modo disparaît aussi de l'overlay.

## Sondage

Dans **Blocs** > **Sondage et tirage**, écris la question puis 2 à 5 choix, séparés par `|` :

```
Quel jeu ce soir ? | Minecraft | Roblox
```

Les viewers votent en tapant 1, 2, 3… Le sondage dure 2 minutes.

## Tirage au sort

1. Écris le lot et clique sur **Ouvrir**.
2. Les viewers tapent `!participer`.
3. Clique sur **Tirer au sort**.

Le tirage s'affiche à la place du sondage.

## Toutes les commandes

Les principales sont aussi rappelées dans **Blocs** > **Chat**.

| Commande | Effet | Qui |
|---|---|---|
| `!sondage Question \| A \| B` | Lance un sondage | Toi et tes modos |
| `!finsondage` | Termine le sondage | Toi et tes modos |
| `!cadeau Lot` | Ouvre un tirage au sort | Toi et tes modos |
| `!tirage` | Choisit un gagnant | Toi et tes modos |
| `!participer` | S'inscrit au tirage | Tout le monde |
| `!rebours 10` | Compte à rebours en minutes, 0 pour arrêter | Toi et tes modos |
| `!so pseudo` | Présente un autre streamer | Toi et tes modos |
| `!mort`, `!mort -1`, `!mort =0` | Change un [compteur](Blocs-et-style.md#compteur) (nom au choix) | Toi et tes modos |
