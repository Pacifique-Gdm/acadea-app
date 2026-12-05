import { readFileSync } from "node:fs";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { formatCurrencyMoney, formatSignedCurrencyMoney } from "./currency";
import { applyMoneyLayout, isMoneyText } from "./moneyLayout";

// Esthétique, point 3 : montants alignés à droite, chiffres de même largeur, totaux en gras
// avec un trait au-dessus, jamais coupés. Présentation seulement : valeurs et textes inchangés.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** Petit élément imité (pas de navigateur dans les tests) : juste ce que moneyLayout lit. */
class FakeElement {
  attrs = new Map<string, string>();
  colSpan = 1;
  childElementCount = 0;
  parentElement: FakeElement | null = null;
  constructor(public tagName: string, public textContent = "", public inCell = false) {}
  hasAttribute(name: string) { return this.attrs.has(name); }
  setAttribute(name: string, value: string) { this.attrs.set(name, value); }
  removeAttribute(name: string) { this.attrs.delete(name); }
  closest() { return this.inCell ? {} : null; }
}

function fakeTable(head: string[], body: string[][], foot: string[][] = []) {
  const section = (tag: string, rows: string[][], cellTag: string) => {
    const parent = new FakeElement(tag);
    return rows.map((texts) => {
      const row = Object.assign(new FakeElement("TR"), { cells: texts.map((text) => new FakeElement(cellTag, text)) });
      row.parentElement = parent;
      return row;
    });
  };
  const headRows = section("THEAD", [head], "TH");
  const rows = [...headRows, ...section("TBODY", body, "TD"), ...section("TFOOT", foot, "TD")];
  return { rows, tHead: { rows: headRows } };
}

const root = (tables: unknown[], inline: FakeElement[] = []) => ({
  querySelectorAll: (selector: string) => (selector === "table" ? tables : inline),
}) as unknown as ParentNode;

describe("Esthétique 3 — montants", () => {
  it("reconnaît les montants d'Acadéa tels qu'ils sont écrits (milliers séparés), et rien d'autre", () => {
    for (const value of [formatCurrencyMoney(1234567.5, "CDF"), formatCurrencyMoney(16.67, "USD"), formatSignedCurrencyMoney(-16670, "CDF"), formatSignedCurrencyMoney(-16.67, "USD"), "1 234,00", "0,00 FC"]) {
      expect(isMoneyText(value), value).toBe(true);
    }
    for (const value of ["12,50 %", "01/01/2015", "EST-0001", "Total", "3 élèves", "$12,5", "Payé : $10,00", ""]) {
      expect(isMoneyText(value), value).toBe(false);
    }
    // Les milliers sont séparés par l'espace fine insécable : jamais coupés.
    expect(formatCurrencyMoney(1234567, "CDF")).toBe("1 234 567,00 FC");
  });

  it("tableau : cellules de montants et leur en-tête marqués à droite ; ligne Total et pied de tableau marqués", () => {
    const table = fakeTable(["Élève", "Payé", "Date"], [["Un", "$10,00", "01/10/2026"], ["Total", "$1 234,50", ""]], [["Total général", "16 670,00 FC", ""]]);
    applyMoneyLayout(root([table]));
    const [head, first, total, foot] = table.rows;
    expect(head.cells.map((cell) => cell.hasAttribute("data-money-col"))).toEqual([false, true, false]);
    expect(first.cells.map((cell) => cell.hasAttribute("data-money"))).toEqual([false, true, false]);
    expect(first.hasAttribute("data-money-total")).toBe(false);
    expect(total.hasAttribute("data-money-total")).toBe(true);
    expect(foot.hasAttribute("data-money-total")).toBe(true);
    expect(foot.cells[1].hasAttribute("data-money")).toBe(true);
    // Le texte n'est jamais modifié.
    expect(total.cells[1].textContent).toBe("$1 234,50");
  });

  it("une cellule qui n'est plus un montant perd sa marque (écran mis à jour)", () => {
    const table = fakeTable(["Payé"], [["$10,00"]]);
    applyMoneyLayout(root([table]));
    const cell = table.rows[1].cells[0];
    expect(cell.hasAttribute("data-money")).toBe(true);
    cell.textContent = "Annulé";
    applyMoneyLayout(root([table]));
    expect(cell.hasAttribute("data-money")).toBe(false);
  });

  it("montant seul dans une carte : marqué pour ne jamais être coupé ; texte mélangé : non", () => {
    const alone = new FakeElement("P", "16 670,00 FC");
    const mixed = new FakeElement("P", "Reste à payer : $10,00");
    const inCell = new FakeElement("SPAN", "$10,00", true);
    applyMoneyLayout(root([], [alone, mixed, inCell]));
    expect(alone.hasAttribute("data-money-inline")).toBe(true);
    expect(mixed.hasAttribute("data-money-inline")).toBe(false);
    expect(inCell.hasAttribute("data-money-inline")).toBe(false);
  });

  it("styles : chiffres de même largeur partout, montants à droite et jamais coupés, totaux en gras avec trait", () => {
    const css = read("../styles.css");
    expect(() => postcss.parse(css)).not.toThrow();
    expect(css).toContain("body { font-variant-numeric: tabular-nums; }");
    expect(css).toContain("td[data-money],\nth[data-money-col] { text-align: right; white-space: nowrap; }");
    expect(css).toContain("tr[data-money-total] > td[data-money] { font-weight: 700; border-top: 2px solid #94a3b8; }");
    expect(css).toContain("[data-money-inline] { white-space: nowrap; font-variant-numeric: tabular-nums; }");
  });

  it("l'outil démarre avec l'application", () => {
    expect(read("../main.tsx")).toContain("startMoneyLayout();");
  });

  it("messagerie : silhouettes OU « Aucun message », jamais les deux", () => {
    expect(read("../components/messages/MessageDrawerContent.tsx")).toContain("{feedItems.length === 0 && !loading && <p");
    expect(read("../components/layout/Header.tsx")).toContain("loading={notificationHistory.isInitialLoading}");
  });
});
