// Petit lot 1.53.5 (« Répartition des frais lisible ») : hiérarchie claire, une barre toujours en bas du drawer,
// lignes colorées au clic. Affichage seul : aucun montant ne change.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { markedRowKey, toggleMarkedRow } from "./allocationRowMark";
import { StickyScrollGroup, StickyScrollTable, syncGroupScroll } from "./StickyScrollTable";

const drawer = readFileSync(new URL("./FeeAllocationDrawer.tsx", import.meta.url), "utf8");
const sticky = readFileSync(new URL("./StickyScrollTable.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

/** Petit faux DOM : une ligne <tr> et ses cellules, avec `closest` comme dans le navigateur. */
type Fake = { tag: string; attrs: Record<string, string>; parent: Fake | null; children: Fake[] };
const node = (tag: string, attrs: Record<string, string> = {}, parent: Fake | null = null): Fake => {
  const made: Fake = { tag, attrs, parent, children: [] }; parent?.children.push(made); return made;
};
const matches = (el: Fake, selector: string) => selector.split(",").map((s) => s.trim()).includes(el.tag);
const cache = new WeakMap<Fake, NonNullable<Parameters<typeof markedRowKey>[0]>>();
const wrap = (el: Fake | null): Parameters<typeof markedRowKey>[0] => {
  if (!el) return null;
  const known = cache.get(el); if (known) return known;
  const made = {
    closest: (selector: string) => { let at: Fake | null = el; while (at && !matches(at, selector)) at = at.parent; return wrap(at); },
    getAttribute: (name: string) => el.attrs[name] ?? null,
    querySelector: (selector: string) => { const find = (from: Fake): Fake | null => { for (const child of from.children) { if (matches(child, selector)) return child; const deep = find(child); if (deep) return deep; } return null; }; return wrap(find(el)); },
  };
  cache.set(el, made); return made;
};

describe("Répartition des frais 1.53.5", () => {
  it("hiérarchie : rubrique en gras sur fond coloré ; sous-rubrique en retrait ; sous-sous-rubrique plus en retrait, fond plus léger", () => {
    expect(drawer).toContain('data-rubric-row data-row-key={row.key}');
    expect(drawer).toContain('className="bg-indigo-100/70 font-semibold"');
    expect(drawer).toContain('${sub.level === 3 ? "bg-slate-50/60 text-[11px] [&>td:nth-child(2)]:hidden" : "bg-indigo-50/50 text-xs"}');
    expect(drawer).toContain('<td className="border-b p-2 pl-6"><TreeArrowName text="↳" />');
    expect(drawer).toContain('pl-10"><TreeArrowName text="↳↳" />');
  });

  it("une seule barre pour tous les tableaux, placée à la fin du drawer et toujours visible (plus de « invisible »)", () => {
    expect(drawer).toContain("projection.rows.length > 0 && <StickyScrollGroup>{(staffView ?");
    expect(drawer).toContain("</section>)}</StickyScrollGroup>}");
    const bar = sticky.slice(sticky.indexOf("function GroupScrollBar"), sticky.indexOf("function SingleStickyScrollTable"));
    expect(bar).toContain('className="sticky bottom-0 z-10 -mx-1 bg-white/95');
    expect(bar).not.toContain("invisible");
    expect(bar).toContain('role="scrollbar"');
    expect(bar).toContain("touch-none");
    const html = renderToStaticMarkup(createElement(StickyScrollGroup, null, createElement(StickyScrollTable, null, createElement("table"))));
    expect(html).toContain("data-scroll-table");
    expect(html).not.toContain("data-docked");
  });

  it("la barre fait glisser tous les tableaux à la même position, sans dépasser la fin de chacun", () => {
    const boxes = [{ scrollLeft: 0, scrollWidth: 1000, clientWidth: 300 }, { scrollLeft: 0, scrollWidth: 800, clientWidth: 300 }, { scrollLeft: 0, scrollWidth: 300, clientWidth: 300 }];
    syncGroupScroll(boxes, 600);
    expect(boxes.map((b) => b.scrollLeft)).toEqual([600, 500, 0]);
    syncGroupScroll(boxes, -20);
    expect(boxes.map((b) => b.scrollLeft)).toEqual([0, 0, 0]);
  });

  it("clic sur un montant : la ligne se colore ; nouveau clic : la couleur part ; plusieurs lignes possibles", () => {
    let marked: ReadonlySet<string> = new Set();
    marked = toggleMarkedRow(marked, "a"); marked = toggleMarkedRow(marked, "b");
    expect([...marked]).toEqual(["a", "b"]);
    marked = toggleMarkedRow(marked, "a");
    expect([...marked]).toEqual(["b"]);
    expect(drawer).toContain('setMarkedRows((current) => toggleMarkedRow(current, key))');
    expect(styles).toContain("[data-allocation-table] tbody tr[data-row-marked] > td { background-color: #fef08a; }");
  });

  it("les éléments cliquables gardent leur fonction : bouton du nom, nom d'une ligne « ↳ » (détail), champs", () => {
    const rubric = node("tr", { "data-row-key": "r1" }), nameCell = node("td", {}, rubric), button = node("button", {}, nameCell), amount = node("td", {}, rubric), text = node("span", {}, amount);
    expect(markedRowKey(wrap(text))).toBe("r1");
    expect(markedRowKey(wrap(amount))).toBe("r1");
    expect(markedRowKey(wrap(button))).toBeNull();
    const sub = node("tr", { "data-row-key": "r1/s1", role: "button" }), subName = node("td", {}, sub), subAmount = node("td", {}, sub);
    // Le nom de la ligne « ↳ » ouvre le détail : pas de couleur. Ses montants : couleur.
    expect(markedRowKey(wrap(subName))).toBeNull();
    expect(markedRowKey(wrap(subAmount))).toBe("r1/s1");
    // Une ligne sans clé (titre « Arriérés », ligne grise du modèle) ne se colore pas.
    const plain = node("tr"), plainCell = node("td", {}, plain);
    expect(markedRowKey(wrap(plainCell))).toBeNull();
    expect(markedRowKey(null)).toBeNull();
  });
});
