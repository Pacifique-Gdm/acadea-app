/** Lot Accueil (5/12/2026) : nom du fichier PDF de l'Accueil, « Accueil – [école] – [jj-mm-aaaa].pdf ».
 * Les caractères refusés dans un nom de fichier (\ / : * ? " < > |) sont remplacés par une espace. */
export function accueilPdfFilename(name: string, date: Date = new Date()) {
  const visible = [...name].map((char) => (char.charCodeAt(0) < 32 ? " " : char)).join("");
  const safeName = visible.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "École";
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `Accueil – ${safeName} – ${day}-${month}-${date.getFullYear()}.pdf`;
}
