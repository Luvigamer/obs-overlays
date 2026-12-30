# Contrôle à distance

[Retour au guide](README.md)

Une personne de confiance peut piloter ton overlay depuis son PC, sur le même réseau ou par internet. Ça marche aussi avec ton deuxième PC. Vous avez tous les deux besoin d'Overlay Twitch, rien d'autre.

<img src="../docs/distance.png" width="340" alt="La page Autre PC de l'onglet Contrôle">

## Laisser quelqu'un piloter ton overlay

1. Onglet **Contrôle**, puis **Autre PC**. Choisis **Le même réseau** ou **Internet**, puis coche **Autoriser un autre PC**. Si Windows demande l'autorisation, clique sur **Autoriser**.
2. Par internet, le logiciel demande à ta box d'ouvrir le port 17173. Si elle ne le fait pas, suis « La box n'a pas ouvert le port » plus bas. Sur le même réseau, la box n'est pas touchée et rien n'est ouvert sur internet.
3. Clique sur **Créer une invitation**, puis **Copier l'invitation**, et envoie-la en privé.
4. Quand la personne se relie, son nom apparaît : clique sur **Accepter**.

L'accès se coupe quand tu fermes le logiciel ou que tu décoches la case. À la prochaine ouverture, coche la case à nouveau : les personnes déjà acceptées se relient toutes seules. **Retirer** enlève l'accès pour de bon.

## Piloter l'overlay de quelqu'un

Onglet **Contrôle**, **Autre PC**, partie **Contrôler quelqu'un** : écris ton nom, colle l'invitation, clique sur **Se relier**, puis attends d'être accepté.

Tu peux changer de disposition, afficher ou masquer des blocs, lancer un sondage ou un tirage, vider le chat et tester une alerte. Rien d'autre.

## La box n'a pas ouvert le port

Dans les réglages de ta box, cherche **Redirection de port** (ou NAT). Ajoute une règle : port **17173**, **TCP**, vers ton PC. Écris ensuite l'adresse internet de ta box dans **Adresse**.

Certains fournisseurs partagent une adresse entre plusieurs clients. Personne ne peut alors se relier chez toi : demande-leur une adresse à toi (« IPv4 dédiée »).

## Sécurité

- Le port est fermé par défaut et à chaque arrêt du logiciel.
- La liaison est chiffrée et directe, sans serveur entre vous. L'invitation contient l'empreinte de ton PC : personne ne peut se faire passer pour lui.
- Une invitation marche une seule fois, pendant 10 minutes, et ne suffit pas : tu dois encore accepter la personne.
- Chaque PC accepté a ensuite sa propre clé, qui ne quitte jamais cette machine.
- La personne ne voit jamais tes comptes, ton chat, ni tes fichiers. Le logiciel refuse tout ce qui n'est pas dans la liste ci-dessus.
- Elle connaît ton adresse internet : n'invite que quelqu'un en qui tu as confiance.

Tu peux accepter 5 personnes au maximum.
