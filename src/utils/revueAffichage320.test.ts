// Revue C (14/12/2026) : petits défauts d'affichage vus à 320 px de large, rôle par rôle.
import { requestLine } from "../modules/studies/availabilityRequestTexts";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SchoolLogo } from "../components/platform/SchoolLogo";
import { ErrorNotice } from "../components/ui/ErrorNotice";
import { ReliefTable } from "../modules/dashboard/AccueilRelief";
import type { AppData, AppUser, Message } from "../types";
import { buildActivityHistoryItems } from "./activityHistory";
import { auditDetailsText } from "./auditLabels";
import { espacesInsecables } from "./espacesInsecables";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");

describe("revue à 320 px : textes", () => {
  it("« : » et « ? » ne commencent jamais une ligne", () => {
    expect(espacesInsecables("Classe : 1ère ; « Oui » ?")).toBe("Classe\u00a0: 1ère\u00a0; «\u00a0Oui\u00a0»\u00a0?");
    expect(espacesInsecables("à 10:15")).toBe("à 10:15");
  });

  it("l'historique des cotes écrit le nom de la période, jamais son code", () => {
    expect(auditDetailsText({ action: "Cotes enregistrées ou corrigées", details: "Français · Périodes : period_1, semester_1_exam · Cotes modifiées : 3" }))
      .toBe("Français · Périodes : 1ère Période, Examen 1er Semestre · Cotes modifiées : 3");
  });
});

describe("revue à 320 px : expéditeur d'un message dans l'historique", () => {
  const parent = { id: "u-parent", name: "Compte parent", email: "p@fictif.test", role: "parent", parentId: "p1", schoolId: "e1", status: "active" } as AppUser;
  const fiche = { id: "p1", schoolId: "e1", fullName: "MBUYI Alice" } as AppData["parents"][number];
  const vide = { students: [], parents: [fiche], users: [parent], feeTypes: [], payments: [], expenses: [], disciplineSanctions: [], auditLogs: [] };
  const data = { ...vide, schools: [], schoolYears: [], messages: [] } as unknown as AppData;
  const recu = { id: "m1", schoolId: "e1", schoolYearId: "a1", senderId: "u-inconnu", recipientParentId: "p1", threadParentId: "p1", subject: "Réunion", body: "…", createdAt: "2026-12-01T10:00:00.000Z" } as Message;
  const auteur = (message: Message, role: "parent" | "admin" = "parent") => buildActivityHistoryItems(parent, data, { ...vide, messages: [message] }, role)[0]?.actorName;

  it("un message de l'école n'est jamais attribué au parent qui le reçoit", () => {
    expect(auteur({ ...recu, senderName: "KAPINGA Jean", senderRole: "school_admin" })).toBe("KAPINGA Jean");
    expect(auteur(recu)).toBe("École");
  });

  it("un message écrit par le parent garde son nom", () => {
    expect(auteur({ ...recu, recipientParentId: "school" }, "admin")).toBe("MBUYI Alice");
  });
});

describe("revue à 320 px : composants", () => {
  const notice = (error: unknown, retryOnlyIfUseful?: boolean) => renderToStaticMarkup(createElement(ErrorNotice, { error, onRetry: () => undefined, retryOnlyIfUseful }));

  it("pas de « Réessayer » à côté d'un refus métier, mais toujours après une coupure", () => {
    const refus = new Error("Cette option contient encore des élèves.");
    expect(notice(refus, true)).not.toContain("Réessayer");
    expect(notice(refus)).toContain("Réessayer");
    expect(notice(new TypeError("Failed to fetch"), true)).toContain("Réessayer");
  });

  it("un sigle de plus de 4 lettres est écrit plus petit pour tenir dans le carré", () => {
    const logo = (acronym: string) => renderToStaticMarkup(createElement(SchoolLogo, { school: { id: "e1", name: "École", acronym } as AppData["schools"][number] }));
    expect(logo("CSEMN")).toContain("text-[10px]");
    expect(logo("CSE")).toContain("text-sm");
  });

  it("les tableaux larges ont la barre de défilement toujours visible", () => {
    expect(renderToStaticMarkup(createElement(ReliefTable, { simple: true, children: createElement("div", { className: "overflow-x-auto" }) }))).toContain("barre-tableau");
    for (const chemin of [
      "../modules/students/StudentsModule.tsx", "../modules/biometrics/BiometricStudentsPage.tsx", "../modules/coordination/CoordinationStudents.tsx",
      "../modules/parent/ParentPublishedGradesDrawer.tsx", "../modules/secretary/SecretaryCorrespondenceModule.tsx", "../modules/secretary/SecretaryReportsModule.tsx",
      "../modules/studies/StudySchedulesModule.tsx", "../modules/studies/StudyTeachersModule.tsx",
      "../modules/teacher/ConsolidatedGradesView.tsx", "../components/discipline/DisciplineAttendanceDrawer.tsx",
      // Petit lot n° 5 (Pacifique) : Élèves, barre au-dessus du tableau à l'horizontale (toujours visible).
    ]) expect(lire(chemin), chemin).toContain(chemin.endsWith("StudentsModule.tsx") ? "<ReliefTable simple barreEnHautALHorizontale>" : "<ReliefTable simple>");
  });

  it("l'horaire publié ouvert dans une page a sa barre, et ses filtres sont dans la barre commune, sur une ligne (24/12/2026)", () => {
    const source = lire("../modules/studies/PublishedTimetableReadOnly.tsx");
    expect(source).toContain("<TimetableBar drawn={footerNode === undefined}>");
    expect(source).toMatch(/<ButtonBar className="[^"]*">\s*<select[^>]*aria-label="Type de filtre"[^]*aria-label="Valeur du filtre"[^]*Réinitialiser<\/button>[^]*<PdfButton [^\n]*\/>\s*<\/ButtonBar>/);
    expect(source).not.toContain("max-[359px]:");
  });

  it("« 1 affectation » au singulier, et aucun point isolé devant la classe d'une sanction", () => {
    expect(lire("../modules/studies/StudySchedulesModule.tsx")).toContain('countLabel(report.metrics.assignments, "affectation")');
    expect(lire("../modules/studies/PrefectDisciplineContent.tsx")).not.toContain("· {sanction.className}");
  });

  it("« Demandes d'indisponibilité » : date française, et une phrase quand la liste est vide", () => {
    const source = lire("../modules/studies/StudyAvailabilityRequestsDrawer.tsx");
    expect(source).toContain("{requestLine(item)}");
    expect(source).not.toContain("{item.requestedDate}");
    expect(requestLine({ requestedDate: "2027-01-12", requestType: "FULL_DAY", recurrence: "SINGLE_DATE" })).toBe("Une seule date · mardi 12/01/2027");
    expect(source).toContain("Aucune demande ");
  });

  it("Coordination : nom de l'élève entier, date d'archivage lisible, case à cocher à côté du nom", () => {
    const fiche = lire("../modules/coordination/CoordinationStudentRecord.tsx");
    // Le nom prend toute la place restante et passe à la ligne sans être coupé ; la croix et le bouton court « PDF »
    // sont empilés dans une colonne étroite à droite (16/12/2026), donc le nom n'est plus serré à 320.
    expect(fiche).toContain('<h1 className="min-w-0 flex-1 break-words');
    expect(fiche).toContain('<div className="flex shrink-0 flex-col items-end gap-2" data-fiche-actions>');
    expect(fiche).toMatch(/<PdfButton (?![^\n]*iconOnly)[^\n]*\/>/);
    expect(fiche).not.toContain("truncate");
    expect(fiche).toContain("value ? formatDateAtHour(value)");
    expect(lire("../modules/coordination/CoordinationMessage.tsx")).toContain('className="mt-1 shrink-0"');
  });

  it("« Supprimer sous-classe » attend la fin du chargement des classes", () => {
    expect(lire("../components/students/StudentForm.tsx")).toContain("!onDeleteSubclass || !structuredClassesLoaded");
    expect(lire("../components/students/StudentRecordDrawer.tsx")).toContain("structuredClassesLoaded={structuredClassesLoaded}");
  });
});
