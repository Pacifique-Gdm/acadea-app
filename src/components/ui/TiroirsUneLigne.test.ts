// Tiroirs sur ordinateur : les boutons et les filtres du haut sur une seule ligne, sans changer l'ordre ni le téléphone.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = read("styles.css");

/** Partie du fichier qui commence à la n-ième ligne de commandes, jusqu'au repère de fin. */
function line(path: string, start: string, end: string) {
  const source = read(path);
  const from = source.indexOf(start);
  expect(from, `${path} : ${start}`).toBeGreaterThan(-1);
  const to = source.indexOf(end, from);
  expect(to, `${path} : ${end}`).toBeGreaterThan(from);
  return source.slice(from, to);
}
function inOrder(text: string, labels: string[]) {
  labels.reduce((cursor, label) => {
    const next = text.indexOf(label, cursor + 1);
    expect(next, label).toBeGreaterThan(cursor);
    return next;
  }, -1);
}

describe("Tiroirs : une seule ligne sur ordinateur", () => {
  it("la règle commune existe seulement à partir de 1024 px et seulement dans un tiroir", () => {
    const start = css.indexOf("/* Tiroirs sur ordinateur");
    const block = css.slice(start, css.indexOf("\n}\n", start));
    expect(start).toBeGreaterThan(-1);
    expect(block).toContain("@media screen and (min-width: 1024px) {");
    expect(block).toContain("[data-drawer-panel] [data-drawer-line] { display: flex; flex-wrap: wrap;");
    expect(css.replace(block, "")).not.toContain("data-drawer-line");
    for (const rule of block.split("\n").filter((row) => /^\s+\[/.test(row))) expect(rule.trim()).toMatch(/^\[data-drawer-panel\] /);
    // 8 px entre le dernier élément et la barre verticale dessinée par l'application.
    expect(block).toContain("[data-vertical-scrollbar] ~ [data-drawer-line] { padding-right: 0.5rem; }");
  });

  it.each([
    ["modules/control/ControlModule.tsx", '<div className="space-y-3" data-drawer-line>', "filteredHistoryPayments.length === 0", ["Type d'historique", "Rechercher par nom ou matricule", "Rechercher une dépense"]],
    ["components/history/ActivityHistoryContent.tsx", 'data-drawer-line={role === "admin" ? "tight" : undefined}', "filteredItems.length === 0", ["Rechercher dans l'historique", "{!phone && typeSelect}", "{phone && typeSelect}", "Filtrer par utilisateur", "Début de la période", "Fin de la période"]],
    ["components/parents/ParentsDirectoryDrawer.tsx", '<div className="space-y-3" data-drawer-line="tight">', "<ErrorNotice", ["Recherche\n", "Créer un parent", "Supprimer un parent", "Classe\n", "<PdfButton"]],
    ["modules/menu/PersonnelDrawerContent.tsx", 'data-drawer-line={user.role === "school_admin" ? "" : undefined}', "{!profileReady && <LoadingSkeleton", [">Actions <", "<PdfButton", "Paiements du personnel — justificatifs"]],
    ["modules/library/LibraryDrawer.tsx", 'sm:grid-cols-2" data-drawer-line="tight">', "{hasFilters && <button", ['"list">Langue', '"list-mid">Origine', '"list">Accès', '"list-mid">Catégorie', '"list-wide">Type de ressource']],
    ["modules/coordination/CoordinationMenu.tsx", 'if (drawer === "finance") {', "\n    }", ["Date de début", "Date de fin", '<div className="grid min-w-0 gap-2" data-drawer-line>', "<SchoolPdfControls", "{!phone && <div", "{dates}"]],
    ["modules/coordination/CoordinationMenu.tsx", 'if (drawer === "personnel") {', "\n    }", ["Filtrer par rôle", "Filtrer par statut", '<div className="grid min-w-0 gap-2" data-drawer-line="tight">', "<SchoolPdfControls", "Rechercher", "{!phone && lists}"]],
    ["modules/coordination/CoordinationMenu.tsx", 'if (drawer === "history") return <div className="grid min-w-0 gap-2" data-drawer-line>', "\n", ["<SchoolPdfControls", "Rechercher"]],
    ["modules/teacher/ConsolidatedGradesView.tsx", 'data-drawer-line={tab === "ranking" && filter.mode === "place" ? "" : undefined}', "<ErrorNotice", ["Type de filtre", "Choix correspondant", "<PdfButton", "Période de référence"]], // 18/12/2026 : chargement officiel dans le bouton PDF
    ["modules/studies/GradeValidationContent.tsx", '<div className="grid gap-4" data-drawer-line>', "{!status && !loadError", ['<ChoiceList label="Classe"', '"list">Période']],
    ["modules/teacher/TeacherGradingDrawer.tsx", '<BarGroup className="grid gap-4" data-drawer-line>', "Cote maximale", ['"list">Cours', '"list">Période']],
    ["modules/secretary/SecretaryMedicalTools.tsx", 'shadow-sm" data-drawer-line>', "filteredStudents.length === 0 ?", ["Type de filtre", "{phone && precise}", "Réinitialiser le filtre", "<PdfButton", "{!phone && <div", "{precise}"]],
    ["modules/biometrics/BiometricStudentsPage.tsx", '<ButtonBar className="grid gap-2" data-drawer-line>', "</AdminDrawer>", ["Ajouter une empreinte", "Remplacer l’empreinte", "Désactiver l’empreinte", "Historique des empreintes"]],
    ["modules/menu/FeeAllocationDrawer.tsx", 'data-drawer-line={filter.kind === "period" && filter.value === "custom" ? "" : undefined}', "Comprendre les montants", ["+ Ajouter", 'aria-label="Filtre"', "Valeur correspondante", "<PdfButton", '"date">Du', '"date">Au']],
    ["modules/platform/PlatformModule.tsx", 'shadow-sm" data-drawer-line>', "{schoolDetailLoading && (", ['data-line="tabs"', "schoolTabLabel(tab)", 'data-line="actions"', "Modifier", "Suspendre", "Terminal biométrique", "Supprimer"]],
  ])("%s : même ordre, sur la ligne « %s »", (path, start, end, labels) => {
    inOrder(line(path, start, end), labels);
  });

  // 24/12/2026 : au téléphone, ces listes sont dans la barre commune ; elles sont donc écrites une fois, avant la ligne.
  it.each([
    ["components/history/ActivityHistoryContent.tsx", "const typeSelect = ", "</select>", ['data-line="list-wide"', '<option value="all">Tout']],
    ["modules/secretary/SecretaryMedicalTools.tsx", "const precise = ", "return open", ['"list">Section', '"list">Classe précise']],
  ])("%s : « %s » garde ses listes", (path, start, end, labels) => inOrder(line(path, start, end), labels));

  it("l'école et le bouton PDF de la Coordination rejoignent la ligne", () => {
    const controls = line("modules/coordination/CoordinationMenu.tsx", "function SchoolPdfControls(", "\n");
    expect(controls).toContain("data-drawer-line-group");
    inOrder(controls, ['data-line="list-school"', "<PdfButton", 'data-line="button"']);
  });
});
