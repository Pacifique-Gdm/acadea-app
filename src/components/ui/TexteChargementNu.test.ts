// Lot A (17/12/2026, demande de Pacifique) : « écran de chargement officiel partout ».
// Un contenu qui charge montre le composant officiel LoadingSkeleton avec un label qui décrit la tâche
// (« Chargement des comptes… »), jamais un texte « Chargement… », « Recherche… » ou « Vérification… » seul.
// Exceptions : le texte d'un BOUTON pendant une action reste un texte court dans le bouton, et les cas de la
// liste blanche ci-dessous (fichier, texte exact, raison). Toute nouvelle occurrence doit être corrigée ou
// ajoutée ici avec sa raison ; une exception qui n'existe plus doit être retirée de la liste.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "..");

const WORD = "(?:Chargement|Recherche|Vérification|Lecture|Préparation|Traitement|Enregistrement|Envoi|Génération|Suppression|Création|Publication|Connexion|Téléchargement|Actualisation|Patientez|patienter)(?![A-Za-zÀ-ÿ])";
const TEXT = `${WORD}[^"'\`<>{}\\n]*(?:…|\\.\\.\\.)`;
/** Texte JSX entre deux balises : <p>Chargement…</p> (l'apostrophe y est permise). */
const JSX_TEXT = new RegExp(`>\\s*(${WORD}[^<>{}\\n]*(?:…|\\.\\.\\.))\\s*<`, "g");
/** Texte écrit entre guillemets dans le code (souvent dans « cond ? "Chargement…" : … »). */
const LITERAL = new RegExp(`(.{0,24})["'\`](${TEXT})["'\`]`, "g");
/** Le texte va dans un label, un titre ou une étiquette lue à voix haute : ce n'est pas un texte affiché seul. */
const NOT_DISPLAYED = /(?:label|title|placeholder|phrase)\s*[=:]\s*\{?\s*$|label = $|(?:label|title)=\{[^}]*$/;
/** Exception prévue : texte d'un bouton (ou d'un choix de liste) ; la balise suivante ferme le bouton. */
const IN_BUTTON = /^[^<]*<\/(?:button|option)>/;

type Exception = { file: string; text: string; reason: string };

/** Liste blanche explicite. */
const EXCEPTIONS: Exception[] = [
  // Passage d'année : corrigé par une autre sous-session en même temps, fichiers à ne pas toucher dans ce lot.
  { file: "components/students/ArchivedStudentsImportDrawer.tsx", text: "Vérification des élèves et du passage d'année…", reason: "passage d'année, autre lot" },
  { file: "components/students/YearPassageConsultation.tsx", text: "Chargement des passages d'année…", reason: "passage d'année, autre lot" },
  // Textes de boutons : reconnus tout seuls (la balise suivante ferme le bouton) ; ici ceux que le test ne peut pas reconnaître.
  { file: "modules/menu/AllocationActionButton.tsx", text: "Chargement...", reason: "texte caché dans le bouton" },
  { file: "modules/platform/PlatformMessages.tsx", text: "Chargement…", reason: "bouton « Voir plus » et compteur dans une phrase" },
  { file: "modules/studies/StudySchedulesModule.tsx", text: "Traitement…", reason: "action en cours (Générer, Publier), pas un contenu qui charge" },
  // Message d'une action (PDF en préparation), pas un contenu qui charge.
  { file: "modules/control/ControlModule.tsx", text: "Préparation du PDF…", reason: "reçu PDF en préparation (3 écrans)" },
  { file: "modules/parent/ParentPortal.tsx", text: "Préparation du reçu PDF…", reason: "reçu PDF en préparation" },
  { file: "components/valves/ValvesDrawerContent.tsx", text: "Préparation du fichier...", reason: "pièce jointe en préparation" },
  // Dans une phrase : un écran de chargement n'y a pas sa place.
  { file: "components/notifications/PushNotificationPrompt.tsx", text: "Vérification…", reason: "état dans la phrase des notifications" },
  { file: "modules/reports/ReportsModule.tsx", text: "Vérification des données financières auprès du serveur…", reason: "dans l'avis sur les chiffres" },
  { file: "modules/studies/StudySchedulesModule.tsx", text: "Chargement des horaires…", reason: "dans la ligne de version de l'horaire" },
  // Texte passé au composant officiel (TeacherPortal : LoadingSkeleton label={dashboardMessage}).
  { file: "modules/teacher/TeacherPortal.tsx", text: "Chargement de l’année scolaire active…", reason: "label de LoadingSkeleton" },
  { file: "modules/teacher/TeacherPortal.tsx", text: "Chargement des cours…", reason: "label de LoadingSkeleton" },
];

function tsxFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return tsxFiles(path);
    return name.endsWith(".tsx") && !name.includes(".test.") ? [path] : [];
  });
}

function loadingTexts(source: string) {
  const found: string[] = [];
  for (const match of source.matchAll(JSX_TEXT)) {
    const line = source.slice(source.lastIndexOf("\n", match.index) + 1, match.index);
    const after = source.slice((match.index ?? 0) + match[0].length - 1);
    if (!line.includes("sr-only") && !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*")) found.push(match[1]);
  }
  for (const match of source.matchAll(LITERAL)) {
    const line = source.slice(source.lastIndexOf("\n", match.index) + 1, (match.index ?? 0) + match[1].length);
    const after = source.slice((match.index ?? 0) + match[0].length);
    if (NOT_DISPLAYED.test(line) || line.trimStart().startsWith("//") || line.trimStart().startsWith("*")) continue;
    found.push(match[2]);
  }
  return found;
}

describe("écran de chargement officiel partout (lot A)", () => {
  const files = tsxFiles(SRC).map((path) => ({ file: relative(SRC, path).replace(/\\/g, "/"), source: readFileSync(path, "utf8") }));

  it("aucun texte de chargement seul hors de la liste blanche", () => {
    const allowed = new Set(EXCEPTIONS.map((item) => `${item.file} :: ${item.text}`));
    const offenders = files.flatMap(({ file, source }) => loadingTexts(source).map((text) => `${file} :: ${text}`))
      .filter((key) => !allowed.has(key));
    expect(offenders).toEqual([]);
  });

  it("chaque exception de la liste blanche existe encore et a une raison", () => {
    const missing = EXCEPTIONS.filter((item) => {
      const source = files.find((entry) => entry.file === item.file)?.source ?? "";
      return !item.reason.trim() || !loadingTexts(source).includes(item.text);
    }).map((item) => `${item.file} :: ${item.text}`);
    expect(missing).toEqual([]);
  });

  it("les écrans corrigés montrent LoadingSkeleton avec un label qui décrit la tâche", () => {
    for (const [file, label] of [
      ["components/account/SchoolAccountsDrawer.tsx", "Chargement des comptes…"],
      ["components/account/UserAccountDrawer.tsx", "Chargement du compte…"],
      ["components/AllocationRubricSelect.tsx", "Vérification de la répartition…"],
      ["components/platform/AdCampaignsDrawer.tsx", "Chargement des statistiques…"],
      ["components/students/StudentDetailPage.tsx", "Chargement des paiements…"],
      ["components/students/StudentsToPlaceDrawer.tsx", "Chargement des classes…"],
      ["modules/coordination/CoordinationMenu.tsx", "Chargement de la rubrique…"],
      ["modules/coordination/CoordinationMessage.tsx", "Chargement des destinataires…"],
      ["modules/coordination/CoordinationStudentRecord.tsx", "Chargement des arriérés…"],
      ["modules/coordination/CoordinationStudents.tsx", "Chargement des choix de classes…"],
      ["modules/menu/FeeAllocationActivation.tsx", "Recherche des preuves…"],
      ["modules/menu/FeeAllocationDrawer.tsx", "Vérification des versions auprès du serveur…"],
      ["modules/menu/FeeArrearsCarry.tsx", "Chargement de l'historique des arriérés…"],
      ["modules/menu/SupportStudentPicker.tsx", "Recherche des élèves…"],
      ["modules/control/ControlModule.tsx", "Recherche des arriérés antérieurs…"],
    ]) {
      const source = files.find((entry) => entry.file === file)?.source ?? "";
      expect(source, file).toContain(`<LoadingSkeleton label="${label}"`);
    }
  });
});
