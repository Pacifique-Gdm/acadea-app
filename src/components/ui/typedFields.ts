// Texte tapé et pas encore enregistré : la croix, Échap, l'appui à côté et le retour du téléphone demandent
// « Abandonner la saisie ? » avant de le perdre. Les listes, cases et dates ne comptent pas, ni les recherches et filtres.
type TextField = HTMLInputElement | HTMLTextAreaElement;

const TEXT_TYPES = new Set(["text", "email", "tel", "number", "password", "url"]);
const SEARCH_WORDS = /recherch|filtr|trouver|matricule(,| ou) classe|prénom ou matricule|arriérés [≥<]/i;

/** `before` : valeur à l'entrée dans le champ ou au dernier enregistrement. `typed` : dernière valeur tapée. */
export type TypedMark = { before: string; typed: string };
const marks = new Map<TextField, TypedMark>();

type FieldLook = { tag: string; type?: string; label: string };
export function isTypedTextField({ tag, type = "text", label }: FieldLook) {
  if (tag !== "TEXTAREA" && !(tag === "INPUT" && TEXT_TYPES.has(type))) return false;
  return !SEARCH_WORDS.test(label);
}

/** Faux si l'application a elle-même changé le champ depuis (formulaire vidé ou rechargé après un enregistrement). */
export function isUnsaved(mark: TypedMark, value: string) {
  return value === mark.typed && value !== mark.before;
}

/** Entrée dans un champ : retient sa valeur, sauf si un texte tapé y attend déjà. */
export function rememberField(target: EventTarget | null) {
  for (const field of marks.keys()) if (!field.isConnected) marks.delete(field);
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
  const known = marks.get(target);
  if (known) {
    if (!isUnsaved(known, target.value)) marks.set(target, { before: target.value, typed: target.value });
    return;
  }
  const label = `${target.getAttribute("aria-label") ?? ""} ${target.placeholder} ${target.closest("label")?.textContent ?? ""}`;
  if (isTypedTextField({ tag: target.tagName, type: target.type, label })) marks.set(target, { before: target.value, typed: target.value });
}

/** Frappe : la valeur est relue juste après, une fois mise en forme par l'écran (montants, majuscules). */
export function noteTyping(target: EventTarget | null) {
  const mark = marks.get(target as TextField);
  if (mark) window.setTimeout(() => { mark.typed = (target as TextField).value; }, 0);
}

/** Sortie du champ : certains champs remettent le texte en forme à ce moment-là. */
export function noteLeaving(target: EventTarget | null) {
  const mark = marks.get(target as TextField);
  if (mark && isUnsaved(mark, (target as TextField).value)) noteTyping(target);
}

function topDrawer() {
  return Array.from(document.querySelectorAll("[data-drawer-panel]")).filter((panel) => panel.getClientRects().length > 0).at(-1) ?? null;
}

/**
 * Vrai si du texte tapé dans `scope` n'est pas enregistré. Sans `scope` : le tiroir du dessus, sinon la page visible.
 * Dans un tiroir, un champ caché par un onglet intérieur compte aussi : fermer le tiroir le perdrait.
 */
export function hasTypedText(scope: Element | null = topDrawer()) {
  return Array.from(marks).some(([field, mark]) => field.isConnected && !field.readOnly && isUnsaved(mark, field.value)
    && (scope ? scope.contains(field) : field.getClientRects().length > 0) && !field.closest("[data-saisie-gardee]"));
}

/** Enregistrement réussi alors que le texte reste affiché : il n'est plus à protéger. `selector` limite à certains champs. */
export function typedTextSaved(selector = "*") {
  const scope = topDrawer();
  for (const [field, mark] of marks) if ((!scope || scope.contains(field)) && field.matches(selector)) mark.before = mark.typed;
}
