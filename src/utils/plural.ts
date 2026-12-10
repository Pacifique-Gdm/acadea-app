// Petit lot 2 (10/12/2026) : plus de « (s) » à l'écran, dans les PDF ni dans les exports.
// 0 et 1 restent au singulier (« 0 élève », « 1 jour »), 2 et plus au pluriel (« 3 jours »).

/** Vrai à partir de 2 (règle française : 0 et 1 au singulier). */
export function isPluralCount(count: number | string | null | undefined) {
  const value = Math.abs(Number(count));
  return Number.isFinite(value) && value >= 2;
}

/** Le mot au singulier ou au pluriel selon le nombre (pluriel par défaut : singulier + « s »). */
export function plural(count: number | string | null | undefined, singular: string, pluralForm = `${singular}s`) {
  return isPluralCount(count) ? pluralForm : singular;
}

/** « 1 jour », « 3 jours » ; `shown` remplace le nombre affiché (ex. nombre déjà mis en forme). */
export function countLabel(count: number, singular: string, pluralForm?: string, shown: string | number = count) {
  return `${shown} ${plural(count, singular, pluralForm)}`;
}
