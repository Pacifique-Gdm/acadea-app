import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SUPPORT_DETAIL_UNREADABLE, supportHistoryDetailView, supportStatusLabel } from "./supportHistoryDetailView";

// 01/12/2026 (correction 1.52.1) : « Voir le détail » donnait une page blanche sur les lignes de l'Historique des
// Cas sociaux. Les lignes ci-dessous ont EXACTEMENT le format écrit par le serveur le 29/11/2026 (code du 25/11,
// api/_lib/socialSupport.js) : l'instantané « après » est enregistré avant l'ajout de validUntil, version et updatedAt.

/** Espaces des montants (insécables) écrites comme des espaces ordinaires, pour comparer. */
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value).replace(/[\u00a0\u202f]/g, " "));

const years = [
  { id: "y", name: "2026-2027", status: "active" as const },
  { id: "y0", name: "2025-2026", status: "archived" as const },
];
const ctx = {
  schools: [{ id: "s", name: "Complexe scolaire Les Bambins" }],
  years,
  feeTypes: [{ id: "min", name: "Minerval annuel" }],
  people: [{ id: "t1", name: "KALALA MUJINGA Thérèse", fonction: "Enseignant" }],
  fallbackCurrency: "CDF",
  now: Date.parse("2026-12-01T12:00:00Z"),
};

/** Instantané « après » d'une création du 29/11 (aucun validUntil, aucune version, aucun updatedAt). */
const after29 = {
  id: "support_abc",
  schoolId: "s",
  schoolYearId: "y",
  studentId: "p1",
  studentName: "MWILA TUMBA Joseph",
  matricule: "ECP-0001",
  className: "5ème Primaire",
  currency: "CDF",
  reason: "social",
  nature: "fixed",
  personnelId: null,
  thirdPartyName: "",
  observation: "",
  lines: { min: { feeName: "Minerval annuel", officialMinor: 15000000, value: 50000, reductionMinor: 5000000, commitmentMinor: 0 } },
  status: "active",
  createdAt: "2026-11-29T13:09:00.000Z",
  createdBy: "admin",
};
/** « Anciennes valeurs » d'une modification : la décision complète d'avant (avec validUntil). */
const before29 = { ...after29, version: 1, updatedAt: "2026-11-29T13:09:00.000Z", validUntil: "2027-06-30" };

describe("Historique des Cas sociaux : « Voir le détail » sur les lignes du 29/11", () => {
  it("ancienne création (sans date de fin) : détail lisible, statut « Active », montant au centime", () => {
    const view = plain(supportHistoryDetailView(after29, ctx));
    expect(view).toEqual({
      readable: true,
      title: "MWILA TUMBA Joseph — 5ème Primaire",
      place: "Complexe scolaire Les Bambins · 2026-2027",
      reasonNature: "Cas social · Réduction en montant fixe",
      responsible: "Section primaire",
      status: "Active",
      observation: "",
      fees: ["Minerval annuel : réduction 50 000,00 FC"],
    });
  });

  it("« Anciennes valeurs » (décision complète d'avant) : même lecture", () => {
    const view = plain(supportHistoryDetailView(before29, ctx));
    expect(view.readable && view.status).toBe("Active");
    expect(view.readable && view.fees).toEqual(["Minerval annuel : réduction 50 000,00 FC"]);
  });

  it("ligne d'une année passée, annulée ou expirée : statut juste, sans date de fin", () => {
    expect(supportStatusLabel({ ...after29, schoolYearId: "y0" }, years)).toBe("Expirée");
    expect(supportStatusLabel({ ...after29, status: "cancelled" }, years)).toBe("Annulée");
    expect(supportStatusLabel({ ...after29, status: "expired" }, years)).toBe("Expirée");
    expect(supportStatusLabel(before29, years, Date.parse("2027-07-02T00:00:00Z"))).toBe("Expirée");
    expect(supportStatusLabel(before29, years, ctx.now)).toBe("Active");
  });

  it("champs manquants : textes clairs, jamais d'erreur", () => {
    const view = supportHistoryDetailView({ id: "x", lines: { inconnu: {} } }, { ...ctx, fallbackCurrency: undefined });
    expect(view).toEqual({
      readable: true,
      title: "Élève non renseigné — Classe non renseignée",
      place: "Établissement non renseigné · Année non renseignée",
      reasonNature: "Motif non renseigné · Non renseignée",
      responsible: "Section non déterminée",
      status: "Active",
      observation: "",
      fees: ["Frais historique : réduction montant non renseigné"],
    });
    const noLines = plain(supportHistoryDetailView({ ...after29, lines: undefined, currency: undefined }, ctx));
    expect(noLines.readable && noLines.fees).toEqual(["Aucun frais enregistré dans cette ligne."]);
    // Devise absente de l'instantané : celle de la décision actuelle.
    const noCurrency = plain(supportHistoryDetailView({ ...after29, currency: undefined }, ctx));
    expect(noCurrency.readable && noCurrency.fees).toEqual(["Minerval annuel : réduction 50 000,00 FC"]);
  });

  it("ligne vide ou d'un autre format : message clair au lieu d'une page blanche", () => {
    for (const snapshot of [undefined, null, "texte", 12, []]) {
      expect(supportHistoryDetailView(snapshot, ctx)).toEqual({ readable: false, message: SUPPORT_DETAIL_UNREADABLE });
    }
  });

  it("le tiroir passe par le détail protégé ; plus aucun validUntil.slice sans garde", () => {
    const drawer = readFileSync(new URL("./SocialSupportDrawer.tsx", import.meta.url), "utf8");
    expect(drawer).toContain("<SupportDetailGuard");
    expect(drawer).toContain("<SupportHistoryDetail");
    expect(drawer).not.toContain("d.validUntil.slice");
    expect(drawer).not.toContain("Object.entries(detail.lines)");
    expect(drawer).toContain("r.event.after?.lines ?? {}");
  });
});
