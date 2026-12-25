// Onglet « Préparer le terminal » de « Empreintes et Cartes » (demande de Pacifique, 22/12/2026) : Administrateur et
// Secrétaire seulement. Fichier Excel pour l'import des personnes dans HikVision (iVMS-4200), fabriqué sur l'appareil.
// Lectures : élèves déjà chargés par le menu, classes de l'année (même lecture que « Élèves à placer »), personnel donné
// par le serveur à l'écran « Empreintes et Cartes ». Aucune écriture, aucune nouvelle lecture.
import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import type { SchoolClassRecord, SchoolSection, Student } from "../../types";
import type { BiometricDeskPerson } from "../../services/provisioning";
import { subscribeToSchoolClasses } from "../../services/schoolSubclasses";
import { downloadTerminalExport } from "../../services/terminalExportFile";
import { Notice } from "../../components/ui/Notice";
import { LoadingSkeleton } from "../../components/ui";
import {
  LARGE_EXPORT_COUNT, LARGE_EXPORT_MESSAGE, staffTerminalExport, studentTerminalExport, terminalChoices,
  type TerminalChoice, type TerminalExport,
} from "../../utils/terminalExport";
import { ButtonBar } from "../../components/ui/ButtonBar";

export type TerminalExportProps = { schoolId: string; schoolYearId: string; schoolName: string; students: readonly Student[] };

const choiceValue = (choice: TerminalChoice) => choice.kind === "section" ? `section:${choice.section}` : choice.kind === "class" ? `class:${choice.label}` : choice.kind;
function parseChoice(value: string): TerminalChoice {
  if (value.startsWith("section:")) return { kind: "section", section: value.slice(8) as SchoolSection };
  if (value.startsWith("class:")) return { kind: "class", label: value.slice(6) };
  return value === "personnel" ? { kind: "personnel" } : { kind: "school" };
}
const choiceLabel = (choice: TerminalChoice) => choice.kind === "school" ? "Toute l'école" : choice.kind === "section" ? `Section ${choice.section}` : choice.kind === "class" ? choice.label : "Le personnel";
const personWord = (count: number) => `${count} personne${count > 1 ? "s" : ""}`;

export function TerminalExportPanel({ schoolId, schoolYearId, schoolName, students, people, initialClasses }: TerminalExportProps & { people: readonly BiometricDeskPerson[]; initialClasses?: SchoolClassRecord[] }) {
  const [classes, setClasses] = useState<SchoolClassRecord[]>(initialClasses ?? []);
  const [classesLoaded, setClassesLoaded] = useState(Boolean(initialClasses));
  const [classesError, setClassesError] = useState(false);
  const [value, setValue] = useState("school");
  const [result, setResult] = useState<(TerminalExport & { label: string }) | null>(null);

  useEffect(() => {
    if (initialClasses) return undefined;
    return subscribeToSchoolClasses(schoolId, schoolYearId, (items) => { setClasses(items); setClassesLoaded(true); setClassesError(false); }, () => setClassesError(true));
  }, [initialClasses, schoolId, schoolYearId]);

  const { sections, labels } = useMemo(() => terminalChoices({ schoolId, schoolYearId, students, classes }), [classes, schoolId, schoolYearId, students]);
  const choice = parseChoice(value);

  function exportFile() {
    const built = choice.kind === "personnel"
      ? staffTerminalExport({ schoolName, people })
      : studentTerminalExport({ schoolId, schoolYearId, schoolName, students, classes, choice });
    setResult({ ...built, label: choiceLabel(choice) });
    if (built.rows.length) downloadTerminalExport(built.rows, choiceLabel(choice));
  }

  const studentsReady = classesLoaded || choice.kind === "personnel";
  return <section className="grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-3 shadow-sm sm:p-4" data-terminal-export>
    <div className="min-w-0">
      <h3 className="break-words text-base font-bold text-ink">Préparer le terminal</h3>
      <p className="mt-1 break-words text-sm text-slate-600">Un fichier Excel à importer dans le logiciel du terminal (HikVision iVMS-4200), pour ne pas taper les personnes une par une. Le fichier est fabriqué sur cet appareil ; rien n'est gardé sur le serveur.</p>
    </div>
    <ButtonBar className="grid min-w-0 gap-2 sm:grid-cols-2">
      <label className="grid min-w-0 gap-1 text-sm font-semibold text-ink">
        <span>Qui mettre dans le fichier</span>
        <select className="input min-w-0 w-full" value={value} onChange={(event) => { setValue(event.target.value); setResult(null); }} aria-label="Qui mettre dans le fichier">
          <option value="school">Toute l'école (élèves)</option>
          {sections.map((section) => <option key={section} value={choiceValue({ kind: "section", section })}>Section {section}</option>)}
          {labels.map((label) => <option key={label} value={choiceValue({ kind: "class", label })}>{label}</option>)}
          <option value="personnel">Le personnel</option>
        </select>
      </label>
      <button type="button" className="primary-button min-w-0 w-full justify-center self-end" disabled={!studentsReady} onClick={exportFile} data-terminal-export-button>
        <Download className="h-4 w-4 shrink-0" aria-hidden /> <span className="break-words">Exporter pour le terminal</span>
      </button>
    </ButtonBar>
    {classesError && choice.kind !== "personnel" && <Notice tone="error" role="alert">Les classes n'ont pas pu être lues. Vérifiez la connexion, puis rouvrez cet onglet.</Notice>}
    {!classesLoaded && !classesError && choice.kind !== "personnel" && <LoadingSkeleton label="Lecture des classes…" shape="rows" />}
    {result && <div className="grid min-w-0 gap-2" data-terminal-export-report role="status">
      <Notice tone={result.rows.length ? "info" : "wait"}>
        {result.rows.length
          ? `${result.label} : ${personWord(result.rows.length)} dans le fichier.`
          : `${result.label} : aucune personne à mettre dans le fichier.`}
      </Notice>
      {result.rows.length > LARGE_EXPORT_COUNT && <Notice tone="wait" data-terminal-export-large>{LARGE_EXPORT_MESSAGE}</Notice>}
      {result.toPlace > 0 && <Notice tone="wait" data-terminal-export-to-place>{`${result.toPlace} élève${result.toPlace > 1 ? "s" : ""} à placer non inclus : placez-les d'abord dans une classe (Menu → Élèves à placer).`}</Notice>}
      {result.leftOut.length > 0 && <Notice tone="wait" data-terminal-export-left-out>
        <span className="block break-words font-bold">{`Non inclus (${personWord(result.leftOut.length)}) : à compléter dans la fiche, puis exporter de nouveau.`}</span>
        <ul className="mt-1 grid min-w-0 gap-1">
          {result.leftOut.map((item, index) => <li key={`${item.name}-${index}`} className="min-w-0 break-words"><span className="font-semibold">{item.name}</span> : {item.missing}</li>)}
        </ul>
      </Notice>}
    </div>}
  </section>;
}
