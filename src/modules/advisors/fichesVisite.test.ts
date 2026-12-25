import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../utils/pdf", () => ({
  escapePdfHtml: (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  pdfInfoGrid: (rows: Array<{ label: string; value: string }>) => rows.map((row) => `[${row.label}: ${row.value}]`).join(""),
  pdfSection: (title: string, body: string) => `<section><h2>${title}</h2>${body}</section>`,
  renderAcadPdfPreview: vi.fn(),
}));

import { classVisitPdfSections, NOTE_PDF_CONFIDENTIAL, orientationNotePdfSections, replyStampLabel, teacherVisitStatus, visitDateLine, visitStatus, visitTitle } from "./visitDisplay";
import type { ClassVisit, OrientationNote } from "./advisorService";

// 15/12/2026 : fiches de visite et notes de suivi, maquette acceptée par Pacifique (captures\maquettes-visites).
const read = (path: string) => readFileSync(path, "utf8");
const visit: ClassVisit = {
  id: "v1", classId: "c", className: "3ème Scientifique", section: "Secondaire", teacherId: "t", teacherName: "M. Kabongo", subjectId: "m", subjectName: "Mathématiques",
  visitDate: "2026-12-10", strengths: "Leçon bien préparée.", improvements: "Tableau trop chargé.", advice: "Garder dix minutes.", nextVisitDate: "2027-01-20",
  authorId: "adv", authorName: "Mme Mbuyi", sentAt: "2026-12-10T09:00:00.000Z", teacherReadAt: "", replyText: "", replySentAt: "", replyUpdatedAt: "",
};

describe("fiches de visite : états affichés", () => {
  it("Conseiller, Direction, Administrateur : pas envoyée, envoyée, réponse reçue", () => {
    expect(visitStatus({ sentAt: "", replySentAt: "" })).toEqual({ tone: "gris", label: "Pas envoyée à l'enseignant" });
    expect(visitStatus({ sentAt: "2026-12-08", replySentAt: "" })).toEqual({ tone: "bleu", label: "Envoyée à l'enseignant, pas encore de réponse" });
    expect(visitStatus({ sentAt: "2026-12-10", replySentAt: "2026-12-11T15:05:00.000Z" })).toEqual({ tone: "vert", label: "Réponse reçue le 11/12/2026" });
  });

  it("enseignant : nouvelle à lire, lue, répondu", () => {
    expect(teacherVisitStatus({ teacherReadAt: "", replySentAt: "" })).toEqual({ tone: "ambre", label: "Nouvelle, à lire" });
    expect(teacherVisitStatus({ teacherReadAt: "2026-12-11", replySentAt: "" }).tone).toBe("gris");
    expect(teacherVisitStatus({ teacherReadAt: "2026-12-11", replySentAt: "2026-11-13T10:00:00.000Z" })).toEqual({ tone: "vert", label: "Vous avez répondu le 13/11/2026" });
  });

  it("réponse corrigée : « modifiée le … à … » ; titre et ligne de date comme la maquette", () => {
    expect(replyStampLabel({ replySentAt: "", replyUpdatedAt: "" })).toBe("");
    expect(replyStampLabel({ replySentAt: "2026-12-11T15:05:00", replyUpdatedAt: "2026-12-12T08:10:00" })).toMatch(/^Le 11\/12\/2026 à.15.h.05 · modifiée le 12\/12\/2026 à.08.h.10$/);
    expect(visitTitle(visit)).toBe("3ème Scientifique · Mathématiques");
    expect(visitDateLine(visit, false)).toBe("Visite du 10/12/2026 · prochaine visite le 20/01/2027");
    expect(visitDateLine(visit, true, "Conseiller pédagogique")).toBe("Visite du 10/12/2026 · par Mme Mbuyi, Conseiller pédagogique · prochaine visite le 20/01/2027");
  });
});

describe("PDF", () => {
  it("fiche de visite : enseignant, dates, auteur, section, contenu et réponse de l'enseignant", () => {
    const html = classVisitPdfSections({ ...visit, replyText: "Merci <pour> la visite.", replySentAt: "2026-12-11T15:05:00.000Z" }).join("");
    for (const part of ["[Enseignant: M. Kabongo]", "[Date de la visite: 10/12/2026]", "[Prochaine visite: 20/01/2027]", "[Écrite par: Mme Mbuyi, Conseiller pédagogique]", "[Section: Secondaire]", "[Réponse: Reçue le 11/12/2026]",
      "Points forts", "À améliorer", "Conseils", "Réponse de l'enseignant", "Merci &lt;pour&gt; la visite."]) expect(html).toContain(part);
    expect(classVisitPdfSections(visit).join("")).not.toContain("Réponse de l'enseignant</h2>");
  });

  it("note de suivi : le mot CONFIDENTIEL est sur la page", () => {
    const note: OrientationNote = { id: "n", studentId: "e", studentName: "BANZA Aline", className: "3ème Scientifique", section: "Secondaire", noteDate: "2026-12-09", kind: "interview", content: "Fatigue.", authorId: "o", authorName: "M. Tshala" };
    const html = orientationNotePdfSections(note, "Entretien").join("");
    expect(NOTE_PDF_CONFIDENTIAL.startsWith("CONFIDENTIEL")).toBe(true);
    expect(html).toContain(NOTE_PDF_CONFIDENTIAL);
    expect(html).toContain("[Écrite par: M. Tshala, Conseiller d'orientation]");
  });
});

describe("écrans par rôle (droits visibles)", () => {
  const visits = read("src/modules/advisors/ClassVisitsContent.tsx");
  const notes = read("src/modules/advisors/OrientationNotesContent.tsx");
  const teacher = read("src/modules/teacher/TeacherPortal.tsx");
  const drawer = read("src/modules/teacher/TeacherVisitsDrawer.tsx");
  const menu = read("src/modules/menu/MenuModule.tsx");
  const director = read("src/modules/studies/StudyDirectorPortal.tsx");

  it("Conseiller : « Enregistrer » et « Envoyer » en deux parts égales ; Envoyer éteint sans enseignant", () => {
    expect(visits).toContain("« Enregistrer » : la direction des études et l'administrateur voient la fiche. « Envoyer » : l'enseignant la voit aussi et peut répondre.");
    expect(visits).toContain("disabled={saving || !editing.input.classId || !editing.input.teacherId}");
    expect(read("src/modules/advisors/VisitUi.tsx")).toContain('grid auto-cols-fr grid-flow-col gap-2');
  });

  it("suppression : question avant, avertissement si l'enseignant a répondu", () => {
    expect(visits).toContain("La réponse de l'enseignant sera supprimée aussi. Vous ne pourrez pas revenir en arrière.");
    expect(visits).toContain('title="Supprimer cette fiche de visite ?"');
    expect(notes).toContain('title="Supprimer cette note de suivi ?"');
  });

  it("Administrateur : supprime fiches et notes (lecture seule en année archivée) ; Direction : jamais « tout supprimer », écrit seulement selon sa fonction (lot C)", () => {
    expect(menu).toContain("<ClassVisitsContent scope={{ uid: user.id, schoolId: school.id, schoolYearId: selectedYear.id }} canWrite={false} canDelete readOnlyYear={isArchivedContext}");
    expect(menu).toContain("<OrientationNotesContent scope={{ uid: user.id, schoolId: school.id, schoolYearId: selectedYear.id }} canWrite={false} canDelete readOnlyYear={isArchivedContext}");
    expect(director).not.toMatch(/<(ClassVisitsContent|OrientationNotesContent)[^>]*canDelete/);
    // 17/12/2026 (lot C, demande de Pacifique) : la Direction écrit SES fiches et notes selon sa fonction (le serveur vérifie aussi).
    expect(director).toMatch(/<ClassVisitsContent[^>]*canWrite=\{writesVisits\}/);
    expect(director).toMatch(/<OrientationNotesContent[^>]*canWrite=\{writesNotes\}/);
  });

  it("enseignant : « Mes fiches de visite » avec le nombre rouge ; jamais les notes de suivi", () => {
    expect(teacher).toContain('title: "Mes fiches de visite", description: "Visites reçues, avec votre réponse."');
    expect(teacher).toContain("badge: unreadVisits");
    expect(teacher).toContain('useAdvisorData<TeacherVisits>("teacher-visits-list"');
    expect(teacher).not.toContain("OrientationNotesContent");
    expect(teacher).not.toContain("orientation-notes-list");
    expect(drawer).toContain("Visible par l'auteur de la fiche, la direction des études et l'administrateur. Jamais par les élèves ni les parents.");
    expect(drawer).not.toContain("orientation");
  });
});

describe("dates : même jour que l'heure affichée à côté", () => {
  it("une réponse envoyée à 00 h 44 (heure locale) est du même jour dans la puce", async () => {
    const { day } = await import("./visitDisplay");
    const local = new Date(2026, 11, 15, 0, 44).toISOString();
    expect(day(local)).toBe("15/12/2026");
    expect(visitStatus({ sentAt: "x", replySentAt: local }).label).toBe("Réponse reçue le 15/12/2026");
    expect(day("2026-12-10")).toBe("10/12/2026");
  });
});
