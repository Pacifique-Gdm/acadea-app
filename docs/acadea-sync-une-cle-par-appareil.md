# Acadéa Sync : une clé par appareil (22/12/2026)

Texte pour la personne qui s'occupe d'Acadéa Sync.

## Ce qui change côté Acadéa

- Chaque appareil qui envoie les passages d'un terminal (le PC de l'école, un téléphone…) peut avoir **sa propre clé**.
- La clé que le PC utilise déjà **reste valable**. Dans Acadéa, elle s'appelle maintenant l'appareil « PC ». Il ne faut **pas** la retaper.
- Le Super admin crée la clé d'un nouvel appareil en lui donnant un nom (par exemple « Téléphone »). La clé s'affiche **une seule fois**.
- Le Super admin voit le dernier envoi reçu de chaque appareil et peut annuler la clé d'un seul appareil : les autres continuent d'envoyer.

## Ce que Sync doit changer

1. **Rien pour le PC.** Il garde sa clé et envoie comme avant.
2. **Sur chaque autre appareil** (téléphone, deuxième ordinateur), Sync doit pouvoir enregistrer **sa propre clé**, collée une fois par le Super admin. Ne jamais copier la clé du PC sur un autre appareil.
3. **L'envoi ne change pas :** la même adresse, l'en-tête `x-acadea-terminal-key` avec la clé de **cet** appareil, et le même contenu `{ terminalSerial, passages }`.
4. **Si la réponse est 401 (« Clé du terminal refusée »)**, la clé de cet appareil a été annulée ou remplacée. Sync doit :
   - arrêter d'envoyer depuis cet appareil ;
   - garder les passages en attente, sans les effacer ;
   - afficher « Clé refusée : demandez une nouvelle clé au Super admin ».
5. **Deux appareils peuvent envoyer les mêmes passages.** Acadéa n'en garde qu'un seul : la règle anti-doublon ne change pas. Un passage déjà reçu est confirmé comme avant, et Sync peut le retirer de sa file.

## Ce qui ne change pas

- Les passages déjà reçus ne sont pas touchés.
- Aucune empreinte, photo ou nom n'est envoyé ; tout autre champ fait toujours refuser l'envoi entier.
- Le serveur ne garde que l'empreinte numérique (sha256) de chaque clé, jamais la clé elle-même.
