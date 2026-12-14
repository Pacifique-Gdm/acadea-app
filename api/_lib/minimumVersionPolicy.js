/**
 * INTERRUPTEUR — version minimum pour enregistrer de l'argent.
 * `enforced: false` : ÉTEINT, rien n'est refusé. Ne passer à `true` qu'avec l'accord de Pacifique.
 * `minimum` : première version qui envoie son numéro (en-tête X-Acadea-Version).
 */
export const MINIMUM_VERSION_POLICY = Object.freeze({ enforced: false, minimum: "1.74.5" });
