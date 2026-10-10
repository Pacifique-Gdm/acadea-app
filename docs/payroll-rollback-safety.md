# Artefact local de rollback de la paie

Cette branche locale est fondée sur le SHA Staging `9605b816fcfad6034243b1bd2fd42b3df424426f`. Elle n'est ni poussée ni déployée. Son unique modification exécutable est le verrou `PAYROLL_WRITES_SUSPENDED = true`, évalué dans la transaction de création de paie **après** la lecture d'idempotence et **avant** la première écriture. Les lectures de paie et les rejouements idempotents inchangés continuent de fonctionner. Les dépenses ordinaires restent gérées par `financialTransactions.js`, dont la protection existante interdit la modification et la suppression des dépenses liées à une paie.

## Activation éventuelle — autorisation distincte obligatoire

1. Constater l'incident, relever le SHA servi, les règles actives et les effets financiers observés. Ne jamais revenir à une version qui permet la mutation des dépenses liées à la paie.
2. Geler toute promotion concurrente. Vérifier que le commit de cette branche est descendant du SHA de base annoncé et relire son diff complet ; comparer aussi avec les correctifs intervenus depuis sa création.
3. Rejouer les tests rollback, financiers, API, Firestore et Storage ; compiler Staging et vérifier la limite de 12 fonctions Vercel. Une incompatibilité interdit l'activation.
4. Obtenir l'autorisation de déploiement Staging appropriée, déployer d'abord sur une Preview isolée, puis vérifier `/version.json`, les refus 409 pour nouvelles avances, primes et salaires, la lecture des historiques, les dépenses ordinaires et le refus de mutation des dépenses liées.
5. Ne déplacer l'alias qu'après validation et autorisation ; documenter le Deployment ID, le SHA et l'heure. Aucun déploiement Production n'est couvert par ce document.

## Retour au fonctionnement normal

Après correction de l'incident, repartir du dernier SHA Staging validé, vérifier les paiements/avances/audits/idempotency existants en lecture seule et tester sur fixtures isolées. Promouvoir par le processus normal, puis confirmer que les nouveaux paiements et les protections des dépenses liées fonctionnent. Ne jamais réexécuter manuellement un paiement dont la clé d'idempotence existe. Préserver les journaux et l'historique ; aucune suppression de paiement ni d'audit n'est autorisée par ce plan.

Limite : cet artefact suspend les écritures de paie dans le backend courant ; il ne restaure pas une ancienne interface. Son aptitude à servir de rollback face à un futur incident doit être revalidée contre l'état de la branche au moment de l'activation.
