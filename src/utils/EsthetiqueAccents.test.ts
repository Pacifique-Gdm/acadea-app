import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { confirmationMatches } from "../../api/_lib/confirmationPhrase.js";
// @ts-expect-error -- code JS du serveur, sans fichier de types
import { LOGIN_IMAGE_RESET_CONFIRMATION, validateLoginImageRequest } from "../../api/_lib/loginImage.js";
import { canConfirmAdminRemoval } from "./adminRemoval";
import { isExactParentStudentUnlinkConfirmation } from "./parentStudentLink";
import { YEAR_CONFIRMATIONS } from "../services/coordinationSchoolYears";

// Accents (décision de Pacifique, 5/12/2026) : phrases de confirmation AFFICHÉES avec accents,
// mais acceptées aussi tapées sans accents, à l'écran ET au serveur ; toute autre phrase refusée.
// Et les messages du serveur montrés aux utilisateurs écrits avec leurs accents.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Phrases de confirmation : avec ou sans accents", () => {
  it("la fonction commune accepte la phrase avec accents et sans accents, refuse toute autre phrase", () => {
    expect(confirmationMatches("SUPPRIMER ÉCOLE", "SUPPRIMER ÉCOLE")).toBe(true);
    expect(confirmationMatches("SUPPRIMER ECOLE", "SUPPRIMER ÉCOLE")).toBe(true);
    expect(confirmationMatches("CLOTURER LES ANNEES SCOLAIRES", "CLÔTURER LES ANNÉES SCOLAIRES")).toBe(true);
    for (const wrong of ["SUPPRIMER", "SUPPRIMER ECOLES", "SUPPRIMER L'ÉCOLE", "", "SUPPRIMER  ÉCOLE"]) {
      expect(confirmationMatches(wrong, "SUPPRIMER ÉCOLE"), wrong).toBe(false);
    }
    expect(confirmationMatches(undefined, "SUPPRIMER ÉCOLE")).toBe(false);
    expect(confirmationMatches("", "")).toBe(false);
  });

  it("le code de la fonction n'a que des caractères simples (il marche même lu sans encodage)", () => {
    const code = read("../../api/_lib/confirmationPhrase.js").split("\n").filter((line) => !/^\s*(\/\/|\/\*\*|\*)/.test(line)).join("\n");
    expect([...code].every((char) => char.charCodeAt(0) < 128)).toBe(true);
  });

  it("côté serveur : accepte avec et sans accents, refuse une phrase fausse", () => {
    expect(validateLoginImageRequest({ mode: "reset", confirmation: LOGIN_IMAGE_RESET_CONFIRMATION })).toEqual({ imageDataUrl: "" });
    expect(validateLoginImageRequest({ mode: "reset", confirmation: "REVENIR A L'IMAGE D'ORIGINE" })).toEqual({ imageDataUrl: "" });
    expect(validateLoginImageRequest({ mode: "reset", confirmation: "REVENIR A L'IMAGE" })).toEqual({ error: "Confirmation exacte requise." });
    const school = read("../../api/manage-school.js");
    expect(school).toContain('const SCHOOL_DELETE_CONFIRMATION = "SUPPRIMER ÉCOLE";');
    expect(school).toContain("confirmationMatches(body.confirmation, SCHOOL_DELETE_CONFIRMATION)");
    expect(school).not.toContain('"SUPPRIMER ECOLE"');
    expect(read("../../api/_lib/coordinationSchoolYearsHandler.js")).toContain('{ close: "CLÔTURER LES ANNÉES SCOLAIRES", reactivate: "RÉACTIVER LES ANNÉES SCOLAIRES" }');
    expect(read("../../api/_lib/archivedStudentsImport.js")).toContain('export const ARCHIVED_IMPORT_CONFIRMATION = "IMPORTER LES ÉLÈVES";');
  });

  it("côté écran : accepte avec et sans accents, refuse une phrase fausse ; phrases affichées avec accents", () => {
    expect(isExactParentStudentUnlinkConfirmation("DÉLIER À CET ÉLÈVE")).toBe(true);
    expect(isExactParentStudentUnlinkConfirmation("DELIER A CET ELEVE")).toBe(true);
    expect(isExactParentStudentUnlinkConfirmation("DELIER CET ELEVE")).toBe(false);
    expect(canConfirmAdminRemoval("SUPPRIMER ADMINISTRATEUR")).toBe(true);
    expect(canConfirmAdminRemoval("SUPPRIMER")).toBe(false);
    expect(YEAR_CONFIRMATIONS).toEqual({ close: "CLÔTURER LES ANNÉES SCOLAIRES", reactivate: "RÉACTIVER LES ANNÉES SCOLAIRES" });
    const platform = read("../modules/platform/PlatformModule.tsx");
    expect(platform).toContain('placeholder="SUPPRIMER ÉCOLE"');
    expect(platform).not.toContain("SUPPRIMER ECOLE");
    expect(read("../components/students/ArchivedStudentsImportDrawer.tsx")).toContain(`placeholder="CONFIRMER LE PASSAGE D'ANNÉE"`);
  });
});

describe("Messages du serveur avec accents", () => {
  it("les messages montrés aux utilisateurs sont accentués", () => {
    const account = read("../../api/provision-school-account.js");
    for (const text of ["École introuvable.", "Action refusée pour cette école.", "Nom, téléphone et e-mail sont requis.", "Méthode non autorisée."]) expect(account).toContain(text);
    for (const text of ["Ecole introuvable.", "Action refusee", "Methode non autorisee"]) expect(account).not.toContain(text);
    expect(read("../../api/send-parent-message.js")).toContain("Année scolaire requise.");
    expect(read("../../api/send-school-message.js")).toContain("Message non envoyé. Veuillez réessayer.");
  });
});
