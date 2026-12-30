// Présence manuelle par classe et barre des Sanctions (23/12/2026, demande de Pacifique).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AttendanceRecord, Student } from "../../types";
import { ManualAttendanceClassDrawer } from "./ManualAttendanceClassDrawer";
import { DisciplineStatus } from "./DisciplineStatus";
import { MANUAL_STATUSES, canSaveManual, checkedCountLabel, nextChecked, savedMessage } from "./manualAttendance";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const lire = (chemin: string) => readFileSync(new URL(chemin, import.meta.url), "utf8");
const tiroirSource = lire("./ManualAttendanceClassDrawer.tsx");
const presenceSource = lire("./DisciplineAttendanceDrawer.tsx");
const portailSource = lire("../../modules/discipline/DisciplinePortal.tsx");

const eleve = (id: string, nom: string, prenom: string) => ({ id, schoolId: "e", schoolYearId: "a", nom, postnom: "Essai", prenom, matricule: `M-${id}`, className: "1ère année primaire" }) as unknown as Student;
const eleves = [eleve("1", "Banza", "Ruth"), eleve("2", "Ilunga", "Jean"), eleve("3", "Kabeya", "Grâce")];
const rendreTiroir = (students: Student[], existingRecords = new Map<string, AttendanceRecord>()) => renderToStaticMarkup(createElement(ManualAttendanceClassDrawer, {
  title: "1ère année primaire", students, todayKey: "2026-12-23", existingRecords,
  onSave: async () => ({ created: 0, existing: 0, failed: 0 }), onClose: () => undefined, onSaved: () => undefined, absenceAllowed: () => true,
}));

describe("présence manuelle : cases du tiroir", () => {
  it("« Tout cocher » coche tous les élèves de la classe, même ceux décochés à la main", () => {
    expect(nextChecked(["2"], { type: "all", ids: ["1", "2", "3"] })).toEqual(["1", "2", "3"]);
    expect(tiroirSource).toContain(`onClick={() => setChecked((current) => nextChecked(current, { type: "all", ids: allIds }))}`);
  });
  it("« Tout décocher » vide la liste ; un clic sur un élève le coche puis le décoche", () => {
    expect(nextChecked(["1", "2", "3"], { type: "none" })).toEqual([]);
    expect(nextChecked(["1"], { type: "toggle", id: "2" })).toEqual(["1", "2"]);
    expect(nextChecked(["1", "2"], { type: "toggle", id: "1" })).toEqual(["2"]);
    expect(tiroirSource).toContain(`onClick={() => setChecked((current) => nextChecked(current, { type: "none" }))}`);
  });
  it("compteur au singulier et au pluriel, chiffres séparés par une espace", () => {
    expect(checkedCountLabel(0)).toBe("0 élève coché");
    expect(checkedCountLabel(1)).toBe("1 élève coché");
    expect(checkedCountLabel(12)).toBe("12 élèves cochés");
    expect(savedMessage({ created: 12, existing: 0, failed: 0 })).toBe("12 présences enregistrées.");
    expect(savedMessage({ created: 1, existing: 2, failed: 0 })).toBe("1 présence enregistrée. 2 présences déjà enregistrées, gardées telles quelles.");
  });
});

describe("présence manuelle : tiroir de la classe", () => {
  const html = rendreTiroir(eleves);
  it("« Enregistrer » grisé tant qu'aucun élève n'est coché", () => {
    expect(canSaveManual(0, false)).toBe(false);
    expect(canSaveManual(3, false)).toBe(true);
    expect(canSaveManual(3, true)).toBe(false);
    expect(html).toMatch(/<button type="button" class="primary-button[^"]*" disabled="" data-presence-manuelle-enregistrer/);
    expect(html).toContain("0 élève coché");
  });
  it("pied fixe « Annuler » | « Enregistrer » moitié-moitié ; en-tête fixe avec compteur et Tout cocher / Tout décocher", () => {
    expect(html).toMatch(/data-drawer-foot[^>]*><div class="grid min-w-0 gap-2"><div class="grid min-w-0 grid-cols-2 gap-2" data-presence-manuelle-pied="true" data-button-bar=""><button[^>]*>Annuler<\/button><button[^>]*>.*Enregistrer/);
    expect(html).toMatch(/data-drawer-toolbar[^>]*>.*data-presence-manuelle-compteur.*Tout cocher.*Tout décocher/);
    expect(tiroirSource).toContain(`width="full"`);
  });
  it("tous les élèves de la classe, rangés par nom, case de 44 px à droite, ligne entière cliquable, nom long coupé proprement", () => {
    expect(html.match(/data-presence-manuelle-eleve/g)).toHaveLength(3);
    expect(html.indexOf("Banza")).toBeLessThan(html.indexOf("Ilunga"));
    expect(html).toMatch(/<label class="flex min-h-\[44px\][^"]*cursor-pointer[^"]*" data-presence-manuelle-eleve="true"><span class="min-w-0 flex-1"><span class="block truncate/);
    expect(html).toContain('<span class="flex h-11 w-11 shrink-0 items-center justify-center"><input type="checkbox"');
  });
  it("date, statut et motif sous la liste, dans le tiroir ; plus dans la carte", () => {
    expect(html.indexOf("data-presence-manuelle-liste")).toBeLessThan(html.indexOf("data-presence-manuelle-champs"));
    for (const texte of [">Date<", ">Statut<", ">Motif<", "Présent", "Choisir le motif"]) expect(html).toContain(texte);
    const carte = presenceSource.slice(presenceSource.indexOf("Présence manuelle exceptionnelle"), presenceSource.indexOf("<ManualAttendanceClassDrawer"));
    expect(carte).toContain("data-presence-manuelle-choix-classe");
    expect(carte).not.toMatch(/type="date"|aria-label="Motif"|aria-label="Statut"|> Enregistrer|Classe ou élève/);
  });
  it("classe sans élève : message clair, Tout cocher grisé", () => {
    const vide = rendreTiroir([]);
    expect(vide).toContain("Aucun élève dans cette classe pour l&#x27;année en cours.");
    expect(vide).toMatch(/disabled="">Tout cocher<\/button>/);
  });
  it("élève déjà marqué ce jour-là : indiqué, et sa présence n'est jamais remplacée", () => {
    const deja = rendreTiroir(eleves, new Map([["2__2026-12-23", { id: "x", studentId: "2", attendanceDate: "2026-12-23", status: "late" } as AttendanceRecord]]));
    expect(deja).toContain("Déjà marqué : Retard");
    // 26/12/2026 (Pacifique) : le mot suit le sexe de l'élève.
    for (const [sexe, mots] of [["F", ["Présente", "Absente", "Excusée"]], ["M", ["Présent", "Absent", "Excusé"]]] as const)
      (["present", "absent", "excused"] as const).forEach((status, rang) => expect(rendreTiroir(eleves.map((eleve) => ({ ...eleve, sexe })), new Map([["2__2026-12-23", { id: "x", studentId: "2", attendanceDate: "2026-12-23", status } as AttendanceRecord]]))).toContain(`Déjà marqué : ${mots[rang]}<`));
    expect(tiroirSource).toContain(`setConfirmation({ kind: "existing", existing, others: checked.length - existing })`);
    expect(tiroirSource).toContain("void save(checked.filter((id) => !alreadyMarked.has(id)))");
    expect(portailSource).toContain("if (existingAttendanceIds.has(recordId)) {");
    expect(portailSource).toContain('source: "manual",');
  });
  it("chargement officiel, confirmation à la fermeture, erreur avec les cases gardées, message puis fermeture", () => {
    // 26/12/2026 (Pacifique) : la liste déjà connue ne disparaît plus pendant la lecture d'un jour.
    expect(tiroirSource).toContain('{loadingDate && <StatusLoading label="Chargement des présences du jour…"');
    expect(tiroirSource).not.toContain("LoadingSkeleton");
    expect(tiroirSource).toContain(`if (checked.length > 0) setConfirmation({ kind: "close" });`);
    expect(tiroirSource).toContain("Les élèves restent cochés : réessayez.");
    expect(tiroirSource).toMatch(/onSaved\(savedMessage\(result\)\);\r?\n\s*onClose\(\);/);
    expect(tiroirSource).not.toMatch(/setChecked\(\[\]\);\s*setError/);
  });

  it("retour d'un seul niveau : ✕, Retour du téléphone et « Annuler » ferment d'abord la question seule", () => {
    expect(tiroirSource).toContain('import { BackLevel } from "../ui/drawerLevel";');
    expect(tiroirSource).toContain("<BackLevel open={Boolean(confirmation)} close={() => setConfirmation(null)} />");
    expect(tiroirSource).toContain("onClose={requestClose} locked={saving} asksBeforeClose");
    expect(tiroirSource).toContain("if (confirmation) { setConfirmation(null); return; }");
  });
});

describe("Sanctions : barre du haut", () => {
  const html = renderToStaticMarkup(createElement(DisciplineStatus, { sanctions: [], students: [], onNewSanction: () => undefined, onOpenStudent: () => undefined, onExportPdf: async () => undefined }));
  it("« Nouvelle sanction » seul sur sa ligne, pleine largeur, au-dessus", () => {
    expect(html).toMatch(/<button class="primary-button w-full[^"]*" type="button" data-sanctions-nouvelle="true">.*Nouvelle sanction<\/button><div class="grid[^"]*" data-sanctions-barre/);
  });
  it("recherche, Tous, Toutes les classes et PDF sur UNE ligne, « PDF » écrit ; au téléphone, la recherche seule puis la barre commune (24/12/2026)", () => {
    const barre = html.slice(html.indexOf("data-sanctions-barre"));
    expect(barre).toMatch(/^data-sanctions-barre="true">(<input[^>]*>)(<select[^>]*>.*?<\/select>)(<select[^>]*>.*?<\/select>)(<button[^>]*>.*?<\/button>)<\/div>/);
    expect(html).toMatch(/class="grid min-w-0 grid-cols-1 items-stretch gap-2 sm:grid-cols-\[minmax\(0,0\.9fr\)_minmax\(0,0\.85fr\)_minmax\(0,1\.25fr\)_auto\][^"]*md:grid-cols-\[minmax\(0,1fr\)_minmax\(0,12rem\)_minmax\(0,12rem\)_auto\]/);
    expect(html).toMatch(/class="pdf-export-button shrink-0" type="button" title="PDF"><svg[^]*?<\/svg> PDF<\/button>/);
    const source = lire("./DisciplineStatus.tsx");
    expect(source).toMatch(/aria-label="Rechercher nom ou matricule"\s*\/>\s*<ButtonBar phoneOnly>[^]*aria-label="Statut de la sanction"[^]*aria-label="Classe"(?:(?!<\/ButtonBar>)[^])*<PdfButton [^\n]*busy=\{pdf\.isPending\("export"\)\} \/>\s*<\/ButtonBar>\s*<\/div>/);
    expect(source).toContain(`{compact ? "Classes" : "Toutes les classes"}`);
    expect(source).toContain(`{compact ? "En cours" : "Sanction en cours"}`);
  });
});

describe("règle définitive des présences manuelles (25/12/2026)", () => {
  it("seulement « Présent » ou « Absent » ; l'heure de la saisie ne crée jamais un retard", () => {
    expect([...MANUAL_STATUSES]).toEqual(["present", "absent"]);
    const portal = readFileSync("src/modules/discipline/DisciplinePortal.tsx", "utf8");
    expect(portal).toContain("const resolvedStatus = input.status;");
    expect(portal).not.toContain("resolveAttendanceStatusForArrival");
    expect(readFileSync("src/components/offline/OfflineDraftForms.tsx", "utf8")).not.toContain('value="late"');
  });
});
