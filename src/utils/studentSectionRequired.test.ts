import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLASSES, getClassSection } from "./studentYearTransition.js";
import { knownStudentSection, requireKnownStudentSection, sectionsOfActiveClasses, unknownClassSectionMessage, UnknownClassSectionError } from "./studentSectionRequired.js";
import { configuredSections as importSections } from "../../api/_lib/archivedStudentsImport.js";
// @ts-expect-error module JavaScript du serveur sans fichier de types
import { configuredSections as backfillSections } from "../../api/_lib/annualExitBackfill.js";
import { offlineEnrollmentSection, offlineEnrollmentStudentName } from "./offlineFormChoices";
import { personnelSectionsLabel, WHOLE_SCHOOL_SECTION_LABEL } from "./personnelSections";
import type { OfflineContext } from "../services/offlineContext";

// Lot 1.74.9 (14/12/2026, oui de Pacifique) : section obligatoire partout, plus jamais « Primaire » d'office.

describe("section certaine de l'élève", () => {
  it("rend la même section que getClassSection pour les 15 classes habituelles (calculs d'argent inchangés)", () => {
    expect(CLASSES).toHaveLength(15);
    for (const className of CLASSES) {
      expect(knownStudentSection({ className })).toBe(getClassSection(className));
      expect(knownStudentSection({ className, previousSection: "Maternelle", classRecord: { id: "x", name: className, section: "Maternelle" } })).toBe(getClassSection(className));
    }
  });

  it("refuse un nom de classe inconnu au lieu de donner « Primaire »", () => {
    expect(getClassSection("Classe passerelle" as never)).toBe("Primaire"); // getClassSection ne change pas
    expect(knownStudentSection({ className: "Classe passerelle" })).toBeUndefined();
    expect(() => requireKnownStudentSection({ className: "Classe passerelle" })).toThrow(UnknownClassSectionError);
    expect(() => requireKnownStudentSection({ className: "Classe passerelle" })).toThrow("La section de la classe « Classe passerelle » est inconnue : rien n’a été enregistré.");
    expect(unknownClassSectionMessage("Classe passerelle")).toContain("Maternelle, Primaire, CTEB ou Secondaire");
  });

  it("prend la section enregistrée de la classe ou de sa parente", () => {
    const classes = [{ id: "p", name: "Classe passerelle", section: "CTEB" }, { id: "p-a", name: "Classe passerelle - A", parentClassId: "p" }];
    expect(knownStudentSection({ className: "Classe passerelle", classRecord: "p-a", classes })).toBe("CTEB");
    expect(knownStudentSection({ className: "Classe passerelle", classRecord: classes[0], classes })).toBe("CTEB");
  });

  it("garde la section déjà enregistrée à la modification seulement", () => {
    expect(knownStudentSection({ className: "Classe passerelle", previousSection: "Secondaire" })).toBe("Secondaire");
    expect(knownStudentSection({ className: "Classe passerelle", previousSection: "Inconnue" })).toBeUndefined();
  });
});

describe("passage d'année, réinscription et import", () => {
  it("refuse une classe active de section inconnue (avant : comptée « Primaire »)", () => {
    const classes = [{ id: "a", name: "1ère Primaire" }, { id: "b", name: "Classe passerelle", active: true }];
    expect(() => sectionsOfActiveClasses(classes)).toThrow("« Classe passerelle »");
    expect(() => importSections({ educationLevels: ["Maternelle"] }, classes)).toThrow(UnknownClassSectionError);
    expect(() => backfillSections({ educationLevels: ["Maternelle"] }, classes)).toThrow(UnknownClassSectionError);
  });

  it("ne compte jamais « Primaire » d'office pour une classe archivée inconnue", () => {
    const classes = [{ id: "m", name: "Maternelle 3" }, { id: "b", name: "Classe passerelle", active: false }];
    expect([...importSections({ educationLevels: ["Maternelle"] }, classes)]).toEqual(["Maternelle"]);
    expect([...backfillSections({ educationLevels: ["Maternelle"] }, classes)]).toEqual(["Maternelle"]);
  });

  it("garde les sections des classes habituelles et des classes à section enregistrée", () => {
    const classes = [{ id: "h", name: "4ème Humanité" }, { id: "s", name: "Classe passerelle", section: "CTEB" }, { id: "s-a", name: "Classe passerelle - A", parentClassId: "s" }];
    expect([...sectionsOfActiveClasses(classes)].sort()).toEqual(["CTEB", "Secondaire"]);
  });
});

describe("fiche élève : section envoyée au serveur", () => {
  it("n'envoie plus getClassSection(nom de la classe) comme section", () => {
    const source = readFileSync("src/components/students/StudentRecordDrawer.tsx", "utf8");
    expect(source).not.toContain("section: getClassSection(form.className)");
    expect(source).toContain("if (!studentSection) { setSaveError(unknownClassSectionMessage(form.className)); return; }");
  });
});

describe("inscription hors connexion", () => {
  const context = { classes: [
    { id: "c1", name: "1ère Primaire", operational: true },
    { id: "c2", name: "Classe passerelle", operational: true },
    { id: "c3", name: "Atelier", section: "Secondaire" },
    { id: "c3-a", name: "Atelier - A", parentClassId: "c3", operational: true },
  ] } as unknown as OfflineContext;

  it("trouve la section certaine, sinon la laisse à choisir", () => {
    expect(offlineEnrollmentSection(context, "c1")).toBe("Primaire");
    expect(offlineEnrollmentSection(context, "c3-a")).toBe("Secondaire");
    expect(offlineEnrollmentSection(context, "c2")).toBeUndefined();
  });

  it("montre le nom de l'élève dans la liste des opérations", () => {
    expect(offlineEnrollmentStudentName({ nom: " Kabila ", postnom: "Mutombo", prenom: "Aline" })).toBe("Kabila Mutombo Aline");
    expect(offlineEnrollmentStudentName(undefined)).toBe("");
    const panel = readFileSync("src/components/offline/OfflineQueuePanel.tsx", "utf8");
    expect(panel).toContain("offlineEnrollmentStudentName(operation.payload)");
    const form = readFileSync("src/components/offline/OfflineDraftForms.tsx", "utf8");
    expect(form).toContain('aria-label="Section de l\'élève"');
    expect(form).toContain("est inconnue : choisissez la section de l’élève (${UNKNOWN_SECTION_CHOICES})");
    expect(form).not.toContain("...(selectedClass.section ? { section: selectedClass.section } : {})");
  });
});

describe("fiche de l'Administrateur", () => {
  it("affiche « Toute l'école » comme section, sans rien enregistrer", () => {
    const admin = { role: "school_admin", section: undefined, sectionIds: [] };
    expect(personnelSectionsLabel(admin)).toBe(WHOLE_SCHOOL_SECTION_LABEL);
    expect(WHOLE_SCHOOL_SECTION_LABEL).toBe("Toute l'école");
    expect(admin.sectionIds).toEqual([]);
    expect(personnelSectionsLabel({ role: "study_director", sectionIds: ["Primaire", "CTEB"] })).toBe("Primaire, CTEB");
    expect(personnelSectionsLabel({ role: "parent", sectionIds: [] })).toBe("");
    expect(personnelSectionsLabel({ kind: "service", role: "school_admin", sectionIds: ["Maternelle"] })).toBe("Maternelle");
  });
});
