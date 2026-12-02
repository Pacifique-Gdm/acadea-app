import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdminDrawer } from "../../components/ui";
import {
  SUPPORT_BEFORE_TITLE,
  SUPPORT_DETAIL_CLOSE_LABEL,
  SUPPORT_DETAIL_TITLE,
  SupportDetailGuard,
  SupportHistoryDetail,
} from "./supportHistoryDetail";
import { SUPPORT_DETAIL_UNREADABLE } from "./supportHistoryDetailView";

// 01/12/2026 (maquette validée par Pacifique) : « Voir le détail » de l'Historique des Cas sociaux s'ouvre dans un
// drawer superposé, fermé par sa croix (ou Échap). Plus de bouton « Fermer les détails » (doublon de la croix).
// La protection de la 1.52.1 reste : une ancienne ligne (format du 29/11, sans validUntil) ne donne jamais de page blanche.

const plain = (html: string) => html.replace(new RegExp(`[${String.fromCharCode(0xa0, 0x202f)}]`, "g"), " ");
const ctx = {
  schools: [{ id: "s", name: "Complexe scolaire FICTIF" }],
  years: [{ id: "y", name: "2026-2027", status: "active" as const }],
  feeTypes: [{ id: "min", name: "Minerval annuel" }],
  people: [],
  fallbackCurrency: "CDF",
  now: Date.parse("2026-12-01T12:00:00Z"),
};
/** Instantané « après » du 29/11 : ni validUntil, ni version, ni updatedAt. */
const old29 = {
  id: "support_fictif", schoolId: "s", schoolYearId: "y", studentId: "p1", studentName: "ÉLÈVE FICTIF Joseph",
  className: "5ème Primaire", currency: "CDF", reason: "social", nature: "fixed", personnelId: null, observation: "",
  lines: { min: { feeName: "Minerval annuel", officialMinor: 15000000, reductionMinor: 5000000 } },
  status: "active", createdAt: "2026-11-29T13:09:00.000Z",
};
const recent = { ...old29, version: 2, updatedAt: "2026-12-01T09:30:00.000Z", validUntil: "2027-06-30", observation: "Montant revu",
  nature: "percent", lines: { min: { feeName: "Minerval annuel", value: 50, reductionMinor: 7500000 } } };

const drawer = (title: string, snapshot: unknown) => plain(renderToStaticMarkup(
  createElement(AdminDrawer, {
    title, closeLabel: SUPPORT_DETAIL_CLOSE_LABEL, onClose: () => undefined,
    children: createElement(SupportDetailGuard, null, createElement(SupportHistoryDetail, { snapshot, ctx })),
  }),
));

describe("Historique des Cas sociaux : « Voir le détail » dans un drawer", () => {
  it("ancienne ligne du 29/11 sans validUntil : drawer avec titre, croix et détail lisible, sans bouton du bas", () => {
    const html = drawer(SUPPORT_DETAIL_TITLE, old29);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("Détail de l’historique");
    expect(html).toContain('aria-label="Fermer le détail de l’historique"');
    expect(html).toContain("ÉLÈVE FICTIF Joseph — 5ème Primaire");
    // Mots de nature de la 1.52.3 (PDF des Cas sociaux), aussi dans le drawer.
    expect(html).toContain("Cas social · Montant unique");
    expect(html).toContain("<p>Active</p>");
    expect(html).toContain("Minerval annuel : réduction 50 000,00 FC");
    expect(html).not.toContain("Fermer les détails");
    // Un seul bouton : la croix.
    expect(html.match(/<button/g)).toHaveLength(1);
  });

  it("nouvelle ligne et « Anciennes valeurs » : même drawer, titre adapté", () => {
    const html = drawer(SUPPORT_BEFORE_TITLE, recent);
    expect(html).toContain("Anciennes valeurs");
    expect(html).toContain("Montant revu");
    expect(html).toContain("Cas social · Exonération partielle (50 %)");
    expect(html).toContain("Minerval annuel : réduction 75 000,00 FC");
    expect(html.match(/<button/g)).toHaveLength(1);
  });

  it("ligne illisible : message clair dans le drawer, jamais de page blanche", () => {
    expect(drawer(SUPPORT_DETAIL_TITLE, null)).toContain(SUPPORT_DETAIL_UNREADABLE);
    // Protection 1.52.1 déclenchée : message clair, plus de bouton « Fermer les détails » (la croix du drawer suffit).
    const guard = new SupportDetailGuard({ children: null });
    expect(SupportDetailGuard.getDerivedStateFromError()).toEqual({ failed: true });
    guard.state = { failed: true };
    const html = renderToStaticMarkup(guard.render() as Parameters<typeof renderToStaticMarkup>[0]);
    expect(html).toContain(SUPPORT_DETAIL_UNREADABLE);
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("<button");
  });

  it("l'écran des Cas sociaux ouvre le détail protégé dans un AdminDrawer, plus sous la liste", () => {
    const source = readFileSync(new URL("./SocialSupportDrawer.tsx", import.meta.url), "utf8").replace(/\s+/g, " ");
    expect(source).toContain("<AdminDrawer title={detail.title} closeLabel={SUPPORT_DETAIL_CLOSE_LABEL} onClose={() => setDetail(null)}> <SupportDetailGuard key={detail.key}>");
    expect(source).toContain("key: `${event.id}:after`, title: SUPPORT_DETAIL_TITLE");
    expect(source).toContain("key: `${event.id}:before`, title: SUPPORT_BEFORE_TITLE");
    expect(source).not.toContain("Fermer les détails");
  });
});
