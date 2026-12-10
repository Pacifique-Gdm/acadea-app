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
  if (isTextField(target)) marks.set(target, { before: target.value, typed: target.value });
}

function isTextField(field: TextField) {
  const label = `${field.getAttribute("aria-label") ?? ""} ${field.placeholder} ${field.closest("label")?.textContent ?? ""}`;
  return isTypedTextField({ tag: field.tagName, type: field.type, label });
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

/** Onglets gardés en mémoire actuellement affichés (Coordination, Super administrateur). */
let keptTabsShown = 0;
/** Un onglet gardé s'affiche ; rend la fonction à appeler quand il se cache. */
export function showKeptTab() {
  keptTabsShown += 1;
  return () => { keptTabsShown -= 1; };
}

/**
 * Changement d'onglet (9/12/2026) : vrai si du texte tapé sur la page visible serait perdu. Les tiroirs posent leur
 * propre question ; un onglet gardé en mémoire retrouve son texte au retour : pas de question.
 */
export function pageHasTypedText() {
  return keptTabsShown === 0 && Array.from(marks).some(([field, mark]) => field.isConnected && !field.readOnly
    && isUnsaved(mark, field.value) && field.getClientRects().length > 0 && !field.closest("[data-drawer-panel], [data-saisie-gardee]"));
}

/** Enregistrement réussi alors que le texte reste affiché : il n'est plus à protéger. `selector` limite à certains champs. */
export function typedTextSaved(selector = "*") {
  const scope = topDrawer();
  for (const [field, mark] of marks) if ((!scope || scope.contains(field)) && field.matches(selector)) mark.before = mark.typed;
}

// 9/12/2026 — boutons « Annuler » (et ceux marqués `data-perd-saisie`, comme « Effacer l'élève sélectionné ») :
// même question « Abandonner la saisie ? » que la croix, seulement si du texte tapé serait perdu.
const LIMITS = "form, [data-drawer-panel], [role=dialog], [role=alertdialog]";

/** Vrai pour un bouton qui efface une saisie : texte exact « Annuler », ou marqué `data-perd-saisie`. */
export function dropsInput(button: Element) {
  return button.hasAttribute("data-perd-saisie") || button.textContent?.trim() === "Annuler";
}

/**
 * Zone dont la saisie serait perdue. « Annuler » : le plus petit bloc autour du bouton qui contient un champ de texte
 * (une petite confirmation ne compte pas le formulaire qui l'entoure), sans sortir d'un formulaire, tiroir ou fenêtre.
 * Bouton marqué : tout le formulaire, tiroir ou fenêtre.
 */
export function inputZone(button: Element): Element | null {
  if (button.hasAttribute("data-perd-saisie")) return button.closest(LIMITS);
  for (let node = button.parentElement; node && node !== document.body; node = node.parentElement) {
    const fields = Array.from(node.querySelectorAll<TextField>("input, textarea"));
    if (fields.some(isTextField) || node.matches(LIMITS)) return node;
  }
  return null;
}

/** Vrai si cliquer sur ce bouton perdrait du texte tapé et pas enregistré. */
export function clickLosesTypedText(button: Element) {
  const zone = dropsInput(button) ? inputZone(button) : null;
  return Boolean(zone) && hasTypedText(zone);
}
