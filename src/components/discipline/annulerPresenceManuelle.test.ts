// « Annuler » dans les deux présences manuelles (26/12/2026) : ferme la saisie en cours, ne touche jamais ce qui est déjà enregistré.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const tiroir = lire("./ManualAttendanceClassDrawer.tsx"), personnel = lire("../../modules/biometrics/StaffManualAttendance.tsx"), fiche = lire("../../modules/biometrics/StaffAttendanceSheet.tsx");

describe("« Annuler » ne perd rien d'enregistré", () => {
  it("élèves : aucun enregistrement ni effacement ; des élèves cochés, une question d'abord", () => {
    expect(tiroir).toMatch(/onClick=\{requestClose\} disabled=\{saving\}>Annuler</);
    const fermer = tiroir.slice(tiroir.indexOf("function requestClose()"), tiroir.indexOf("function requestSave()"));
    expect(fermer).toContain("if (saving) return;");
    expect(fermer).toContain(`if (checked.length > 0) setConfirmation({ kind: "close" });`);
    for (const interdit of ["onSave", "save(", "delete", "setLoaded", "existingRecords"]) expect(fermer).not.toContain(interdit);
  });
  it("personnel : ferme seulement la saisie ; impossible pendant un enregistrement", () => {
    expect(personnel).toMatch(/disabled=\{busy\} onClick=\{onCancel\}>Annuler</);
    expect(fiche).toContain("onCancel={() => { setManualError(null); setManualOpen(false); }}");
  });
});
