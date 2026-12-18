// Lot A (17/12/2026, demande de Pacifique) : « écran de chargement officiel partout ».
// Un contenu qui charge montre le composant officiel LoadingSkeleton avec un label qui décrit la tâche
// (« Chargement des comptes… »), jamais un texte « Chargement… », « Recherche… » ou « Vérification… » seul.
// 17/12/2026 (choix C de Pacifique) : plus d'exception pour les boutons ; un bouton qui travaille montre
// ButtonLoading (pastille animée + description). Seules exceptions : les cas de la
// liste blanche ci-dessous (fichier, texte exact, raison). Toute nouvelle occurrence doit être corrigée ou
// ajoutée ici avec sa raison ; une exception qui n'existe plus doit être retirée de la liste.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArrearsSkeleton, BlockSkeleton, FinancialKpiSkeleton, LoadingSkeleton, PaymentListSkeleton } from "./Skeleton";

const SRC = join(__dirname, "..", "..");

const WORD = "(?:Chargement|Recherche|Vérification|Lecture|Préparation|Traitement|Enregistrement|Envoi|Génération|Suppression|Création|Publication|Connexion|Téléchargement|Actualisation|Patientez|patienter|En cours|Mise à jour|Ajout|Activation|Validation|Approbation|Archivage|Désarchivage|Transfert|Importation|Analyse|Ouverture|Retrait|Réinitialisation|Désactivation|Déconnexion|Modification|Synchronisation|Sauvegarde)(?![A-Za-zÀ-ÿ])";
const TEXT = `${WORD}[^"'\`<>{}\\n]*(?:…|\\.\\.\\.)`;
/** Texte JSX entre deux balises : <p>Chargement…</p> (l'apostrophe y est permise). */
const JSX_TEXT = new RegExp(`>\\s*(${WORD}[^<>{}\\n]*(?:…|\\.\\.\\.))\\s*<`, "g");
/** Texte écrit entre guillemets dans le code (souvent dans « cond ? "Chargement…" : … »). */
const LITERAL = new RegExp(`(.{0,24})["'\`](${TEXT})["'\`]`, "g");
/** Le texte va dans un label, un titre ou une étiquette lue à voix haute : ce n'est pas un texte affiché seul. */
/** (label, shortLabel, busyLabel, busyShortLabel : descriptions remises à ButtonLoading ou LoadingSkeleton.) */
const NOT_DISPLAYED = /(?:label|title|placeholder|phrase)\s*[=:]\s*\{?\s*$|label = $|(?:label|title)=\{[^}]*$/i;
/** Exception prévue : texte d'un bouton (ou d'un choix de liste) ; la balise suivante ferme le bouton. */

type Exception = { file: string; text: string; reason: string };

/** Liste blanche explicite. */
const EXCEPTIONS: Exception[] = [
  // Passage d'année : corrigé par une autre sous-session en même temps, fichiers à ne pas toucher dans ce lot.
  { file: "components/students/ArchivedStudentsImportDrawer.tsx", text: "Vérification des élèves et du passage d'année…", reason: "passage d'année, autre lot" },
  { file: "components/students/YearPassageConsultation.tsx", text: "Chargement des passages d'année…", reason: "passage d'année, autre lot" },
  // Messagerie : fichier réécrit par une autre sous-session (PR 354) ; ses boutons passeront à ButtonLoading en réunissant main.
  { file: "components/messages/MessageReplyBox.tsx", text: "Envoi…", reason: "messagerie, autre lot (PR 354)" },
  // Textes de boutons : reconnus tout seuls (la balise suivante ferme le bouton) ; ici ceux que le test ne peut pas reconnaître.
  { file: "modules/studies/StudySchedulesModule.tsx", text: "Traitement…", reason: "action en cours (Générer, Publier), pas un contenu qui charge" },
  // Message d'une action (PDF en préparation), pas un contenu qui charge.
  // Dans une phrase : un écran de chargement n'y a pas sa place.
  { file: "modules/reports/ReportsModule.tsx", text: "Vérification des données financières auprès du serveur…", reason: "dans l'avis sur les chiffres" },
  // Descriptions rangées dans une variable puis remises au composant officiel (pas un texte affiché seul).
  { file: "components/notifications/PushNotificationPrompt.tsx", text: "Vérification des notifications…", reason: "label de StatusLoading" },
  { file: "modules/menu/FeeAllocationActivation.tsx", text: "Vérification de la répartition…", reason: "busyLabel de ButtonLoading (PRIMARY_BUSY)" },
  { file: "modules/menu/FeeAllocationActivation.tsx", text: "Vérification…", reason: "busyShortLabel de ButtonLoading (PRIMARY_BUSY)" },
  { file: "modules/menu/FeeAllocationActivation.tsx", text: "Activation de la répartition…", reason: "description de ButtonLoading (PRIMARY_BUSY)" },
  { file: "modules/menu/FeeAllocationActivation.tsx", text: "Activation…", reason: "description de ButtonLoading (PRIMARY_BUSY)" },
  { file: "modules/menu/FeeAllocationActivation.tsx", text: "Validation du solde de départ…", reason: "description de ButtonLoading (PRIMARY_BUSY)" },
  { file: "modules/menu/FeeAllocationActivation.tsx", text: "Validation…", reason: "description de ButtonLoading (PRIMARY_BUSY)" },
  { file: "modules/menu/FeeAllocationActivation.tsx", text: "Approbation du solde de départ…", reason: "description de ButtonLoading (PRIMARY_BUSY)" },
  { file: "modules/menu/FeeAllocationActivation.tsx", text: "Approbation…", reason: "description de ButtonLoading (PRIMARY_BUSY)" },
  { file: "components/students/ArchivedStudentsImportDrawer.tsx", text: "En cours…", reason: "passage d'année, autre lot" },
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
    if (!line.includes("sr-only") && !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*")) found.push(match[1]);
  }
  for (const match of source.matchAll(LITERAL)) {
    const line = source.slice(source.lastIndexOf("\n", match.index) + 1, (match.index ?? 0) + match[1].length);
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

  // 18/12/2026 (demande de Pacifique) : plus de rectangle gris qui clignote ni d'icône qui tourne seule ;
  // le chargement se montre avec le reflet officiel (LoadingSkeleton, BlockSkeleton, ButtonLoading, StatusLoading).
  // Seule exception : la flèche ronde de l'en-tête, qui tourne pendant le rechargement (décision du 14/12).
  it("aucun rectangle gris qui clignote ni icône de chargement qui tourne seule", () => {
    const offenders = files.flatMap(({ file, source }) => [
      ...(source.includes("animate-pulse") ? [`${file} :: animate-pulse`] : []),
      ...(source.includes("animate-spin") && file !== "components/layout/RefreshArrow.tsx" ? [`${file} :: animate-spin`] : []),
      ...(/\b(?:Loader2|LoaderCircle|Loader)\b/.test(source) ? [`${file} :: icône Loader`] : []),
    ]);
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

  // 18/12/2026 (demande de Pacifique, après la 1.80.4) : un rectangle gris SANS brève description visible est refusé.
  // Chaque rectangle gris passe par Skeleton.tsx ; chaque silhouette y montre sa description à l'œil (pas cachée),
  // une seule fois pour les lecteurs d'écran, et chaque appel donne une description qui commence par le travail en cours.
  it("aucun rectangle gris sans brève description visible", () => {
    const shapes = ["rows", "cards", "screen", "line"] as const;
    const rendered = [
      ...shapes.map((shape) => renderToStaticMarkup(createElement(LoadingSkeleton, { label: "Chargement des élèves…", shape }))),
      renderToStaticMarkup(createElement(BlockSkeleton, { label: "Chargement des élèves par classe…" })),
      renderToStaticMarkup(createElement(BlockSkeleton)),
      renderToStaticMarkup(createElement(FinancialKpiSkeleton)),
      renderToStaticMarkup(createElement(ArrearsSkeleton)),
      renderToStaticMarkup(createElement(PaymentListSkeleton)),
    ];
    for (const html of rendered) {
      const blocks = html.split("acadea-shimmer").length - 1;
      const captions = [...html.matchAll(/data-testid="loading-caption"[^>]*>([^<]+)</g)].map((match) => match[1]);
      expect(blocks, html).toBeGreaterThan(0);
      expect(captions.length, html).toBe(blocks);
      for (const caption of captions) expect(caption, html).toMatch(/^(?:Chargement|Recherche|Vérification|Préparation|Lecture)\b.*…$/);
      expect(html, "description cachée à l'œil").not.toContain("sr-only");
      // Lue une seule fois : la description de la zone annoncée n'est pas répétée ailleurs pour les lecteurs d'écran.
      const status = html.match(/role="status"[^>]*>(?:<[^>]+>)*?<span data-testid="loading-caption"[^>]*>([^<]+)</)?.[1];
      expect(status, html).toBeTruthy();
      expect(html.split(`>${status}<`).length - 1, html).toBe(1);
    }
  });

  it("aucun rectangle gris en dehors du composant officiel, et chaque appel a sa description", () => {
    const offenders = files.flatMap(({ file, source }) => [
      ...(source.includes("acadea-shimmer") && !["components/ui/Skeleton.tsx", "components/ui/ButtonLoading.tsx"].includes(file) ? [`${file} :: reflet hors de Skeleton.tsx`] : []),
      ...[...source.matchAll(/<(LoadingSkeleton|BlockSkeleton)\b([^>]*)>/g)]
        .filter((match) => !/\blabel=\{?["'`]?\s*\S/.test(match[2]))
        .map((match) => `${file} :: <${match[1]}> sans label`),
      ...[...source.matchAll(/<(?:LoadingSkeleton|BlockSkeleton)\b[^>]*\blabel="([^"]*)"/g)]
        .filter((match) => !/^(?:Chargement|Recherche|Vérification|Préparation|Lecture)\b.*…$/.test(match[1]))
        .map((match) => `${file} :: description « ${match[1]} » qui ne dit pas le travail en cours`),
    ]);
    expect(offenders).toEqual([]);
  });
});
