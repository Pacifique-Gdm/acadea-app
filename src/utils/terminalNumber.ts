/** « ACD-27-0162 » → « ACD270162 » : le terminal refuse les tirets (décision de Pacifique du 18/12/2026). */
export function terminalNumberOf(matricule?: string | null) {
  return typeof matricule === "string" ? matricule.replace(/-/g, "").trim().toUpperCase() : "";
}
