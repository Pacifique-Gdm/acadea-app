// 10/12/2026 — décision de Pacifique : montants de l'Accueil sans icône (toujours 3 par ligne sur téléphone),
// et sur ordinateur, le nombre des 6 cartes du haut aligné sous le début du titre (à droite de l'icône).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { formatCurrencyMoney } from "../../utils/currency";
import { ReliefAmounts } from "./AccueilRelief";

const styles = readFileSync(new URL("../../styles.css", import.meta.url), "utf8").split("\r\n").join("\n");
const text = (html: string) => html.replace(/<[^>]*>/g, "");

describe("Accueil : montants sans icône, nombres alignés", () => {
  it("sans icône mais 3 par ligne sur téléphone ; montants écrits exactement pareil", () => {
    for (const [value, currency] of [[98_400, "USD"], [250_000_000, "CDF"]] as const) {
      const amount = formatCurrencyMoney(value, currency);
      const html = renderToStaticMarkup(createElement(ReliefAmounts, { items: [["Officiel", amount]], phoneThree: true }));
      expect(html).toContain('class="relief-montants relief-montants--icones"');
      expect(html).not.toContain("relief-icone");
      expect(text(html)).toBe(`Officiel${amount}`);
    }
    // Sans phoneThree (Accueil de la Coordination) : rien ne change.
    const plain = renderToStaticMarkup(createElement(ReliefAmounts, { items: [["Officiel", formatCurrencyMoney(1, "USD")]] }));
    expect(plain).toContain('<div class="relief-montants">');
  });

  it("ordinateur : le nombre décalé de la largeur de l'icône (36) + l'écart (10), téléphone inchangé", () => {
    expect(styles).toContain(".sphere-icone, .relief-icone { display: flex; flex: none; width: 36px; height: 36px;");
    expect(styles).toContain(".sphere-block--icones .sphere-label, .relief-montants--icones .relief-case > p:first-child { display: flex; align-items: center; gap: 10px; }");
    const desktop = styles.slice(styles.indexOf("/* Ordinateur (décision de Pacifique, 10/12/2026)"));
    expect(desktop.slice(0, desktop.indexOf("}\n}") + 3)).toContain("@media (min-width: 640px) {\n  .sphere-block--icones .sphere-value, .sphere-block--icones .sphere-wait { margin-left: 46px; }");
  });
});
