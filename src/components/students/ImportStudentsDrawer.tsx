import { useMemo, useRef, useState } from "react";
import { AdminDrawer } from "../ui";
import { ErrorNotice } from "../ui/ErrorNotice";
import { Notice } from "../ui/Notice";
import { Matricule } from "../ui/Matricule";
import { ButtonLoading } from "../ui/ButtonLoading";
import type { School, SchoolClassRecord, SchoolSection, SchoolYear, Student } from "../../types";
import { saveManualStudent } from "../../services/provisioning";
import { resolveStudentParentClass, studentSchoolClassOptionKey } from "../../services/schoolSubclasses";
import { downloadImportTemplate, downloadRefusedRows, readImportFile } from "../../services/studentExcelFile";
import { analyseImportRows, EXAMPLE_IGNORED_MESSAGE, importRowFullName, PHONE_IGNORED_MESSAGE, schoolPlacementChoices, type ImportAnalysis, type ImportRow } from "../../utils/studentExcelImport";
import { normalizeSchoolOptions } from "../../utils/schoolOptions";
import { knownStudentSection } from "../../utils/studentSectionRequired.js";
import { studentForPersistence } from "../../utils/studentUtils";
import { userFacingError } from "../../utils/userFacingError";
import { ButtonBar } from "../ui/ButtonBar";

// Import Excel des élèves, variante B (maquette validée par Pacifique le 19/12/2026) :
// 1. modèle Excel → 2. aperçu (rien n'est enregistré) → 3. enregistrement par le serveur d'inscription habituel → 4. compte rendu.
// Une classe inconnue crée l'élève SANS classe, dans « Élèves à placer » : aucun frais tant qu'il n'est pas placé.

type Created = { row: ImportRow; student: Student };
type Report = { fileName: string; at: Date; created: Created[]; refused: ImportRow[] };

const plural = (count: number, one: string, many: string) => (count >= 2 ? many : one);
const STATE_LABEL: Record<ImportRow["state"], string> = { ready: "Prête", "to-place": "À placer", refused: "À corriger" };
const STATE_STYLE: Record<ImportRow["state"], { row: string; badge: string; text: string }> = {
  ready: { row: "bg-green-50/60", badge: "bg-green-100 text-green-800", text: "" },
  "to-place": { row: "bg-blue-50/70", badge: "bg-blue-100 text-blue-900", text: "text-blue-900" },
  refused: { row: "bg-red-50/60", badge: "bg-red-100 text-red-800", text: "text-red-800" },
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function ImportStudentsDrawer({ school, year, userName, classChoices, structuredClasses, structuredClassesLoaded, existingStudents, allowedSections, uid, onClose, onImported, onOpenToPlace }: {
  school: School;
  year: SchoolYear;
  userName: string;
  classChoices: string[];
  structuredClasses: SchoolClassRecord[];
  structuredClassesLoaded: boolean;
  existingStudents: Student[];
  allowedSections: SchoolSection[];
  uid: (prefix: string) => string;
  onClose: () => void;
  onImported: (students: Student[]) => void;
  onOpenToPlace?: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const options = useMemo(() => normalizeSchoolOptions(school.schoolOptions), [school.schoolOptions]);
  const choices = useMemo(() => schoolPlacementChoices({ classChoices, classes: structuredClasses, options, schoolId: school.id, schoolYearId: year.id }),
    [classChoices, structuredClasses, options, school.id, year.id]);

  async function template() {
    setError("");
    try { await downloadImportTemplate({ choices, options, schoolName: school.name }); }
    catch (cause) { setError(userFacingError(cause, "Téléchargement du modèle impossible. Veuillez réessayer.")); }
  }

  async function preview() {
    if (!file || busy) return;
    if (!structuredClassesLoaded) { setError("Chargement des classes en cours : réessayez dans un instant."); return; }
    setBusy(true); setError("");
    try {
      const { rows: sheetRows, date1904 } = await readImportFile(file);
      const result = analyseImportRows({ sheetRows, date1904, choices, options, existingStudents, allowedSections });
      if (result.error) setError(result.error);
      else setAnalysis(result);
    } catch (cause) {
      setError(userFacingError(cause, "Lecture du fichier impossible. Veuillez réessayer."));
    } finally { setBusy(false); }
  }

  function studentOf(row: ImportRow): Student {
    const base = {
      id: uid("student"), schoolId: school.id, schoolYearId: year.id, annee_scolaire_id: year.id, matricule: "", status: "ACTIVE" as const,
      nom: row.nom, postnom: row.postnom, prenom: row.prenom, sexe: row.sexe as "M" | "F", birthDate: row.birthDate, address: "",
      // Décision de Pacifique (21/12/2026) : aucun téléphone par l'import, comme le formulaire « Inscrire un élève ».
      phone: "",
      // 23/12/2026 (« Sexe obligatoire ») : case Sexe vide, « Masculin » par défaut avec la marque « sexe à vérifier ».
      ...(row.sexToVerify ? { sexToVerify: true } : {}),
    };
    if (!row.choice) {
      return studentForPersistence({ ...base, className: "" as Student["className"], section: row.section, importedClassLabel: row.fileClass }) as Student;
    }
    const draft = { ...base, className: row.choice.className as Student["className"], ...(row.choice.option ? { option: row.choice.option } : {}), ...(row.choice.subClassId ? { subClassId: row.choice.subClassId } : {}) } as Student;
    const parent = resolveStudentParentClass(structuredClasses, draft);
    const optionKey = studentSchoolClassOptionKey(structuredClasses, draft);
    const section = knownStudentSection({ className: draft.className, classRecord: draft.subClassId || optionKey || parent, classes: structuredClasses });
    return studentForPersistence({ ...draft, ...(parent ? { classId: parent.id } : {}), ...(optionKey ? { classOptionKey: optionKey } : {}), section }) as Student;
  }

  async function save() {
    if (!analysis || busy) return;
    const toSave = analysis.rows.filter((row) => row.state !== "refused");
    if (!toSave.length) return;
    setBusy(true); setError("");
    const created: Created[] = [];
    const refused = analysis.rows.filter((row) => row.state === "refused");
    for (const [index, row] of toSave.entries()) {
      setProgress(`Enregistrement ${index + 1} sur ${toSave.length}…`);
      const student = studentOf(row);
      for (let attempt = 0; ; attempt += 1) {
        try {
          created.push({ row, student: await saveManualStudent(student, "create", { toPlace: row.state === "to-place" }) });
          break;
        } catch (cause) {
          const message = userFacingError(cause, "Enregistrement impossible.");
          // Limite du serveur (60 élèves par minute) : une pause d'une minute, puis la même ligne de nouveau.
          if (attempt < 2 && /trop de tentatives/i.test(message)) { setProgress("Pause d'une minute (beaucoup d'élèves d'un coup)…"); await wait(61_000); continue; }
          refused.push({ ...row, state: "refused", message });
          break;
        }
      }
    }
    refused.sort((first, second) => first.line - second.line);
    setProgress("");
    setBusy(false);
    setAnalysis(null);
    setReport({ fileName: file?.name ?? "", at: new Date(), created, refused });
    if (created.length) onImported(created.map((item) => item.student));
  }

  const title = report ? "Import terminé" : analysis ? "Aperçu avant d'enregistrer" : "Importer des élèves depuis Excel";
  return (
    <AdminDrawer title={title} onClose={onClose} closeLabel="Fermer l'import Excel" locked={busy} width={analysis || report ? "full" : "default"}>
      <div className="grid min-w-0 gap-3" data-import-excel>
        <ErrorNotice error={error} />
        {progress && <Notice tone="info" role="status">{progress}</Notice>}
        {!analysis && !report && <Entry file={file} busy={busy} inputRef={input} onTemplate={() => void template()} onFile={(next) => { setFile(next); setError(""); }} onPreview={() => void preview()} onCancel={onClose} />}
        {analysis && <Preview fileName={file?.name ?? ""} analysis={analysis} busy={busy} onSave={() => void save()} onOther={() => { setAnalysis(null); setFile(null); if (input.current) input.current.value = ""; }} />}
        {report && <ReportView report={report} userName={userName} onOpenToPlace={onOpenToPlace} onClose={onClose} />}
      </div>
    </AdminDrawer>
  );
}

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <section className="grid min-w-0 grid-cols-[32px_minmax(0,1fr)] gap-3 rounded border border-slate-200 bg-white p-3">
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ink text-sm font-bold text-white" aria-hidden="true">{number}</span>
      <div className="grid min-w-0 gap-2"><h3 className="font-bold text-ink">{title}</h3>{children}</div>
    </section>
  );
}

function Entry({ file, busy, inputRef, onTemplate, onFile, onPreview, onCancel }: {
  file: File | null; busy: boolean; inputRef: React.RefObject<HTMLInputElement | null>;
  onTemplate: () => void; onFile: (file: File | null) => void; onPreview: () => void; onCancel: () => void;
}) {
  return (
    <>
      <p className="text-sm text-slate-600">Remplissez le modèle Excel Acadéa, puis choisissez-le : rien n'est enregistré avant que vous ayez vu l'aperçu.</p>
      <Step number={1} title="Télécharger le modèle">
        <button type="button" className="secondary-button w-full justify-center sm:w-auto" onClick={onTemplate} disabled={busy}>Télécharger le modèle Excel</button>
        <p className="text-[13px] text-slate-600">Modèle Excel Acadéa · il contient la liste des classes de votre école.</p>
      </Step>
      <Step number={2} title="Remplir une ligne par élève">
        <p className="text-[13px] text-slate-600">Classe, option et sous-classe : seulement celles de la feuille « Classes de l'école ». Le matricule est donné à l'enregistrement.</p>
      </Step>
      <Step number={3} title="Choisir le fichier rempli">
        <div className="flex min-w-0 flex-wrap items-center gap-2 rounded border border-dashed border-slate-300 p-3">
          <span className="min-w-0 flex-1 break-words text-sm">{file ? file.name : "Aucun fichier choisi"}<span className="block text-[13px] text-slate-500">Fichier Excel (.xlsx)</span></span>
          <label className="secondary-button cursor-pointer justify-center">
            Choisir un fichier
            <input ref={inputRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" disabled={busy}
              onChange={(event) => onFile(event.target.files?.[0] ?? null)} />
          </label>
        </div>
      </Step>
      <ButtonBar className="grid grid-cols-2 gap-2">
        <button type="button" className="primary-button w-full justify-center" disabled={!file || busy} onClick={onPreview}><ButtonLoading busy={busy} label="Lecture du fichier…" shortLabel="Lecture…">{"Voir l'aperçu"}</ButtonLoading></button>
        <button type="button" className="secondary-button w-full justify-center" disabled={busy} onClick={onCancel}>Annuler</button>
      </ButtonBar>
    </>
  );
}

function Counter({ value, label, tone }: { value: number; label: string; tone: string }) {
  return <div className={`rounded border p-3 text-center ${tone}`}><p className="text-2xl font-bold">{value}</p><p className="text-[13px]">{label}</p></div>;
}

function Preview({ fileName, analysis, busy, onSave, onOther }: { fileName: string; analysis: ImportAnalysis; busy: boolean; onSave: () => void; onOther: () => void }) {
  const total = analysis.ready + analysis.toPlace;
  return (
    <>
      <p className="text-[13px] text-slate-600">{fileName} · {analysis.rows.length} {plural(analysis.rows.length, "ligne", "lignes")} · rien n'est encore enregistré</p>
      {analysis.phoneColumnIgnored && <p className="rounded border border-amber-200 bg-amber-50 p-2 text-[13px] font-semibold text-amber-900" data-phone-ignored>{PHONE_IGNORED_MESSAGE}</p>}
      {analysis.exampleRowIgnored && <p className="rounded border border-slate-200 bg-slate-50 p-2 text-[13px] font-semibold text-slate-700" data-example-ignored>{EXAMPLE_IGNORED_MESSAGE}</p>}
      <div className="grid grid-cols-3 gap-2" data-import-counters>
        <Counter value={analysis.ready} label={plural(analysis.ready, "prêt", "prêts")} tone="border-green-200 bg-green-50 text-green-800" />
        <Counter value={analysis.toPlace} label="à placer" tone="border-blue-200 bg-blue-50 text-blue-900" />
        <Counter value={analysis.refused} label="à corriger" tone="border-red-200 bg-red-50 text-red-800" />
      </div>
      <section className="min-w-0 rounded border border-slate-200 bg-white p-3">
        <h3 className="font-bold text-ink">Ligne par ligne</h3>
        <p className="mb-2 text-[13px] text-slate-600">Lignes à corriger : corrigez-les dans le fichier puis réimportez-les. Une ligne « à placer » est créée sans classe. Matricule : donné à l'enregistrement.</p>
        {/* Téléphone : une carte par ligne ; ordinateur : tableau. */}
        <ul className="grid min-w-0 gap-2 md:hidden" data-import-cards>
          {analysis.rows.map((row) => (
            <li key={row.line} className={`min-w-0 rounded border border-slate-200 p-2 text-sm ${STATE_STYLE[row.state].row}`}>
              <p className="flex min-w-0 flex-wrap items-center justify-between gap-1"><span className="min-w-0 break-words font-bold">Ligne {row.line} · {importRowFullName(row) || "sans nom"}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${STATE_STYLE[row.state].badge}`}>{STATE_LABEL[row.state]}</span></p>
              <p className="text-[13px] text-slate-600">{[row.fileClass || "—", row.sexToVerify ? `${row.sexe} (sexe à vérifier)` : row.sexe || "?", row.birthDisplay || "—"].join(" · ")}</p>
              <p className={`text-[13px] font-semibold ${STATE_STYLE[row.state].text}`}>{row.message || "Matricule : donné à l'enregistrement"}</p>
            </li>
          ))}
        </ul>
        <div className="hidden min-w-0 overflow-x-auto md:block">
          <table className="w-full min-w-[900px] text-left text-sm" data-import-table>
            <thead className="text-xs text-slate-500"><tr>{["Ligne", "État", "Nom, post-nom, prénom", "Sexe", "Date de naissance", "Classe", "Matricule", "Ce qu'il faut faire"].map((head) => <th key={head} className="px-2 py-2 font-semibold">{head}</th>)}</tr></thead>
            <tbody>
              {analysis.rows.map((row) => (
                <tr key={row.line} className={`border-t border-slate-100 ${STATE_STYLE[row.state].row}`}>
                  <td className="px-2 py-2">{row.line}</td>
                  <td className="px-2 py-2"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${STATE_STYLE[row.state].badge}`}>{STATE_LABEL[row.state]}</span></td>
                  <td className="px-2 py-2">{importRowFullName(row)}</td>
                  <td className="px-2 py-2">{row.state === "refused" && !["M", "F"].includes(row.sexe) ? "—" : row.sexToVerify ? <span data-sexe-a-verifier className="whitespace-nowrap font-semibold text-amber-900">{row.sexe} · à vérifier</span> : row.sexe}</td>
                  <td className="px-2 py-2">{row.birthDisplay || "—"}</td>
                  <td className="px-2 py-2">{row.fileClass || "—"}</td>
                  <td className="px-2 py-2">{row.state === "refused" ? "—" : "donné à l'enregistrement"}</td>
                  <td className={`max-w-[340px] px-2 py-2 font-semibold ${STATE_STYLE[row.state].text}`}>{row.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <ButtonBar className="grid gap-2 sm:grid-cols-2">
        <button type="button" className="primary-button w-full justify-center whitespace-normal text-center" disabled={busy || total === 0} onClick={onSave}>
          <ButtonLoading busy={busy} label="Enregistrement des élèves…" shortLabel="Enregistrement…">{`Enregistrer les ${total} ${plural(total, "élève prêt", "élèves prêts")}${analysis.toPlace ? ` (dont ${analysis.toPlace} à placer)` : ""}`}</ButtonLoading>
        </button>
        <button type="button" className="secondary-button w-full justify-center" disabled={busy} onClick={onOther}>Choisir un autre fichier</button>
      </ButtonBar>
    </>
  );
}

/** Compte rendu (petit lot n° 2) : espace insécable après « et avant », « : », « ; », « ? » et « ! » : jamais un guillemet ou un signe seul en début de ligne. */
function frenchNbsp(text: string) {
  return text.replace(/« /g, "«\u00a0").replace(/ (»|:|;|\?|!)/g, "\u00a0$1");
}

function ReportView({ report, userName, onOpenToPlace, onClose }: { report: Report; userName: string; onOpenToPlace?: () => void; onClose: () => void }) {
  const toPlace = report.created.filter((item) => !item.student.className).length;
  const at = report.at;
  const when = `le ${at.toLocaleDateString("fr-FR")} à\u00a0${at.getHours()}\u00a0h\u00a0${String(at.getMinutes()).padStart(2, "0")}`;
  return (
    <>
      <p className="text-[13px] text-slate-600">{report.fileName} · {when} · par {userName}</p>
      <div className="grid grid-cols-2 gap-2">
        <Counter value={report.created.length} label={plural(report.created.length, "élève créé", "élèves créés")} tone="border-green-200 bg-green-50 text-green-800" />
        <Counter value={report.refused.length} label={plural(report.refused.length, "ligne refusée", "lignes refusées")} tone="border-red-200 bg-red-50 text-red-800" />
      </div>
      {report.created.length > 0 && <section className="min-w-0 rounded border border-slate-200 bg-white p-3" data-import-created>
        <h3 className="font-bold text-ink">Créés</h3>
        {/* Petit lot n° 2 (22/12/2026) : espaces insécables entre les guillemets et les mots, et avant « : » (jamais un guillemet seul à 320 px). */}
        <p className="mb-2 text-[13px] text-slate-600">Matricules donnés automatiquement.{toPlace > 0 && <>{" Les élèves «\u00a0à placer\u00a0» attendent leur classe dans «\u00a0Élèves à\u00a0placer\u00a0»\u00a0: ils ne doivent aucun frais tant qu'ils ne sont pas placés."}</>}</p>
        <ul className="grid min-w-0 gap-1">
          {report.created.map(({ student }) => (
            <li key={student.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 border-t border-slate-100 pt-1 text-sm">
              <span className="min-w-0 break-words font-semibold">{importRowFullName(student)}{student.sexToVerify && <span data-sexe-a-verifier className="ml-2 whitespace-nowrap rounded bg-amber-50 px-1.5 py-0.5 text-xs font-bold text-amber-900">Masculin par défaut · sexe à vérifier</span>}</span>
              <span className={`min-w-0 break-words ${student.className ? "text-slate-600" : "font-semibold text-blue-900"}`}>{student.className ? [student.className, student.option].filter(Boolean).join(" ") : "À placer\u00a0: pas encore de classe"}</span>
              <span className="whitespace-nowrap text-slate-500"><Matricule value={student.matricule} /></span>
            </li>
          ))}
        </ul>
        {/* Petit lot 1.86.2 : espaces insécables : « Élèves à placer » (1) reste d'un bloc, seul « Ouvrir » peut être au-dessus (jamais « (1) » seul à 320 px). */}
        {toPlace > 0 && onOpenToPlace && <button type="button" className="primary-button mt-3 w-full justify-center whitespace-normal text-center" onClick={onOpenToPlace}>{`Ouvrir «\u00a0Élèves\u00a0à\u00a0placer\u00a0»\u00a0(${toPlace})`}</button>}
      </section>}
      {report.refused.length > 0 && <section className="min-w-0 rounded border border-red-200 bg-white p-3" data-import-refused>
        <h3 className="font-bold text-red-800">Refusées</h3>
        <p className="mb-2 text-[13px] text-slate-600">Rien n'a été créé pour ces lignes.</p>
        <ul className="grid min-w-0 gap-1">
          {report.refused.map((row) => <li key={row.line} className="min-w-0 break-words border-t border-slate-100 pt-1 text-sm"><span className="font-semibold">Ligne {row.line} · {importRowFullName(row) || "sans nom"}</span> <span className="text-red-800">{frenchNbsp(row.message)}</span></li>)}
        </ul>
        <button type="button" className="secondary-button mt-3 w-full justify-center" onClick={() => void downloadRefusedRows(report.refused)}>Télécharger les lignes refusées (Excel)</button>
        <p className="mt-1 text-[13px] text-slate-600">Le fichier téléchargé garde ces {report.refused.length} {plural(report.refused.length, "ligne", "lignes")} avec la raison à côté : corrigez-les, puis importez-le de nouveau.</p>
      </section>}
      <button type="button" className="secondary-button w-full justify-center" onClick={onClose}>Fermer</button>
    </>
  );
}
