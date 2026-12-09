/** Noms français des champs que l'assistant peut citer, en plus des rubriques du document. */
const DOCUMENT_FIELDS: Record<string, string> = {
  date: "Date", documentDate: "Date", time: "Heure", documentTime: "Heure", endTime: "Heure de fin", schoolName: "Nom de l’école", academicYearName: "Année scolaire",
  documentContext: "Informations du document", proposedText: "Proposition", sections: "Rubriques", signatures: "Signatures", full_document: "Document complet",
};

/** Titre d'une information manquante ; vide pour un code sans nom français. */
export function aiFieldLabel(field: string, labels: Record<string, string>) {
  const key = field.trim().replace(/^.*\./, "");
  const known = labels[key] ?? (Object.hasOwn(DOCUMENT_FIELDS, key) ? DOCUMENT_FIELDS[key] : undefined);
  return known ?? (/^[a-z]+(?:[A-Z_][A-Za-z]*)*$/.test(key) ? "" : field.trim());
}

/** Remplace les codes de rubriques glissés dans une phrase de l'assistant. Les mots aussi français (« date », « conclusion ») ne changent pas. */
export function frenchAiText(text: string, labels: Record<string, string>) {
  const names = { ...DOCUMENT_FIELDS, ...labels };
  return text.replace(/(?:« ?|["“`[])?(?<![\p{L}\d])([a-z]+(?:[A-Z_][A-Za-z]*)*)(?![\p{L}\d])(?: ?»|["”`\]])?/gu, (written: string, word: string) => {
    const label = Object.hasOwn(names, word) ? names[word as keyof typeof names] : undefined;
    return !label || ["date", "sections", "signatures", "participants", "introduction", "justification", "conclusion"].includes(word) ? written : `« ${label} »`;
  });
}

export const aiSectionsAsText = (keys: string[], values: Record<string, string>, labels: Record<string, string>) => keys.map((key) => `${labels[key] ?? key} :\n${values[key] ?? ""}`).join("\n\n");
