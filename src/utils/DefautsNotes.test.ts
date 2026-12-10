import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser, Payment, School, SchoolYear, Student } from "../types";

const render = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../firebase", () => ({ auth: undefined, db: undefined, storage: undefined }));
vi.mock("./pdf", async (importOriginal) => ({ ...(await importOriginal<typeof import("./pdf")>()), renderAcadPdfPreview: render }));

import { YearScreen } from "../components/school/YearScreen";
import { ReportsModule } from "../modules/reports/ReportsModule";
import { auditActorName, namedAuditActors } from "./auditLabels";
import { buildReceiptSections, buildTwoCopyPdfHtml } from "./pdf";
import { DEFAULT_PDF_SETTINGS } from "./pdfSettings";
import { exportReportPdf } from "./reportPdf";
import { schoolYearStatusLabel } from "./schoolYearStatusLabel";

// Petit lot des défauts notés (7/12/2026) : affichage seulement, aucune donnée enregistrée ne change.
const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const school = { id: "s", name: "École fictive", currency: "USD" } as School;
const year = { id: "y", schoolId: "s", name: "2026-2027", status: "active", startsAt: "2026-09-01", endsAt: "2027-07-31", currency: "USD" } as SchoolYear;
const student = { id: "e", schoolId: "s", schoolYearId: "y", nom: "ALPHA", postnom: "", prenom: "Aline", sexe: "F", className: "4ème Primaire", matricule: "M1" } as Student;
const now = new Date();
const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const payment = (id: string, extra: Partial<Payment> = {}) => ({ id, schoolId: "s", schoolYearId: "y", studentId: "e", feeTypeId: "f", feeName: "Minerval", amount: 10, currency: "USD", paidAt: today, cashierName: "Caissier", ...extra }) as Payment;
const arrear = (id: string, extra: Partial<Payment> = {}) => payment(id, { schoolYearId: "ancienne", studentId: "vieux", currentStudentId: "e", collectionSchoolYearId: "y", debtSchoolYearName: "2025-2026", ...extra });

describe("PDF", () => {
  beforeEach(() => render.mockClear());

  it("reçus et justificatifs en deux exemplaires : date de génération sans les secondes", () => {
    const html = buildTwoCopyPdfHtml({ title: "Reçu", school, generatedAt: new Date(2026, 11, 7, 14, 23, 8), logoDataUrl: "", showDocumentTitle: true, centerDocumentTitle: false,
      sections: [], pdfSettings: DEFAULT_PDF_SETTINGS, renderWidth: 760, renderHeight: 1080, copyLabels: ["A", "B"], showGeneratedAt: false } as Parameters<typeof buildTwoCopyPdfHtml>[0]);
    expect(html.match(/Généré par Acadéa \| 07\/12\/2026 à\s14\sh\s23</g)).toHaveLength(2);
    expect(html).not.toContain("14:23:08");
  });

  it("reçu : jamais le numéro technique du paiement, un vrai numéro de reçu ne change pas", () => {
    const without = buildReceiptSections(payment("paiement-technique"), student, { name: "Minerval" }).join("");
    expect(without).not.toMatch(/paiement-technique/i);
    expect(without).toMatch(/Reçu<\/span>\s*<strong>—<\/strong>/);
    expect(buildReceiptSections(payment("p", { receiptNumber: "REC-0001" }), student, { name: "Minerval" }).join("")).toContain("REC-0001");
  });

  it("Rapport financier : même règle dans « Paiements » et « Arriérés »", async () => {
    const totals = { CDF: 0, USD: 0, unknownCount: 0 };
    await exportReportPdf(school, year, today, today, "Toutes", false, { ...totals, USD: 20 }, totals, null,
      [payment("paiement-technique"), payment("p2", { receiptNumber: "REC-0001" })], [], [student], [arrear("arriere-technique"), arrear("a2", { receiptNumber: "REC-0002" })]);
    const html = (render.mock.calls[0][0].sections as string[]).join("");
    expect(html).not.toMatch(/paiement-technique|arriere-technique/);
    expect(html.match(/class="cell-inner">—</g)).toHaveLength(2);
    for (const receipt of ["REC-0001", "REC-0002"]) expect(html).toContain(receipt);
  });

  it("message d'échec : texte plus grand sur ordinateur, inchangé sur téléphone", () => {
    const pdf = read("src/utils/pdf.ts");
    expect(pdf).toMatch(/@media \(min-width: 1024px\) \{\s*\.acadea-pdf-viewer__error \{ max-width: 640px; font-size: 24px; \}\s*\.acadea-pdf-viewer__error \+ p \{ max-width: 640px; font-size: 18px; \}\s*\}/);
    expect(pdf).toMatch(/\.acadea-pdf-viewer__error \{\s*margin: 0;\s*max-width: 420px;[^}]*font-size: 16px;/);
  });
});

describe("écrans", () => {
  it("Rapports : sans reçu, la ligne s'arrête avant le numéro ; avec reçu, il est affiché", () => {
    const former = (id: string, extra: Partial<Payment> = {}) => payment(id, { schoolYearId: "ancienne", studentId: "parti", formerStudent: true, collectionSchoolYearId: "y", debtSchoolYearName: "2025-2026", ...extra });
    const yearData = { students: [student], parents: [], feeTypes: [], expenses: [], payments: [arrear("arriere-technique"), arrear("a2", { receiptNumber: "REC-0002" }), former("ancien-technique"), former("a4", { receiptNumber: "REC-0004" })] };
    const html = renderToStaticMarkup(createElement(ReportsModule, { yearData, school, year }));
    expect(html).not.toMatch(/arriere-technique|ancien-technique/);
    expect(html).not.toMatch(/·\s+·/);
    for (const receipt of ["REC-0002", "REC-0004"]) expect(html).toContain(` · ${receipt}`);
  });

  it("état des années scolaires en français, au choix de l'année et dans le Menu", () => {
    expect((["active", "archived", "draft"] as const).map(schoolYearStatusLabel)).toEqual(["Active", "Archivée", "Brouillon"]);
    const years = (["active", "archived", "draft"] as const).map((status) => ({ ...year, id: status, status }));
    const none = () => undefined;
    const html = renderToStaticMarkup(createElement(YearScreen, { user: { id: "u", role: "school_admin" } as AppUser, years, activeYearId: "", onSelect: none, onLogout: none, onCreate: none, createId: () => "x", currency: "USD" }));
    expect(html).not.toMatch(/>(active|archived|draft)</);
    for (const label of ["Active", "Archivée", "Brouillon"]) expect(html).toContain(`>${label}</p>`);
    expect(read("src/modules/menu/MenuModule.tsx")).toContain("{schoolYearStatusLabel(year.status)}</p>");
  });

  it("fiche d'une école : « Vue d'ensemble » et « Réactiver »", () => {
    expect(read("src/App.tsx")).toContain('overview: "Vue d\'ensemble",');
    const platform = read("src/modules/platform/PlatformModule.tsx");
    expect(platform).toContain('"Suspendre" : "Réactiver"}');
    expect(platform).not.toContain("Reactiver");
  });

  it("dates : naissance, autres entrées de caisse, « Créée le » sans les secondes", () => {
    expect(read("src/components/students/StudentDetailPage.tsx")).toContain('label="Date de naissance" value={displayStudentBirthDate(student.birthDate)}');
    expect(read("src/modules/control/ControlModule.tsx")).toContain("{formatCurrencyMoney(inflow.amount, inflow.currency)} · {historyDay(inflow.entryDate)} · {inflow.source}");
    const sub = read("src/modules/coordination/SubCoordinationManagement.tsx");
    expect(sub).toContain('Number.isFinite(date.getTime()) ? formatDateAtHour(date) : "—"');
    expect(sub).not.toContain("toLocaleString");
  });

  it("Rapport financier de la Coordination : toute la colonne « Montant » est à droite, pourcentage compris", () => {
    expect(read("src/modules/coordination/CoordinationMenu.tsx")).toContain('className={`break-words p-2${headers[cellIndex] === "Montant" ? " text-right" : ""}`}');
  });
});

describe("« Historique pertinent » : nom de l'auteur", () => {
  const id = "q7XkP2mN8vRtY4wZ1aBcD3eF5gH6";
  it("repris d'une autre ligne déjà lue de la même personne, sinon son rôle", () => {
    const people = namedAuditActors([{ actorId: id, actorName: id }, { actorId: id, actorName: "Marie Kabongo" }, { actorId: "autre", actorName: "Administrateur" }, { actorId: "", actorName: "Sans compte" }]);
    expect(people).toEqual([{ id, name: "Marie Kabongo" }]);
    expect(auditActorName({ actorId: id, actorRole: "school_admin" }, people)).toBe("Marie Kabongo");
    expect(auditActorName({ actorId: "inconnu", actorRole: "school_admin" }, people)).toBe("Administrateur");
  });

  it("l'écran s'en sert sans nouvelle lecture", () => {
    const sub = read("src/modules/coordination/SubCoordinationManagement.tsx");
    expect(sub).toContain("auditActorName(item, historyPeople)");
    expect(sub).toContain("[currentUser, ...coordinators, ...namedAuditActors(auditLogs)]");
    expect(sub.match(/onSnapshot\(query\(/g)).toHaveLength(3);
    expect(sub.match(/getDoc\(/g)).toHaveLength(1);
  });
});
