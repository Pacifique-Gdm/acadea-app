// Petit lot 10/12/2026 : plus de date brute « 2026-10-12 » à l'écran ni dans les PDF.
// « 2026-10-12 » (ou « 2026-10-12T08:00… ») devient « 12 octobre 2026 » ; le 1er du mois s'écrit « 1er ».
// Tout autre texte (vide, « — », date déjà écrite) reste tel quel.
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export function frenchLongDate(value: string | undefined | null): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(value?.trim() ?? "");
  if (!match) return value ?? "";
  const day = Number(match[3]);
  const month = MONTHS[Number(match[2]) - 1];
  if (!month || day < 1 || day > 31) return value ?? "";
  return `${day === 1 ? "1er" : day} ${month} ${match[1]}`;
}
