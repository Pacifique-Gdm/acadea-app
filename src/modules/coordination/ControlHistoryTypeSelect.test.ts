// Petit lot : « Historique du contrôle » de la Coordination et de la Sous-coordination.
// Une liste déroulante remplace les 4 boutons ; filtres sur une ligne à l'ordinateur, un par ligne au téléphone.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const coordination = readFileSync(new URL("./CoordinationControl.tsx", import.meta.url), "utf8");
const school = readFileSync(new URL("../control/ControlModule.tsx", import.meta.url), "utf8");
const bar = readFileSync(new URL("../../components/ui/DrawerVerticalScrollBar.tsx", import.meta.url), "utf8");
const drawer = coordination.slice(coordination.indexOf('title="Historique du contrôle"'));
const filters = drawer.slice(drawer.indexOf("data-control-history-filters"), drawer.indexOf("{historyLoading &&"));

describe("Historique du contrôle : liste déroulante et filtres", () => {
  it("une seule liste « Type d'historique » avec les 4 choix, Paiements en premier ; plus aucun des 4 boutons", () => {
    expect(filters).toContain('aria-label="Type d\'historique"');
    expect(filters).toContain('<option value="payments">Paiements</option><option value="expenses">Dépenses</option><option value="cashInflows">Autres entrées</option><option value="payroll">Salaire / Prime</option>');
    expect(coordination).not.toMatch(/onClick=\{\(\) => setHistoryKind\("(payments|expenses|cashInflows|payroll)"\)\}>/);
    expect(drawer.slice(0, drawer.indexOf(">"))).not.toContain("toolbar=");
    // Ouverture de l'historique : Paiements choisi par défaut.
    expect(coordination).toContain('setHistoryKind("payments")');
  });
  it("ordre : liste, École, Date début, Date fin, PDF ; une ligne à l'ordinateur, un par ligne au téléphone", () => {
    const order = ["Type d'historique", "École de l’historique", "Date début historique", "Date fin historique", "<PdfButton"].map((label) => filters.indexOf(label)); // 18/12/2026 : chargement officiel dans le bouton PDF
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // « lg:flex » sans retour à la ligne : tout tient sur une ligne à l'ordinateur ; « lg:pr-2 » : 8 px entre le bouton et la barre verticale.
    expect(drawer).toContain('className="mb-3 grid min-w-0 grid-cols-1 gap-2 lg:flex lg:items-end lg:pr-2" data-control-history-filters');
    expect(filters.match(/className="grid min-w-0 gap-1 text-sm lg:flex-1"/g)).toHaveLength(4);
    expect(filters).toContain('className="pdf-export-button w-full min-w-0 justify-center lg:w-auto lg:shrink-0"');
    expect(filters).not.toContain("col-span-2");
  });
  it("l'école a déjà la même liste « Type d'historique » ; la barre verticale reste dans la marge et ne touche plus le bouton", () => {
    expect(school).toContain('<option value="payments">Historique des paiements</option>');
    expect(bar).toContain("absolute -right-1 top-0 w-1 cursor-pointer");
    expect(bar).not.toContain("w-1.5");
  });
});
