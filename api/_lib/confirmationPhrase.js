/** Phrases de confirmation à taper (décision de Pacifique, 5/12/2026) :
 * elles s'affichent AVEC accents (« SUPPRIMER ÉCOLE »), mais l'écran ET le serveur
 * acceptent aussi la même phrase tapée sans accents (« SUPPRIMER ECOLE »).
 * Personne n'est bloqué faute de trouver le É sur son clavier.
 * Seuls les accents sont tolérés : majuscules et espaces restent exigés comme avant,
 * et toute autre phrase reste refusée. Une seule fonction, partagée par l'écran et le serveur. */

/** Forme comparée : la phrase sans ses accents (« É » devient « E »), rien d'autre ne change. */
export function normalizeConfirmationPhrase(value) {
  return String(value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").normalize("NFC");
}

/** Vrai si la phrase tapée est la phrase attendue, avec ou sans accents. Jamais vrai pour une phrase vide. */
export function confirmationMatches(typed, expected) {
  if (typeof typed !== "string" || typeof expected !== "string" || expected.length === 0) return false;
  return normalizeConfirmationPhrase(typed) === normalizeConfirmationPhrase(expected);
}
