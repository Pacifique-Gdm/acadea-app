// Décision de Pacifique (18/12/2026) : le numéro à taper sur le terminal de présence (empreintes) est
// le matricule Acadéa sans tirets ni espaces : PER-000006 → PER000006, ACD-27-0162 → ACD270162.

/** Numéro pour le terminal : le matricule sans tirets ni espaces, en majuscules. Vide si pas de matricule. */
export function terminalNumber(matricule?: string | null) {
  return String(matricule ?? "").replace(/[\s\-‐-―]/g, "").toUpperCase();
}

/** Vrai si la recherche ressemble au matricule, avec ou sans tirets (« per-000006 », « PER000006 », « 000006 »). */
export function matriculeMatches(search: string, matricule?: string | null) {
  const wanted = terminalNumber(search);
  const own = terminalNumber(matricule);
  return Boolean(wanted && own && own.includes(wanted));
}

/** Texte de recherche sans accents ni majuscules. */
export function searchText(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/** « ACD-27-0162 » → « ACD270162 » : le terminal refuse les tirets (décision de Pacifique du 18/12/2026). */
export function terminalNumberOf(matricule?: string | null) {
  return typeof matricule === "string" ? matricule.replace(/-/g, "").trim().toUpperCase() : "";
}
