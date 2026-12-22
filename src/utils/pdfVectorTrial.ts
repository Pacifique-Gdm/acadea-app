// Petit module à part : lu à la connexion (services/auth.ts) sans charger le moteur PDF.
/**
 * Réglage d'essai des PDF d'argent (décision de la session mère, 22/12/2026) : SITE D'ESSAI SEULEMENT.
 * Actif seulement si la construction est celle du site d'essai (VITE_APP_ENV staging ET projet acadea-staging)
 * ET si le compte porte la marque « acadeaPdfVraiTexteEssai » (posée uniquement par l'outil d'administration
 * sur les comptes fictifs des recettes). Jamais activable par une adresse, le stockage du navigateur ou un bouton.
 * En production, la condition vaut « faux » à la construction : le bloc et le nom de la marque disparaissent
 * du programme (vérifié par scripts/verifyPdfTrialAbsent.cjs après chaque construction de production).
 */
let pdfTrialAccount = false;

/** Vrai seulement sur le site d'essai, pour un compte fictif marqué par l'outil d'administration. */
export function pdfVectorTrialAccount() {
  return pdfTrialAccount;
}

/** Lit la marque d'essai dans les droits du compte connecté (appelé à chaque connexion et déconnexion). */
export function applyPdfVectorTrialClaims(claims: Record<string, unknown> | null | undefined) {
  pdfTrialAccount = false;
  if (import.meta.env.VITE_APP_ENV === "staging" && import.meta.env.VITE_FIREBASE_PROJECT_ID === "acadea-staging") {
    pdfTrialAccount = claims?.acadeaPdfVraiTexteEssai === true;
  }
}
