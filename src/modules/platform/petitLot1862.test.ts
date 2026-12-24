// Petit lot d'affichage 1.86.2 (terminal, présence, personnel, import Excel) : cinq défauts vus à 320 px et à l'horizontale.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { lastTerminalSend } from "../biometrics/presenceDesk";
import { sexToVerifyMessage } from "../../components/ui/SexToVerifyMark";

const NBSP = String.fromCharCode(0xa0);
const read = (path: string) => readFileSync(path, "utf8");

describe("petit lot 1.86.2", () => {
  it("1. Matricule en lecture seule : un texte qui passe à la ligne entre les mots, plus une case de saisie coupée", () => {
    const source = read("src/modules/menu/PersonnelDrawerContent.tsx");
    expect(source).toContain('value={profile?.matricule || "Attribué automatiquement à l’enregistrement"} readOnly');
    const field = source.slice(source.indexOf("function NativeField"), source.indexOf("/** Recherche dans la liste du personnel"));
    expect(field).toMatch(/if \(readOnly\) return <div[^\n]*role="textbox" aria-readonly="true" aria-label=\{label\}[^\n]*whitespace-normal break-words/);
    // Jamais de coupure au milieu d'un mot : pas de « break-all » ni d'« anywhere ».
    expect(field).not.toMatch(/break-all|overflow-wrap:anywhere|wrap-anywhere|truncate/);
  });

  it("2. « Annuler | Enregistrer le terminal » : 50/50 à toutes les tailles, même hauteur (téléphone : barre commune, 24/12/2026)", () => {
    const source = read("src/modules/platform/PlatformModule.tsx");
    const block = source.slice(source.indexOf("data-terminal-form-actions") - 60, source.indexOf("Enregistrer le terminal</span>") + 60);
    expect(block).toContain('<ButtonBar className="grid grid-cols-2 gap-2" data-terminal-form-actions>');
    expect(block).not.toContain("sm:grid-cols-2");
    expect(block).toContain('className="secondary-button h-full w-full justify-center whitespace-normal');
    // Téléphone : icône au-dessus du texte, pour que « Enregistrer » ne dépasse pas du bouton à 320 px.
    expect(block).toContain('className="primary-button h-full w-full flex-col justify-center gap-1 whitespace-normal px-2 text-center sm:flex-row');
  });

  it("3. « aucun envoi reçu » seulement s'il n'y a vraiment aucun passage (terminal supprimé : passages gardés, fiche partie)", () => {
    expect(lastTerminalSend([], 0)).toEqual({ lastSync: null, nothingReceived: true });
    expect(lastTerminalSend([], 1)).toEqual({ lastSync: null, nothingReceived: false });
    expect(lastTerminalSend([{ lastSyncAt: null }], 2)).toEqual({ lastSync: null, nothingReceived: false });
    expect(lastTerminalSend([{ lastSyncAt: "2026-12-21T07:00:00Z" }, { lastSyncAt: "2026-12-21T08:30:00Z" }, { lastSyncAt: null }], 0))
      .toEqual({ lastSync: "2026-12-21T08:30:00Z", nothingReceived: false });
    for (const path of ["src/modules/biometrics/PresenceDeskPage.tsx", "src/modules/biometrics/StaffAttendanceSheet.tsx"]) {
      const source = read(path);
      expect(source).toContain("lastTerminalSend(overview?.terminals ?? [], passages.length)");
      expect(source).toMatch(/: nothingReceived \? "aucun envoi (du terminal )?reçu" : ""\]/);
    }
  });

  it("4. bouton « Ouvrir « Élèves à placer » (1) » : seul « Ouvrir » peut passer au-dessus, jamais « (1) » seul", () => {
    const drawer = read("src/components/students/ImportStudentsDrawer.tsx");
    expect(drawer).toContain("whitespace-normal text-center\" onClick={onOpenToPlace}>{`Ouvrir «\\u00a0Élèves\\u00a0à\\u00a0placer\\u00a0»\\u00a0(${toPlace})`}</button>");
  });

  // 23/12/2026 (« Sexe obligatoire ») : l'alerte « sans sexe renseigné » est remplacée par le message « sexe à vérifier ».
  it("5. message orange « sexe à vérifier » : guillemets jamais seuls en bout de ligne", () => {
    const notice = sexToVerifyMessage("student", 1);
    expect(notice).toContain(`«${NBSP}Masculin${NBSP}» par défaut${NBSP}:`);
    expect(notice).not.toMatch(/« | »/);
  });
});
