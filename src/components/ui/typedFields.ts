// Texte tapé et pas encore enregistré : sert seulement au retour du téléphone, pour ne rien perdre sans question.
// Les listes, cases et dates ne comptent pas, ni les champs de recherche ou de filtre.
type TextField = HTMLInputElement | HTMLTextAreaElement;

const TEXT_TYPES = new Set(["text", "email", "tel", "number", "password", "url"]);
const SEARCH_WORDS = /recherch|filtr|trouver/i;
const before = new Map<TextField, string>();

type FieldLook = { tag: string; type?: string; label: string };
export function isTypedTextField({ tag, type = "text", label }: FieldLook) {
  if (tag !== "TEXTAREA" && !(tag === "INPUT" && TEXT_TYPES.has(type))) return false;
  return !SEARCH_WORDS.test(label);
}

/** Retient la valeur d'un champ quand la personne y entre. */
export function rememberField(target: EventTarget | null) {
  for (const field of before.keys()) if (!field.isConnected) before.delete(field);
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) || before.has(target)) return;
  const label = `${target.getAttribute("aria-label") ?? ""} ${target.placeholder} ${target.closest("label")?.textContent ?? ""}`;
  if (isTypedTextField({ tag: target.tagName, type: target.type, label })) before.set(target, target.value);
}

/** Vrai si un champ visible de `scope` (ou de la page) contient du texte changé depuis l'entrée dans ce champ. */
export function hasTypedText(scope?: Element | null) {
  return Array.from(before).some(([field, value]) => field.isConnected && (!scope || scope.contains(field))
    && field.getClientRects().length > 0 && field.value !== value && !field.readOnly);
}
