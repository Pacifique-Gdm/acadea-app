/** Dernière preuve qu'Internet marche : Google (connexion) ou le site d'Acadéa a répondu. Aucun appel en plus, aucune
 * donnée envoyée : on note seulement des réponses déjà reçues. Gardé en mémoire, jamais enregistré. */
const FRESH_MS = 2 * 60 * 1000;
let seenAt = Number.NEGATIVE_INFINITY;

export function noteInternetWorks(now = Date.now()) { seenAt = now; }
export function forgetInternetWitness() { seenAt = Number.NEGATIVE_INFINITY; }
export function internetSeenRecently(now = Date.now()) { return now - seenAt < FRESH_MS; }
