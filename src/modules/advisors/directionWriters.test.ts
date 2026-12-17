import { describe, expect, it } from "vitest";
import { directionWritesNotes, directionWritesVisits } from "./directionWriters";
import { createdByLabel } from "./visitDisplay";
import { classVisitsIntro } from "./ClassVisitsContent";
import { orientationNotesIntro } from "./OrientationNotesContent";

// 17/12/2026 (lot C) : boutons « Nouvelle fiche de visite » et « Nouvelle note de suivi » de la Direction.
describe("Lot C — la Direction écrit fiches et notes selon sa fonction", () => {
  it("fiches de visite : les 4 fonctions de la Direction ; jamais un autre rôle", () => {
    for (const studyFunction of ["prefect_of_studies", "director_of_studies", "primary_director", "nursery_director", undefined]) {
      expect(directionWritesVisits({ role: "study_director", studyFunction })).toBe(true);
    }
    expect(directionWritesVisits({ role: "study_director", studyFunction: "autre" })).toBe(false);
    for (const role of ["secretary", "cashier", "teacher", "parent", "school_admin", "discipline_director"]) {
      expect(directionWritesVisits({ role, studyFunction: "prefect_of_studies" })).toBe(false);
    }
  });

  it("notes de suivi : Préfet et Directeur des études seulement", () => {
    expect(directionWritesNotes({ role: "study_director", studyFunction: "prefect_of_studies" })).toBe(true);
    expect(directionWritesNotes({ role: "study_director", studyFunction: "director_of_studies" })).toBe(true);
    expect(directionWritesNotes({ role: "study_director" })).toBe(true);
    expect(directionWritesNotes({ role: "study_director", studyFunction: "primary_director" })).toBe(false);
    expect(directionWritesNotes({ role: "study_director", studyFunction: "nursery_director" })).toBe(false);
    expect(directionWritesNotes({ role: "secretary", studyFunction: "prefect_of_studies" })).toBe(false);
  });

  it("« Créé par [nom, fonction] » ; les anciennes fiches restent du conseiller", () => {
    expect(createdByLabel({ authorName: "M. Ilunga", authorFunction: "Préfet d'études" })).toBe("Créé par M. Ilunga, Préfet d'études");
    expect(createdByLabel({ authorName: "Mme Mbuyi" })).toBe("Créé par Mme Mbuyi, Conseiller pédagogique");
    expect(createdByLabel({ authorName: "M. Tshala" }, "Conseiller d'orientation")).toBe("Créé par M. Tshala, Conseiller d'orientation");
    expect(createdByLabel({ authorName: "Directeur primaire", authorFunction: "Directeur primaire" })).toBe("Créé par Directeur primaire");
  });

  it("textes d'aide adaptés au rôle", () => {
    expect(classVisitsIntro({ canWrite: true, direction: true })).toBe("Vos fiches de visite et celles du Conseiller pédagogique de vos sections. Le Conseiller pédagogique et l'administrateur voient les vôtres. L'enseignant voit seulement celles que vous lui envoyez.");
    expect(classVisitsIntro({ canWrite: false, direction: true })).toContain("en lecture seule");
    expect(orientationNotesIntro({ canWrite: true, direction: true })).toContain("Le Conseiller d'orientation et l'administrateur voient les vôtres");
    expect(orientationNotesIntro({ canWrite: true, direction: true })).toContain("jamais les enseignants ni les parents");
  });
});
