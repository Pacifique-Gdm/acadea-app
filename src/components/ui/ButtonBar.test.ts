// Barre de boutons au téléphone (décision de Pacifique, 24/12/2026) : une seule ligne, même police partout.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ButtonBar } from "./ButtonBar";
import { fadeWidth, hiddenSides, hintRoom, scrollToShow } from "./buttonBarScroll";
// 29/12/2026 (Pacifique) : un seul bouton « PDF » partagé (PdfButton), icône et mot « PDF », jamais « Télécharger ».

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const css = read("src/styles.css");
const start = css.indexOf("/* Barre de boutons (demande de Pacifique, 24/12/2026)");
const block = css.slice(start, css.indexOf("\n}\n", start));
const button = (name: string) => createElement("button", { key: name, type: "button" }, name);

describe("une ligne, même police, au téléphone seulement", () => {
  it("une seule valeur de police partagée, qui suit le texte agrandi", () => {
    expect(css.match(/--button-text-size:/g)).toHaveLength(1);
    expect(block).toContain(":root { --button-text-size: 0.875rem; }");
    expect(block.match(/font-size:/g)).toHaveLength(2);
    expect(block.match(/font-size: var\(--button-text-size\) !important/g)).toHaveLength(2);
  });
  it("jamais de texte à la ligne ni de deuxième ligne de boutons ; défilement au doigt", () => {
    expect(block).toContain("white-space: nowrap !important");
    expect(block).toContain("grid-auto-flow: column !important");
    expect(block).toContain("overflow-x: auto");
  });
  it("50/50 quand le texte entier tient, jamais plus étroit que le texte", () => {
    expect(block).toContain("grid-auto-columns: minmax(max-content, 1fr) !important");
    expect(block).toContain("min-width: var(--button-min, max-content) !important");
  });
  it("un fondu montre qu'il reste des boutons, à droite, à gauche ou des deux côtés", () => {
    for (const side of ["right", "left", "left right"]) expect(block).toContain(`[data-button-bar][data-more="${side}"] { -webkit-mask-image:`);
  });
  it("listes, dates et champs : même police, valeur entière, jamais écrasés", () => {
    expect(block).toContain(':root [data-button-bar] :is(button, a, label, select, input, [role="button"]),');
    expect(block).toMatch(/\[data-button-bar\] :is\(select, input\)[^{]*\{[^}]*min-width: max-content !important;[^}]*field-sizing: content;/);
  });
  it("à partir de 640 px, une seule autre règle : une barre « flex » couvre la largeur ou défile, sur une ligne (25/12/2026)", () => {
    expect(block).toContain("@media screen and (max-width: 639.98px) {");
    const start = css.indexOf("/* Tablette et ordinateur (25/12/2026)"), wide = css.slice(start, css.indexOf("\n}\n", start) + 3);
    expect(start).toBeGreaterThan(-1);
    expect(wide).toContain("@media screen and (min-width: 640px) {");
    expect(wide).toContain("flex-wrap: nowrap;");
    expect(wide).toContain("overflow-x: auto;");
    expect(wide).toContain("flex: 1 0 auto;");
    for (const rule of wide.split("\n").filter((row) => row.includes("data-button-bar"))) expect(rule.trim()).toMatch(/^:root \[data-button-bar\]\.flex:not\(td \*\)/);
    expect(css.replace(block, "").replace(wide, "")).not.toContain("data-button-bar");
    expect(css.replace(block, "")).not.toContain(".button-text");
  });
});

describe("demandes du 25/12/2026", () => {
  it("icône collée au texte : jamais de marge automatique sur l'icône d'un bouton de la barre", () => {
    expect(block).not.toMatch(/svg[^{]*\{[^}]*margin-(left|right): auto/);
    expect(block).toMatch(/:has\(> svg\) \{ display: inline-flex !important; align-items: center; justify-content: center;/);
  });
  it("mots entiers : aucun bouton abrégé dans les écrans", () => {
    const files = (readdirSync("src", { recursive: true, encoding: "utf8" })).filter((file) => file.endsWith(".tsx"));
    for (const file of files) expect(readFileSync(`src/${file}`, "utf8"), file).not.toMatch(/[>"'](Supp|Modif|Enreg|Annul|Ajout|Impr|Télé|Réinit)\./);
  });
  it("un groupe s'efface au téléphone : ses boutons sont sur la même ligne", () => {
    expect(block).toContain(":root [data-button-bar] [data-bar-group] { display: contents !important; }");
  });
});

describe("composant", () => {
  it("garde les classes et les repères de la rangée", () => {
    expect(renderToStaticMarkup(createElement(ButtonBar, { className: "grid grid-cols-2", role: "tablist" }, button("A"), button("B"))))
      .toBe('<div class="grid grid-cols-2" role="tablist" data-button-bar=""><button type="button">A</button><button type="button">B</button></div>');
  });
  it("« phoneOnly » : hors du téléphone, les boutons restent directement dans leur parent", () => {
    expect(renderToStaticMarkup(createElement(ButtonBar, { phoneOnly: true, className: "mt-3" }, button("A")))).toBe('<button type="button">A</button>');
  });
  it("dit de quel côté il reste des boutons", () => {
    expect(hiddenSides(0, 300, 300)).toBe("");
    expect(hiddenSides(0, 300, 301)).toBe("");
    expect(hiddenSides(0, 300, 480)).toBe("right");
    expect(hiddenSides(90, 300, 480)).toBe("left right");
    expect(hiddenSides(180, 300, 480)).toBe("left");
  });
  it("pâlit seulement le bouton coupé par le bord ; un bouton entier garde son texte net", () => {
    const bar = { left: 0, right: 200 };
    // Le bouton coupé montre 60 px : fondu normal ; 20 px : le fondu s'arrête à lui.
    expect(fadeWidth(bar, [{ left: 0, right: 130 }, { left: 140, right: 260 }], "right", 16)).toBe(32);
    expect(fadeWidth(bar, [{ left: 0, right: 172 }, { left: 180, right: 260 }], "right", 16)).toBe(20);
    // Bouton entier au bord, le suivant tout à fait caché : seulement la marge du bouton.
    expect(fadeWidth(bar, [{ left: 0, right: 198 }, { left: 206, right: 260 }], "right", 16)).toBe(10);
    expect(fadeWidth(bar, [{ left: -90, right: -8 }, { left: 0, right: 150 }], "left", 16)).toBe(8);
    expect(fadeWidth(bar, [{ left: -90, right: 40 }, { left: 48, right: 150 }], "left", 16)).toBe(32);
  });
  it("la barre se devine toujours : un bouton est coupé par le bord dès que d'autres sont cachés", () => {
    // Dernier bouton visible fini juste au bord (195 sur 200) : 2 boutons élargis de 2 × 5,25 px, le deuxième dépasse d'un « rem ».
    expect(hintRoom(200, [{ left: 0, right: 90 }, { left: 98, right: 195 }, { left: 203, right: 260 }], 16)).toBe(5.25);
    expect(hintRoom(200, [{ left: 0, right: 90 }, { left: 98, right: 160 }, { left: 168, right: 260 }], 16)).toBe(0);
    expect(hintRoom(200, [{ left: 0, right: 90 }, { left: 98, right: 200 }], 16)).toBe(0);
    // Coupé de 8 px seulement alors qu'un autre bouton suit : cela ne se voit pas assez.
    expect(hintRoom(200, [{ left: 0, right: 90 }, { left: 98, right: 208 }, { left: 216, right: 260 }], 16)).toBe(2);
    expect(hintRoom(200, [{ left: 0, right: 195 }, { left: 203, right: 260 }], 16)).toBe(0);
  });
  it("se place pour montrer le bouton choisi en entier, hors du fondu", () => {
    const bar = { left: 20, right: 300 };
    expect(scrollToShow(bar, { left: 100, right: 180 }, 32)).toBe(0);
    expect(scrollToShow(bar, { left: 290, right: 370 }, 32)).toBe(102);
    expect(scrollToShow(bar, { left: -60, right: 20 }, 32)).toBe(-112);
    // Bouton plus large que la barre : on montre son début.
    expect(scrollToShow(bar, { left: 200, right: 700 }, 32)).toBe(148);
  });
});

describe("une liste ouverte n'est jamais coupée par la barre qui défile", () => {
  // La barre coupe ce qui dépasse d'elle : les menus maison utilisables dedans se dessinent dans la page (createPortal).
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".tsx") && !file.includes(".test."));
  it("les menus maison se dessinent dans la page et suivent leur bouton", () => {
    for (const path of ["src/components/ui/MultiSelectDropdown.tsx", "src/components/PaidAmountDropdown.tsx"]) {
      const source = read(path);
      expect(source, path).toContain("document.body)");
      expect(source, path).toContain('window.addEventListener("scroll", update, true)');
    }
  });
  it("aucune liste « absolute » ni « inline » à l'intérieur d'une barre", () => {
    const faults = files.flatMap((file) => [...read(join("src", file)).matchAll(/<ButtonBar\b[\s\S]*?<\/ButtonBar>/g)]
      .filter(([bar]) => /role="listbox"|<MultiSelectDropdown[^>]*\sinline\b/.test(bar)).map(() => file));
    expect(faults).toEqual([]);
  });
});

/** Rangées de boutons par écran. Une rangée ne quitte pas la barre commune sans décision de Pacifique. */
const ROWS: Record<string, number> = {
  "App": 1,
  "PwaUpdatePrompt": 1,
  "components/auth/LogoutDraftsDialog": 1,
  "components/auth/OfflineAccessScreen": 1,
  "components/discipline/AttendanceSettingsDrawer": 3,
  "components/discipline/DisciplineAttendanceDrawer": 1,
  "components/discipline/ManualAttendanceClassDrawer": 4,
  "components/discipline/NewSanctionDrawer": 2,
  "components/layout/PhoneBackHost": 1,
  "components/messages/MessageDrawerContent": 1,
  "components/messages/MessageReplyBox": 1,
  "components/notifications/PushNotificationPrompt": 1,
  "components/offline/OfflineQueuePanel": 1,
  "components/parents/ParentFormEditor": 1,
  "components/parents/ParentsDirectoryDrawer": 1,
  "components/personnel/PersonnelPayrollHistory": 1,
  "components/platform/AdCampaignsDrawer": 3,
  "components/platform/LoginImageDrawer": 1,
  "components/students/ArchivedStudentsImportDrawer": 1,
  "components/students/ImportStudentsDrawer": 2,
  "components/students/StudentDetailPage": 2,
  "components/students/StudentForm": 5,
  "components/students/StudentsToPlaceDrawer": 2,
  "components/ui/AdminDrawer": 1,
  "components/ui/ImageUploadField": 1,
  "components/valves/ValvesDrawerContent": 2,
  "modules/advisors/VisitUi": 1,
  "modules/biometrics/BiometricStudentsPage": 1,
  "modules/biometrics/PresenceDeskPage": 4,
  "modules/control/ControlModule": 6,
  "modules/coordination/AllocationTemplateCategories": 1,
  "modules/coordination/AllocationTemplateEditor": 3,
  "modules/coordination/AllocationTemplateLines": 1,
  "modules/coordination/CoordinationControl": 1,
  "modules/coordination/CoordinationMenu": 2,
  "modules/coordination/SubCoordinationManagement": 1,
  "modules/dashboard/Dashboard": 1,
  "modules/library/LibraryDrawer": 1,
  "modules/menu/FeeAllocationActivation": 2,
  "modules/menu/FeeAllocationDrawer": 2,
  "modules/menu/FeeAllocationModel": 3,
  "modules/menu/FeeAllocationSocialPart": 1,
  "modules/menu/MenuModule": 10,
  "modules/menu/PersonnelDrawerContent": 1,
  "modules/menu/RubricCatalogPanel": 1,
  "modules/menu/SocialSupportDrawer": 2,
  "modules/menu/SubRubricsPanel": 1,
  "modules/platform/CoordinationAdminActions": 2,
  "modules/platform/PlatformMessages": 1,
  "modules/platform/PlatformModule": 11,
  "modules/platform/PlatformTerminalScreens": 1,
  "modules/platform/TerminalSyncPanel": 3,
  "modules/secretary/SecretaryAiAssistant": 1,
  "modules/secretary/SecretaryCorrespondenceModule": 2,
  "modules/secretary/SecretaryDocumentDeleteDialog": 1,
  "modules/secretary/SecretaryDocumentFormActions": 1,
  "modules/secretary/SecretaryMedicalTools": 1,
  "modules/secretary/SecretaryMenuModule": 1,
  "modules/secretary/SecretaryReportsModule": 1,
  "modules/students/StudentsModule": 1,
  "modules/studies/BlockedHoursDrawer": 3,
  "modules/studies/FreeHourPlacementDrawers": 2,
  "modules/studies/GradePublicationClasses": 2,
  "modules/studies/GradeValidationContent": 1,
  "modules/studies/StudyAiAssistant": 2,
  "modules/studies/StudyPeriodsModule": 1,
  "modules/studies/StudySchedulesModule": 2,
  "modules/studies/StudyTeachersModule": 1,
  "modules/teacher/ConsolidatedGradesView": 1,
  "modules/teacher/TeacherGradingDrawer": 2,
};

describe("tous les écrans prennent la même barre", () => {
  const files = (readdirSync("src", { recursive: true }) as string[]).filter((path) => path.endsWith(".tsx")).map((path) => join("src", path).replace(/\\/g, "/"));
  const found = Object.fromEntries(files.filter((path) => !path.endsWith("/ButtonBar.tsx"))
    .map((path) => [path.replace(/^src\//, "").replace(/\.tsx$/, ""), read(path).match(/<ButtonBar\b/g)?.length ?? 0] as const).filter(([, count]) => count));
  it.each(Object.entries(ROWS))("%s : %i rangée(s)", (path, count) => {
    expect(found[path] ?? 0).toBeGreaterThanOrEqual(count);
  });
  it("aucun autre écran ne refait sa propre barre de boutons qui défile", () => {
    for (const path of files) if (!path.endsWith("/ButtonBar.tsx")) expect(read(path), path).not.toContain('"data-button-bar"');
  });
});

describe("cas décidés par Pacifique", () => {
  it("Contrôle (école et coordination) : filtres et boutons dans une seule barre (24/12/2026)", () => {
    for (const path of ["src/modules/control/ControlModule.tsx", "src/modules/coordination/CoordinationControl.tsx"]) {
      const source = read(path);
      const bar = source.indexOf('<ButtonBar phoneOnly className="col-span-full" data-control-buttons>');
      const row = source.slice(bar, source.indexOf("</ButtonBar>", bar));
      expect(bar, path).toBeGreaterThan(0);
      let from = -1;
      for (const name of ["<PaidAmountDropdown", "<MoneyInput value={amountThreshold}", "<ResetFiltersButton", "Historique", "<PdfButton"]) { expect(row.indexOf(name), `${path} ${name}`).toBeGreaterThan(from); from = row.indexOf(name); }
    }
  });
  it("terminal : « Supprimer » en dernier et en rouge, puis une question Non / Oui", () => {
    const source = read("src/modules/platform/PlatformModule.tsx");
    const from = source.indexOf('<ButtonBar className="terminal-actions__grid">');
    const row = source.slice(from, source.indexOf("</ButtonBar>", from));
    expect(row.trimEnd()).toMatch(/<button [^\n]*bg-red-600[^\n]*data-terminal-delete=[^\n]*>Supprimer<\/button>$/);
    const question = source.slice(source.indexOf("{terminalDeleteTarget && ("), source.indexOf("{schoolDeleteTarget && ("));
    expect(question).toMatch(/>\s*Non\s*<\/button>/);
    expect(question).toContain('{"Oui"}</ButtonLoading>');
    // La phrase à taper reste exigée : la suppression est définitive.
    expect(question).toContain("terminalDeleteConfirmation !== TERMINAL_DELETE_PHRASE");
  });
  it("jours des Heures réservées : les jours choisis restent toujours écrits sous la barre", () => {
    const source = read("src/modules/studies/BlockedHoursDrawer.tsx");
    expect(source).toContain('<p className="text-sm sm:hidden" role="status" data-chosen-days>Choisi : <strong>{daysLabel(draft.days)}</strong></p>');
    expect(source).toMatch(/<ButtonBar className="grid grid-cols-3 gap-2 sm:grid-cols-6">\{STUDY_DAYS[^\n]*aria-pressed=\{draft\.days\.includes\(day\)\}/);
  });
});
