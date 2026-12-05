/** Phrases de confirmation à taper (décision de Pacifique, 5/12/2026) :
 * elles s'affichent AVEC accents (« SUPPRIMER ÉCOLE »), mais l'écran ET le serveur
 * acceptent aussi la même phrase tapée sans accents (« SUPPRIMER ECOLE »).
 * Personne n'est bloqué faute de trouver le É sur son clavier.
 * Seuls les accents sont tolérés : majuscules et espaces restent exigés comme avant,
 * et toute autre phrase reste refusée. Une seule fonction, partagée par l'écran et le serveur. */

// Signes d'accent (U+0300 à U+036F) une fois les lettres décomposées. L'expression est construite
// avec des codes de caractères pour que le code envoyé au navigateur reste en caractères simples :
// il marche même si une page le lit sans connaître son encodage.
const ACCENT_MARKS = new RegExp(`[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}]`, "g");

/** Forme comparée : la phrase sans ses accents (« É » devient « E »), rien d'autre ne change. */
export function normalizeConfirmationPhrase(value) {
  return String(value ?? "").normalize("NFD").replace(ACCENT_MARKS, "").normalize("NFC");
}

/** Vrai si la phrase tapée est la phrase attendue, avec ou sans accents. Jamais vrai pour une phrase vide. */
export function confirmationMatches(typed, expected) {
  if (typeof typed !== "string" || typeof expected !== "string" || expected.length === 0) return false;
  return normalizeConfirmationPhrase(typed) === normalizeConfirmationPhrase(expected);
}
