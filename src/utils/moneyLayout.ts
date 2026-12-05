/** Esthétique, point 3 : présentation des montants, sans jamais toucher leur valeur
 * ni leur texte. Repère à l'écran les cellules et petits éléments qui contiennent
 * SEULEMENT un montant (« $1 234,50 », « 16 670,00 FC », « −$16,67 », « 1 234,00 »)
 * et leur pose des marques lues par styles.css :
 * - `data-money` (cellule de tableau) : alignée à droite, chiffres de même largeur, jamais coupée ;
 * - `data-money-col` (en-tête d'une colonne de montants) : aligné à droite aussi ;
 * - `data-money-total` (ligne « Total… » ou pied de tableau) : montants en gras, trait au-dessus ;
 * - `data-money-inline` (montant seul dans une carte, un texte) : jamais coupé.
 * Les milliers restent séparés par l'espace fine insécable du format français. */

// Les espaces (insécables comprises) sont d'abord ramenées à une espace simple par isMoneyText.
const MONEY_TEXT = /^[−-]? ?(?:\$ ?)?\d{1,3}(?: \d{3})*,\d{2}(?: ?(?:FC|CDF|USD|\$))?$/;

/** Vrai si le texte est un montant seul (avec ou sans devise), rien d'autre. */
export function isMoneyText(text: string | null | undefined): boolean {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  return value.length > 0 && value.length <= 32 && MONEY_TEXT.test(value);
}

/** Vrai pour une ligne de total : pied de tableau, ou première cellule qui commence par « Total ». */
export function isTotalRow(row: HTMLTableRowElement): boolean {
  if (row.parentElement?.tagName === "TFOOT") return true;
  const first = row.cells[0]?.textContent?.trim() ?? "";
  return /^(sous-)?total\b/i.test(first);
}

function mark(element: Element, name: string, on: boolean) {
  if (on) { if (!element.hasAttribute(name)) element.setAttribute(name, ""); }
  else if (element.hasAttribute(name)) element.removeAttribute(name);
}

function layoutTable(table: HTMLTableElement) {
  const moneyColumns = new Set<number>();
  for (const row of Array.from(table.rows)) {
    const inHead = row.parentElement?.tagName === "THEAD";
    let index = 0;
    for (const cell of Array.from(row.cells)) {
      if (!inHead && cell.tagName === "TD") {
        const money = isMoneyText(cell.textContent);
        mark(cell, "data-money", money);
        if (money) moneyColumns.add(index);
      }
      index += cell.colSpan || 1;
    }
    if (!inHead) mark(row, "data-money-total", isTotalRow(row));
  }
  for (const row of Array.from(table.tHead?.rows ?? [])) {
    let index = 0;
    for (const cell of Array.from(row.cells)) {
      mark(cell, "data-money-col", (cell.colSpan || 1) === 1 && moneyColumns.has(index));
      index += cell.colSpan || 1;
    }
  }
}

const INLINE_SELECTOR = "p, span, strong, b, dd, li";

/** Pose les marques dans `root` (tableaux et petits éléments). Sans effet sur le texte. */
export function applyMoneyLayout(root: ParentNode) {
  root.querySelectorAll("table").forEach((table) => layoutTable(table as HTMLTableElement));
  root.querySelectorAll(INLINE_SELECTOR).forEach((element) => {
    if (element.closest("td, th")) return;
    mark(element, "data-money-inline", element.childElementCount === 0 && isMoneyText(element.textContent));
  });
}

/** Suit les changements de l'écran (regroupés, au plus une fois par image) et repose les marques. */
export function startMoneyLayout(root: HTMLElement = document.body): () => void {
  if (typeof MutationObserver === "undefined") return () => undefined;
  let frame = 0;
  const run = () => { frame = 0; observer.disconnect(); applyMoneyLayout(root); observer.observe(root, options); };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(run); };
  const options: MutationObserverInit = { childList: true, subtree: true, characterData: true };
  const observer = new MutationObserver(schedule);
  observer.observe(root, options);
  schedule();
  return () => { observer.disconnect(); if (frame) cancelAnimationFrame(frame); };
}
