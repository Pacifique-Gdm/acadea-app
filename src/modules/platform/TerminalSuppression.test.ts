// Suppression complète d'un terminal (oui de Pacifique, option A, 21/12/2026) : écran du Super admin
// et mention « Terminal supprimé (n° de série) » sur les passages et présences gardés.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BiometricDeskPerson, BiometricPassageRow } from "../../services/provisioning";
import { buildDaySheet, deletedTerminalText } from "../biometrics/presenceDesk";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replaceAll("\r\n", "\n");
const platform = read("./PlatformModule.tsx");
const desk = read("../biometrics/PresenceDeskPage.tsx");
const sheet = read("../biometrics/StaffAttendanceSheet.tsx");
const server = read("../../../api/_lib/biometricSync.js");

const person: BiometricDeskPerson = { personType: "teacher", personId: "t1", name: "Enseignant Fictif", terminalNumber: "PER000001", fingerprintAt: null, cardAt: null, last: null, role: "teacher", jobTitle: null, gender: "M" };
const passage = (extra: Partial<BiometricPassageRow> = {}): BiometricPassageRow => ({
  id: "bp__1", personNumber: "PER000001", personType: "teacher", personId: "t1", localDate: "2026-12-21", localTime: "07:10", occurredAt: "2026-12-21T07:10:00+01:00",
  verification: "fingerprint", outcome: "present", flags: [], lateAfter: "07:30", terminalId: "term-old", terminalTime: null, clockDriftSeconds: 0, correctedLocalTime: null, resolution: null, ...extra,
});

describe("passages et présences d'un terminal supprimé", () => {
  it("mention « Terminal supprimé (n° de série) » ; rien quand le terminal existe", () => {
    expect(deletedTerminalText(passage({ deletedTerminalSerial: "SN-A-001" }))).toBe("Terminal supprimé (SN-A-001)");
    expect(deletedTerminalText(passage({ deletedTerminalSerial: "" }))).toBe("Terminal supprimé");
    expect(deletedTerminalText(passage({ deletedTerminalSerial: null }))).toBe("");
    expect(deletedTerminalText(passage())).toBe("");
  });

  it("la présence reste comptée dans la fiche du jour (écran et PDF), avec la mention dans l'origine à l'écran", () => {
    const [row] = buildDaySheet([person], [passage({ deletedTerminalSerial: "SN-A-001" })]).rows;
    expect(row).toMatchObject({ state: "present", time: "07:10", origin: "Empreinte · Terminal supprimé (SN-A-001)" });
    const [normal] = buildDaySheet([person], [passage()]).rows;
    expect(normal.origin).toBe("Empreinte");
    // Point C (22/12/2026, demande de Pacifique) : plus de colonne « Origine » dans le PDF ; la mention reste à l'écran.
    expect(sheet).toContain('<td className="px-3 py-2"><OriginText row={row} /></td>');
    expect(sheet).toMatch(/const OriginText = [^]*?: row\.origin\}<\/small>;/);
    expect(read("../../utils/attendancePdf.ts")).not.toContain('header: "Origine"');
  });

  it("écran des passages : la mention sur téléphone, dans le tableau et sur les passages à vérifier", () => {
    expect(desk.match(/deletedTerminalText\(passage\)/g)?.length).toBeGreaterThanOrEqual(4);
    expect(desk).toContain('<Line label="Terminal">{deletedTerminalText(passage)}</Line>');
  });
});

describe("écran du Super admin : bouton « Supprimer » d'un terminal", () => {
  it("même phrase que le serveur, exacte, sans tolérance", () => {
    expect(platform).toContain('const TERMINAL_DELETE_PHRASE = "SUPPRIMER CE TERMINAL";');
    expect(server).toContain('export const DELETE_TERMINAL_CONFIRMATION = "SUPPRIMER CE TERMINAL";');
    expect(server).toContain("if (confirmation !== DELETE_TERMINAL_CONFIRMATION) throw refuse(400");
    expect(platform).toContain("disabled={terminalDeleteLoading || terminalDeleteConfirmation !== TERMINAL_DELETE_PHRASE}");
    expect(platform).toContain("terminalDeleteConfirmation !== TERMINAL_DELETE_PHRASE) return;");
  });

  it("bouton rouge sur la carte, fenêtre avec ✕, phrase claire, question Non / Oui côte à côte (décision de Pacifique, 24/12/2026)", () => {
    expect(platform).toMatch(/<button onClick=\{\(\) => openDeleteTerminalDialog\(terminal\)\} className="terminal-action terminal-actions__delete rounded bg-red-600[^"]*text-white[^"]*"[^>]*>Supprimer<\/button>/);
    const dialog = platform.slice(platform.indexOf("{terminalDeleteTarget && ("), platform.indexOf("{schoolDeleteTarget && ("));
    expect(dialog).toContain('<AdminDrawer title="Supprimer le terminal" onClose={closeDeleteTerminalDialog} closeLabel="Annuler la suppression du terminal">');
    expect(dialog).toContain("et sa clé seront supprimés définitivement. Tous ses passages et toutes les présences déjà enregistrées sont gardés");
    expect(dialog).toContain('<ButtonBar className="grid grid-cols-2 gap-2">');
    expect(dialog).toContain(">\n                Non\n              </button>");
    expect(dialog).toContain('<ButtonLoading busy={terminalDeleteLoading} label="Suppression du terminal…" shortLabel="Suppression…">{"Oui"}</ButtonLoading>');
    expect(dialog).toContain('{terminalDeleteLoading && <StatusLoading label="Suppression du terminal…" className="text-sm text-slate-600" />}');
    expect(dialog).toContain('Le terminal « <span className="[-webkit-hyphens:none] [hyphens:none]">{terminalDeleteTarget.name}</span> » (n° de série <span className="whitespace-nowrap [-webkit-hyphens:none] [hyphens:none]">{terminalDeleteTarget.serialNumber}</span>)');
  });

  it("texte du cadre rouge justifié, coupures de mots en français, nom et numéro de série jamais coupés", () => {
    const dialog = platform.slice(platform.indexOf("{terminalDeleteTarget && ("), platform.indexOf("{schoolDeleteTarget && ("));
    expect(dialog).toContain("<p data-terminal-delete-warning>"); // Règle commune du 25/12/2026 (textesJustifies.css).
    expect(dialog).toContain('<span className="[-webkit-hyphens:none] [hyphens:none]">{terminalDeleteTarget.name}</span>');
    expect(dialog.match(/<span className="whitespace-nowrap \[-webkit-hyphens:none\] \[hyphens:none\]">\{terminalDeleteTarget\.serialNumber\}<\/span>/g)).toHaveLength(2);
  });

  it("après la suppression : terminal retiré de l'écran sans rien réécrire dans la base (numéro de série libéré)", () => {
    expect(platform).toContain('await manageTerminal({ action: "terminal-delete", terminalId: terminal.id, confirmation: terminalDeleteConfirmation });');
    expect(platform).toContain("updateData({ biometricTerminals: data.biometricTerminals.filter((item) => item.id !== terminal.id) }, { persist: false });");
  });
});
