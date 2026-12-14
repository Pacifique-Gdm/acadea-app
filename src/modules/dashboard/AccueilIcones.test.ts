// 10/12/2026 — icônes des 12 cartes de l'Accueil de l'école et 3 cartes par ligne sur téléphone (affichage seulement).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GraduationCap, ReceiptText } from "lucide-react";
import { SphereGrid } from "../../components/ui/SphereGrid";
import { formatCount } from "../../utils/numberFormat";
import { formatCurrencyMoney } from "../../utils/currency";
import { ReliefAmounts } from "./AccueilRelief";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
const text = (html: string) => html.replace(/<[^>]*>/g, "");
const styles = read("../../styles.css");
const icons = styles.slice(styles.indexOf("/* Icônes des 12 cartes"));

describe("Accueil de l'école : icônes des cartes", () => {
  it("6 icônes différentes devant les 6 cartes du haut ; aucune icône sur les 6 montants (décision de Pacifique, 10/12)", () => {
    const source = read("./Dashboard.tsx");
    const cards = source.slice(source.indexOf("const cards: SphereItem[] = ["), source.indexOf("];", source.indexOf("const cards: SphereItem[] = [")));
    const amounts = source.slice(source.indexOf("<ReliefAmounts items={["), source.indexOf("]}", source.indexOf("<ReliefAmounts items={[")));
    const cardIcons = [...cards.matchAll(/icon: (\w+) \}/g)].map((match) => match[1]);
    expect(amounts).not.toMatch(/currentCurrency\), \w+\]/);
    expect(cardIcons).toHaveLength(6);
    expect(new Set(cardIcons).size).toBe(6);
    for (const label of ["Officiel", "Réductions", "Net exigible", "Frais de l'année encaissés", "Dépenses", "Reste à payer"]) expect(amounts).toContain(label);
  });

  it("le chiffre reste le même, l'icône est décorative ; sans icône, rien ne change", () => {
    const html = renderToStaticMarkup(createElement(SphereGrid, { items: [{ label: "Nombre total d'élèves", value: 18642, tone: "bleu", icon: GraduationCap }] }));
    expect(html).toContain('class="sphere-block sphere-block--icones"');
    expect(html).toContain('<span class="sphere-icone" aria-hidden="true"><svg');
    expect(html).toContain(`<span class="sphere-value">${formatCount(18642)}</span>`);
    const plain = renderToStaticMarkup(createElement(SphereGrid, { items: [{ label: "Caissiers", value: 3, tone: "ciel" }] }));
    expect(plain).toContain('<div class="sphere-block" data-testid="sphere-grid">');
    expect(plain).not.toContain("sphere-icone");
  });

  it("grands montants écrits exactement pareil, en dollars et en francs, sans mot collé", () => {
    // Espaces spéciales écrites par leur code : fine insécable (0x202f) entre les milliers, insécable (0xa0) avant la monnaie.
    const nbsp = String.fromCharCode(0xa0), thin = String.fromCharCode(0x202f);
    const cases = [[98_400, "USD", `98${thin}400,00${nbsp}$`], [250_000_000, "CDF", `250${thin}000${thin}000,00${nbsp}FC`]] as const;
    for (const [value, currency, written] of cases) {
      const amount = formatCurrencyMoney(value, currency);
      const html = renderToStaticMarkup(createElement(ReliefAmounts, { items: [["Officiel", amount, ReceiptText]] }));
      expect(html).toContain('class="relief-montants relief-montants--icones"');
      expect(text(html)).toBe(`Officiel${amount}`);
      expect(amount.replace(/\s/g, " ")).toBe(written.replace(/\s/g, " "));
      // Petit téléphone : le chiffre peut passer à la ligne entre deux groupes de milliers, jamais au milieu d'un groupe ; la monnaie reste collée au chiffre.
      expect(html).toContain(`<span class="relief-chiffre">${amount.slice(0, amount.lastIndexOf(nbsp)).split(thin).join(`${thin}<wbr/>`)}</span>${nbsp}<small>`);
    }
  });

  it("téléphone : 3 cartes par ligne pour les deux groupes, chiffre jamais coupé", () => {
    const phone = icons.slice(icons.indexOf("@media (max-width: 639px)"));
    expect(phone).toContain(".sphere-block--icones .sphere-grid, .relief-montants--icones > div { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr);");
    expect(icons).toContain(".relief-chiffre { white-space: nowrap; }");
    expect(icons).toContain("background: #f1f5f9;");
  });
});
