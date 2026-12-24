// « Empreintes et Cartes : onglets et listes » (demande de Pacifique, 23/12/2026) : une rangée de 4 petits onglets
// fixes, un seul contenu par onglet, liste rangée par numéro, cartes de 2 lignes, aucune fonction ni aucun droit changé.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { byTerminalNumber, searchText } from "./presenceDesk";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
const desk = read("./PresenceDeskPage.tsx");

describe("onglets : une seule rangée fixe en haut, seul le contenu défile", () => {
  it("rangée collée en haut du tiroir, en ligne (jamais 2 × 2), alignée à gauche sur ordinateur", () => {
    expect(desk).toContain('<div className="sticky -top-4 z-20 -mt-4 border-b border-slate-200 bg-white pt-4"><ButtonBar role="tablist" aria-label="Parties de l\'écran" data-presence-tabs className="flex min-w-0 gap-1">');
    expect(desk).not.toContain("grid-cols-2 sm:grid-cols-4");
    // Téléphone : chaque onglet prend sa place (flex-auto) ; nom et nombre sur une ligne, taille normale partout (24/12/2026).
    expect(desk).toMatch(/flex-auto items-center justify-center gap-1\.5 [^"]*text-sm [^"]*min-\[480px\]:flex-none/);
    expect(desk).toContain('<span className="whitespace-nowrap">{tab.short}</span>');
  });

  it("noms courts : Numéros, Passages, À traiter, Préparer ; pastille rouge seulement s'il reste quelque chose à traiter", () => {
    for (const short of ['short: "Numéros"', 'short: "Passages"', 'short: "À traiter"', 'short: "Préparer"']) expect(desk).toContain(short);
    expect(desk).toContain("? tab.count > 0 && <span className=\"inline-flex min-w-[1.25rem] justify-center rounded-full bg-red-600");
    expect(desk).toContain("aria-label={`${tab.title}, ${tab.detail}`}");
  });

  it("chaque onglet n'affiche que son contenu ; plus de défilement vers une partie", () => {
    for (const key of ["pending", "numbers", "passages"]) expect(desk).toContain(`{active === "${key}" && <div`);
    expect(desk).toContain('{active === "export" && terminalExport ? <TerminalExportPanel {...terminalExport} people={people} /> : <>');
    expect(desk).not.toMatch(/scrollIntoView|sections\.current/);
    // Avant tout choix : « À traiter » s'il reste quelque chose, sinon « Numéros ».
    expect(desk).toContain('const active: TabKey = chosen ?? (pendingCount > 0 ? "pending" : "numbers");');
  });

  it("aucun bouton « Actualiser » en texte", () => {
    expect(desk).not.toMatch(/>\s*Actualiser\s*</);
  });
});

describe("liste « Numéros »", () => {
  it("rangée par numéro, « Sans matricule » en premier", () => {
    const people = [
      { name: "B", terminalNumber: "PER000010" }, { name: "Z", terminalNumber: null }, { name: "A", terminalNumber: "PER000002" },
      { name: "C", terminalNumber: "PER000001" }, { name: "Y", terminalNumber: null },
    ];
    expect([...people].sort(byTerminalNumber).map((person) => person.terminalNumber ?? person.name)).toEqual(["Y", "Z", "PER000001", "PER000002", "PER000010"]);
    expect(desk).toContain("const sortedPeople = useMemo(() => [...people].sort(byTerminalNumber), [people]);");
  });

  it("recherche par nom (sans accents) ou par matricule (avec ou sans tirets)", () => {
    expect(searchText("  Kabéya NGALULA ")).toBe("kabeya ngalula");
    expect(desk).toContain('placeholder="Nom ou matricule" aria-label="Rechercher par nom ou matricule"');
    expect(desk).toContain('searchText(person.terminalNumber ?? "").includes(needle.replace(/[^a-z0-9]/g, ""))');
  });

  it("téléphone : carte de 2 lignes (nom et numéro, puis fonction et pastilles) ; plus de « aucun passage compté »", () => {
    expect(desk).toContain('<div className="flex min-w-0 items-start justify-between gap-2"><b className="min-w-0 text-sm text-ink">{person.name}</b><NumberCell person={person} small /></div>');
    expect(desk).toContain('{lastShort(person) && <span className="whitespace-nowrap">Dernier passage : {lastShort(person)}</span>}');
    expect(desk).not.toContain("dernier passage : {lastPassageText(person)}");
    expect(desk).not.toContain("aucun passage compté");
  });

  it("ordinateur : colonne « Dernier passage » = « — » sans passage", () => {
    expect(desk).toContain('<td className="whitespace-nowrap px-3 py-2">{lastShort(person) ?? "—"}</td>');
  });
});

describe("textes", () => {
  it("« Ce numéro n'est le matricule d'aucune personne de l'école »", () => {
    expect(desk).toContain("Ce numéro n'est le matricule d'aucune personne de l'école");
    expect(desk).not.toContain("n'est le matricule de personne dans l'école");
  });
});

describe("droits identiques", () => {
  const root = new URL("../../", import.meta.url);
  const src = (path: string) => readFileSync(new URL(path, root), "utf8");
  it("Directeur de discipline : élèves, sans « Préparer » ; Administrateur et Secrétaire : personnel, avec « Préparer »", () => {
    expect(src("modules/discipline/DisciplinePortal.tsx")).toContain('<PresenceDeskPage schoolId={school.id} scope="students" />');
    expect(src("modules/menu/MenuModule.tsx")).toContain('if (sectionId === "biometrics" && canReadAdmin) return <PresenceDeskPage schoolId={school.id} scope="personnel" terminalExport={');
    expect(src("modules/secretary/SecretaryMenuModule.tsx")).toContain('terminalExport={user.role === "secretary" ? {');
  });

  it("titre court sur téléphone (« Empreintes et Cartes »), titre complet à partir de 640 px", () => {
    expect(src("components/ui/AdminDrawer.tsx")).toContain('{shortTitle ? <><span className="sm:hidden">{shortTitle}</span><span className="hidden sm:inline">{title}</span></> : title}');
    expect(src("modules/discipline/DisciplinePortal.tsx")).toContain('<AdminDrawer title="Empreintes et Cartes · Élèves" width="full" shortTitle="Empreintes et Cartes"');
    expect(src("modules/secretary/SecretaryMenuModule.tsx")).toContain('{biometricView && <AdminDrawer shortTitle="Empreintes et Cartes" title={biometricView === "menu"');
    expect(src("modules/menu/MenuModule.tsx")).toContain('shortTitle={activeMenuSection === "biometrics" ? "Empreintes et Cartes" : undefined}');
  });
});
