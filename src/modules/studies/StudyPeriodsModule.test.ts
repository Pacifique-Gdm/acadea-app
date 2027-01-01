import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("Périodes & tranches horaires — présentation", () => {
  const source = readFileSync(
    new URL("./StudyPeriodsModule.tsx", import.meta.url),
    "utf8",
  );

  it("ne répète pas le titre déjà porté par le drawer", () => {
    expect(source).not.toContain("<h2");
    expect(source).not.toContain(">Périodes & tranches horaires</");
  });

  it("affiche le bouton d'ajout sur toute la largeur", () => {
    expect(source).toContain(
      'className="primary-button w-full justify-center"',
    );
    expect(source).toContain("Ajouter une période");
  });

  it("rend l'éditeur avant le bouton d'ajout et conserve une fermeture explicite", () => {
    expect(source).toContain('data-testid="period-editor"');
    expect(source.indexOf('data-testid="period-editor"')).toBeLessThan(source.indexOf('>Ajouter une période</button>'));
    expect(source).toContain('setEditorOpen(false); setEditing(undefined); }}>Annuler</button>');
  });

  it("présente chaque période verticalement avec deux actions équilibrées", () => {
    expect(source).toContain('className="grid min-w-0 gap-2');
    expect(source).toContain('className="grid grid-cols-2 gap-2"');
    expect(source).toContain("studyVacationLabels");
    expect(source).toContain("periodTypeLabel(item.type)");
  });

  it("sélectionne une, plusieurs ou toutes les classes et leurs jours configurés", () => {
    expect(source).toContain("useMemo(() => data.classes, [data.classes])");
    expect(source).not.toContain("logicalStudyClasses(data.classes, data.sourceClasses)");
    expect(source).toContain("Toutes les classes");
    expect(source).toContain("setSelectedIds");
    expect(source).toContain("schoolDays.map");
    expect(source).toContain("saveStudyClassDayVacations");
    expect(source).toContain("periodTargetPairs");
    expect(source).toContain("classHasEstablishedEntries");
    expect(source).toContain("REMPLACER LES VACATIONS");
    expect(source).toContain('role="alert"');
    expect(source).toContain('value={dayDraft[item.id]?.[day] ?? studyDayVacation(item, day)}');
  });
});

describe("Périodes : boutons sans classe cochée et nom de chaque champ (01/01/2027)", () => {
  const source = readFileSync(new URL("./StudyPeriodsModule.tsx", import.meta.url), "utf8");
  const between = (from: string, to: string) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

  it("sans classe cochée, les deux boutons répondent : rien n'est enregistré ni ouvert, la phrase s'affiche", () => {
    expect(source).toContain('const NO_CLASS = "Choisissez d’abord au moins une classe.";');
    const save = between("async function saveClassVacations()", "setBusy(true)");
    expect(save).toContain("if (!selectedClasses.length) return setVacationError(NO_CLASS);");
    expect(save).not.toContain("await ");
    const add = between("function add()", "function edit(");
    expect(add.indexOf("if (!selectedClasses.length) return setAddError(NO_CLASS);")).toBeLessThan(add.indexOf("edit();"));
    expect(add).toContain("if (!selectedClasses.length)");
  });
  it("les deux boutons ne sont bloqués que pendant un enregistrement", () => {
    expect(source).not.toContain("disabled={!selectedClasses.length}");
    expect(source).not.toContain("busy || !selectedClasses.length");
    expect(source).toContain("disabled={busy} onClick={add}>Ajouter une période</button>");
    expect(source).toContain("disabled={busy} onClick={() => void saveClassVacations()}");
  });
  it("un nom au-dessus de chaque champ de la période", () => {
    const editor = between('data-testid="period-editor"', "MODIFIER CETTE PÉRIODE");
    for (const name of ["Vacation", "Jours", "Nom de la période", "Ordre dans la vacation", "Type"]) expect(editor, name).toMatch(new RegExp(`<label className=\\{FIELD\\}>${name}<(select|input)`));
  });
});
