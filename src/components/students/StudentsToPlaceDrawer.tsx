import { useMemo, useState } from "react";
import { AdminDrawer } from "../ui";
import { ErrorNotice } from "../ui/ErrorNotice";
import type { ExamPendingStudent, School, SchoolSection, Student } from "../../types";
import { placeStudents, resolveExamPending, type ExamPendingDecision, type StudentPlacementResult } from "../../services/provisioning";
import { studentsToPlace, type StudentsToPlaceGroup } from "../../utils/studentPlacement.js";
import { normalizeSchoolOptions, schoolOptionDisplayName } from "../../utils/schoolOptions";
import { userFacingError } from "../../utils/userFacingError";
import type { StudentsToPlaceState } from "../../hooks/useStudentsToPlace";
import { Notice } from "../ui/Notice";
import { Matricule } from "../ui/Matricule";
import { LoadingSkeleton } from "../ui/Skeleton";
import { useBackLevel } from "../ui/drawerLevel";
import { ButtonBar } from "../ui/ButtonBar";
import { usePhone } from "../../hooks/useSmallPhone";

// Liste « Élèves à placer » (maquette validée par Pacifique le 12/12/2026).
// - Chaque classe montre ses 3 premiers élèves, puis « Voir les N autres » déplie toute la liste.
// - « Tout cocher » en haut de chaque classe, sous son titre.
// - « Placer les cochés dans… » : une sous-classe (frais inchangés) ou, en Humanités sans option, une option
//   (effet « avant → après » par élève montré AVANT Confirmer ; un élève qui a déjà payé cette année est refusé).
// Aucun déplacement automatique : c'est l'école qui place.

const FIRST_ROWS = 3;
const MAX_PER_REQUEST = 100;
const plural = (count: number, one: string, many: string) => (count >= 2 ? many : one);
const fullName = (student: { nom?: string; postnom?: string; prenom?: string }) => [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ") || "Élève sans nom";

type Group = StudentsToPlaceGroup<Student>;
// label : texte complet (confirmation, message) ; short : texte de la liste, jamais coupé (« - A » quand l'option est dans le titre).
type Target = { kind: "subclass"; id: string; label: string; short: string } | { kind: "option"; option: string; label: string; short: string };
type Pending = { group: Group; ids: string[]; target: Target; preview: StudentPlacementResult };

function money(minor: number, currency: "CDF" | "USD") {
  const value = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(minor / 100);
  return currency === "USD" ? `${value} $` : `${value} FC`;
}

export function StudentsToPlaceDrawer({ school, schoolYearId, placement, onClose }: {
  school: School;
  schoolYearId: string;
  placement: StudentsToPlaceState;
  onClose: () => void;
}) {
  const phone = usePhone();
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [patches, setPatches] = useState<Record<string, Partial<Student>>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const options = useMemo(() => normalizeSchoolOptions(school.schoolOptions), [school.schoolOptions]);
  const groups = useMemo(() => {
    if (!placement.loaded) return [];
    const students = placement.students.map((student) => patches[student.id] ? { ...student, ...patches[student.id] } : student);
    const sections = placement.allowedSections ?? [];
    return studentsToPlace(placement.classes, students, school.id, schoolYearId)
      .filter((group) => !sections.length || sections.includes(group.section as SchoolSection));
  }, [patches, placement.allowedSections, placement.classes, placement.loaded, placement.students, school.id, schoolYearId]);
  const [resolved, setResolved] = useState<Record<string, true>>({});
  const [examChoice, setExamChoice] = useState<{ student: ExamPendingStudent; decision: ExamPendingDecision } | null>(null);
  const examPending = placement.examPending.filter((item) => !resolved[item.id]);
  const total = groups.reduce((sum, group) => sum + group.students.length, 0) + examPending.length;

  async function confirmExam() {
    if (!examChoice || busy) return;
    const { student, decision } = examChoice;
    setBusy(true); setError(""); setMessage("");
    try {
      await resolveExamPending({ schoolId: school.id, pendingId: student.id, decision });
      setResolved((current) => ({ ...current, [student.id]: true }));
      setMessage(decision === "passed" ? `${fullName(student)} : réussi, fin de scolarité.` : `${fullName(student)} reprend l'année en ${examPendingClass(student)}.`);
      setExamChoice(null);
    } catch (cause) {
      setError(userFacingError(cause, "Décision impossible. Veuillez réessayer."));
    } finally { setBusy(false); }
  }

  function targetsOf(group: Group): Target[] {
    if (group.code === "missing-subclass") {
      // Option déjà dans le titre du bloc (Humanités) : seulement « - A », « - B »… pour ne jamais couper le texte.
      const optionInTitle = placement.classes.some((item) => item.id === group.subclasses[0]?.id && Boolean(item.classOptionKey));
      return group.subclasses.map((item) => ({ kind: "subclass", id: item.id, label: `${group.label} - ${item.label}`, short: optionInTitle ? `- ${item.label}` : `${group.label} - ${item.label}` }));
    }
    // Les vrais noms des options de l'école (liste de l'école), écrits pareil partout.
    return group.parentClassId ? options.map((option) => { const name = schoolOptionDisplayName(school, option); return { kind: "option", option, label: name, short: name }; }) : [];
  }
  const targetValue = (target: Target) => target.kind === "subclass" ? `sous-classe:${target.id}` : `option:${target.option}`;

  async function prepare(group: Group) {
    const ids = group.students.map((student) => student.id).filter((id) => selected[id]);
    const target = targetsOf(group).find((item) => targetValue(item) === choice[group.key]);
    if (!ids.length || !target || busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const preview = await placeStudents({ schoolId: school.id, schoolYearId, studentIds: ids.slice(0, MAX_PER_REQUEST), mode: "preview",
        ...(target.kind === "subclass" ? { subclassId: target.id } : { option: target.option, parentClassId: group.parentClassId ?? "" }) });
      setPending({ group, ids: ids.slice(0, MAX_PER_REQUEST), target, preview });
    } catch (cause) {
      setError(userFacingError(cause, "Préparation impossible. Veuillez réessayer."));
    } finally { setBusy(false); }
  }

  async function confirm() {
    if (!pending || busy) return;
    const ids = pending.preview.students.filter((row) => !row.refused).map((row) => row.id);
    if (!ids.length) return;
    setBusy(true); setError("");
    try {
      const { target, group } = pending;
      await placeStudents({ schoolId: school.id, schoolYearId, studentIds: ids, mode: "apply",
        ...(target.kind === "subclass" ? { subclassId: target.id } : { option: target.option, parentClassId: group.parentClassId ?? "" }) });
      const placementClass = placement.classes.find((item) => item.parentClassId === group.parentClassId && item.classOptionKey
        && item.classOptionKey.split("::").at(-1)?.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase() === (target.kind === "option" ? target.option : "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase());
      const patch: Partial<Student> = target.kind === "subclass" ? { subClassId: target.id } : { option: target.option, ...(placementClass?.classOptionKey ? { classOptionKey: placementClass.classOptionKey } : {}) };
      setPatches((current) => ({ ...current, ...Object.fromEntries(ids.map((id) => [id, { ...current[id], ...patch }])) }));
      setSelected((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !ids.includes(id))));
      setMessage(`${ids.length} ${plural(ids.length, "élève placé", "élèves placés")} dans ${target.kind === "subclass" ? target.label : `l'option ${target.label} (${group.label})`}.`);
      setPending(null);
    } catch (cause) {
      setError(userFacingError(cause, "Placement impossible. Veuillez réessayer."));
    } finally { setBusy(false); }
  }

  return (
    <AdminDrawer title="Élèves à placer" onClose={onClose} closeLabel="Fermer la liste des élèves à placer" locked={busy} width="wide">
      <div className="grid min-w-0 gap-3" data-students-to-place>
        <Notice tone="info">
          Placez vos élèves AVANT de créer les frais : les frais suivent l'option de chaque élève.
        </Notice>
        {message && <Notice tone="info" role="status">{message}</Notice>}
        <ErrorNotice error={error} />
        {!placement.loaded && <div data-students-to-place-loading><LoadingSkeleton label="Chargement des classes…" shape="rows" count={3} /></div>}
        {placement.examPendingError && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">Lecture des élèves en attente de l'Examen d'État impossible. Fermez et rouvrez la liste.</p>}
        {placement.loaded && total === 0 && <p className="rounded border border-slate-200 bg-white p-3 text-sm text-slate-600">Aucun élève à placer : tous les élèves sont dans leur classe, leur sous-classe et leur option.</p>}
        {total > 0 && <p className="font-bold text-ink">{total} {plural(total, "élève à placer", "élèves à placer")}</p>}
        {examPending.length > 0 && <ExamPendingGroup students={examPending} busy={busy} onChoose={(student, decision) => { setError(""); setExamChoice({ student, decision }); }} />}
        {groups.map((group) => {
          const ids = group.students.map((student) => student.id);
          const checked = ids.filter((id) => selected[id]);
          const open = Boolean(expanded[group.key]);
          const visible = open ? group.students : group.students.slice(0, FIRST_ROWS);
          const hiddenCount = group.students.length - visible.length;
          const targets = targetsOf(group);
          // Téléphone (24/12/2026) : dans la même rangée que « Placer ».
          const more = <>
              {hiddenCount > 0 && <button type="button" className="w-full border-t border-slate-100 px-3 py-2 text-left text-sm font-semibold text-blue-700 hover:bg-blue-50"
                onClick={() => setExpanded((current) => ({ ...current, [group.key]: true }))}>Voir les {hiddenCount} autres</button>}
              {open && group.students.length > FIRST_ROWS && <button type="button" className="w-full border-t border-slate-100 px-3 py-2 text-left text-sm font-semibold text-slate-600 hover:bg-slate-50"
                onClick={() => setExpanded((current) => ({ ...current, [group.key]: false }))}>Réduire la liste</button>}
          </>;
          if (group.code === "no-class") return <NoClassGroup key={group.key} group={group} />;
          return (
            <section key={group.key} aria-label={`À placer : ${group.label}`} className="min-w-0 overflow-hidden rounded border border-slate-200 bg-white">
              <h3 className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-[15px] font-bold text-ink">
                {group.label} <span className="font-semibold text-orange-800">— {group.students.length} {group.code === "missing-option"
                  ? plural(group.students.length, "élève sans option", "élèves sans option")
                  : plural(group.students.length, "élève sans sous-classe", "élèves sans sous-classe")}</span>
              </h3>
              <label className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 text-sm font-medium">
                <input type="checkbox" className="h-[18px] w-[18px]" checked={checked.length === ids.length && ids.length > 0} disabled={busy}
                  onChange={(event) => setSelected((current) => ({ ...current, ...Object.fromEntries(ids.map((id) => [id, event.target.checked])) }))} />
                Tout cocher ({ids.length})
              </label>
              <div className="hidden grid-cols-[28px_repeat(3,minmax(0,1fr))_auto] gap-x-3 px-3 pt-2 text-xs font-semibold text-slate-500 sm:grid" aria-hidden="true">
                <span /><span>Nom</span><span>Post-nom</span><span>Prénom</span><span>Matricule</span>
              </div>
              <ul className="min-w-0">
                {visible.map((student) => (
                  <li key={student.id} className="border-b border-slate-100 px-3 py-2 last:border-b-0">
                    <label className="grid min-w-0 cursor-pointer grid-cols-[28px_minmax(0,1fr)] items-baseline gap-x-3 text-sm sm:grid-cols-[28px_repeat(3,minmax(0,1fr))_auto]">
                      <input type="checkbox" className="h-[18px] w-[18px] self-center" checked={Boolean(selected[student.id])} disabled={busy} aria-label={`Cocher ${fullName(student)}`}
                        onChange={(event) => setSelected((current) => ({ ...current, [student.id]: event.target.checked }))} />
                      <span className="min-w-0 break-words sm:contents">
                        <span className="font-bold">{student.nom}</span> <span>{student.postnom}</span> <span>{student.prenom}</span>
                      </span>
                      <span className="col-start-2 whitespace-nowrap text-[13px] text-slate-500 sm:col-start-auto">{student.matricule || "—"}</span>
                      {group.code === "missing-subclass" && student.previousSubClassLabel && <span className="col-start-2 text-[13px] text-blue-700 sm:col-span-4">L'an dernier : {student.previousSubClassLabel} (seulement proposé)</span>}
                    </label>
                  </li>
                ))}
              </ul>
              {!phone && more}
              <div className="grid min-w-0 gap-2 border-t border-slate-200 bg-slate-50 p-3">
                <select className="input min-w-0" aria-label={`Placer les cochés de ${group.label} dans`} value={choice[group.key] ?? ""} disabled={busy || !targets.length}
                  onChange={(event) => setChoice((current) => ({ ...current, [group.key]: event.target.value }))}>
                  <option value="">{group.code === "missing-option" ? "Placer les cochés dans… (option)" : "Placer les cochés dans…"}</option>
                  {targets.map((target) => <option key={targetValue(target)} value={targetValue(target)}>{target.short}</option>)}
                </select>
                <ButtonBar phoneOnly>
                  {phone && more}
                  <button type="button" className="primary-button w-full justify-center" disabled={busy || !checked.length || !choice[group.key]}
                    onClick={() => void prepare(group)}>Placer ({checked.length})</button>
                </ButtonBar>
              </div>
            </section>
          );
        })}
      </div>
      {pending && <ConfirmPlacement pending={pending} busy={busy} onCancel={() => setPending(null)} onConfirm={() => void confirm()} />}
      {examChoice && <ConfirmExamDecision choice={examChoice} busy={busy} onCancel={() => setExamChoice(null)} onConfirm={() => void confirmExam()} />}
    </AdminDrawer>
  );
}

/** Import Excel, variante B : élèves créés sans classe (classe du fichier inconnue). Ils se placent par leur fiche. */
function NoClassGroup({ group }: { group: Group }) {
  return (
    <section aria-label="À placer : sans classe" className="min-w-0 overflow-hidden rounded border border-blue-200 bg-white" data-no-class>
      <h3 className="border-b border-blue-200 bg-blue-50 px-3 py-2 text-[15px] font-bold text-ink">
        Sans classe (import Excel) <span className="font-semibold text-blue-900">— {group.students.length} {plural(group.students.length, "élève", "élèves")}</span>
      </h3>
      <p className="border-b border-slate-100 px-3 py-2 text-[13px] text-slate-600">Aucun frais tant qu'ils ne sont pas placés. Pour placer un élève : Élèves, ouvrez sa fiche (stylo), choisissez sa classe, puis Enregistrer.</p>
      <ul className="min-w-0">
        {group.students.map((student) => (
          <li key={student.id} className="min-w-0 border-b border-slate-100 px-3 py-2 text-sm last:border-b-0">
            <span className="font-bold">{student.nom}</span> {student.postnom} {student.prenom}
            <span className="block text-[13px] text-slate-500">{student.matricule && <Matricule value={student.matricule} />}{student.matricule && student.importedClassLabel ? " · " : ""}{student.importedClassLabel ? `Fichier : ${student.importedClassLabel}` : ""}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ConfirmPlacement({ pending, busy, onCancel, onConfirm }: { pending: Pending; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const { preview, target, group } = pending;
  const accepted = preview.students.filter((row) => !row.refused);
  const refused = preview.students.filter((row) => row.refused);
  const title = target.kind === "subclass"
    ? `Placer ${accepted.length} ${plural(accepted.length, "élève", "élèves")} dans ${target.label} ?`
    : `Placer ${accepted.length} ${plural(accepted.length, "élève", "élèves")} dans l'option ${target.label} (${group.label}) ?`;
  // ✕ du tiroir, Retour du téléphone et « Annuler » : ferment cette confirmation seule (un niveau).
  const cancel = useBackLevel(true, () => { if (!busy) onCancel(); });
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center rounded bg-ink/40 p-3">
      <div role="alertdialog" aria-label="Confirmer le placement" className="grid max-h-full w-full max-w-lg min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-lg bg-white shadow-2xl">
        <h3 className="border-b border-slate-200 px-4 py-3 text-[17px] font-bold text-ink">{title}</h3>
        <div className="grid min-w-0 content-start gap-3 overflow-y-auto px-4 py-3 text-sm">
          {target.kind === "subclass" ? <>
            <ul className="list-disc pl-5">{accepted.map((row) => <li key={row.id}>{row.name}</li>)}</ul>
            <p className="rounded border border-green-300 bg-green-50 p-3 text-green-900">Seule la sous-classe change. Frais, montant dû et arriérés : <b>inchangés</b>.</p>
          </> : <>
            {accepted.length > 0 && <div className="rounded border border-orange-300 bg-orange-50 p-3 text-orange-950">
              <p className="font-bold">Effet sur les frais de cette année (par élève) :</p>
              <p className="mt-1 text-[13px]">Avant (sans option) → après ({target.label}) :</p>
              {/* Une ligne par élève, montants sous le nom : rien n'est coupé, ni à 320 ni à 1366. */}
              <ul className="mt-1 grid min-w-0 gap-1" data-placement-fee-effects>
                {accepted.map((row) => <li key={row.id} className="min-w-0 border-t border-orange-200 pt-1">
                  <span className="block break-words">{row.name}</span>
                  <span className="block break-words font-semibold">{money(row.feesBeforeMinor, preview.currency)} → {money(row.feesAfterMinor, preview.currency)}</span>
                </li>)}
              </ul>
              <p className="mt-2">Paiements déjà faits et arriérés des années passées : inchangés.</p>
            </div>}
            {refused.map((row) => <Notice tone="error" key={row.id}>{row.name} n'est pas placé : il a déjà payé cette année, seul le caissier peut changer son option.</Notice>)}
          </>}
        </div>
        <ButtonBar className="grid grid-cols-2 gap-2 border-t border-slate-200 px-4 py-3">
          <button type="button" className="secondary-button w-full justify-center" disabled={busy} onClick={cancel}>Annuler</button>
          <button type="button" className="primary-button w-full justify-center" disabled={busy || accepted.length === 0} onClick={onConfirm}>Confirmer</button>
        </ButtonBar>
      </div>
    </div>
  );
}

/** « 4ème Humanité Sciences » : classe et option de l'élève en attente. */
function examPendingClass(student: Pick<ExamPendingStudent, "className" | "option">) {
  return [student.className, student.option].filter(Boolean).join(" ");
}

/** 1.74.0, étape 3 : 4ème Humanité en attente des résultats de l'Examen d'État.
 * Ils ne sont pas des élèves de l'année : aucun frais, absents des effectifs et des listes de classe. */
function ExamPendingGroup({ students, busy, onChoose }: { students: ExamPendingStudent[]; busy: boolean; onChoose: (student: ExamPendingStudent, decision: ExamPendingDecision) => void }) {
  return (
    <section aria-label="En attente de l'Examen d'État" className="min-w-0 overflow-hidden rounded border border-slate-200 bg-white" data-exam-pending>
      <h3 className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-[15px] font-bold text-ink">
        En attente de l'Examen d'État <span className="font-semibold text-orange-800">— {students.length} {plural(students.length, "élève", "élèves")}</span>
      </h3>
      <p className="border-b border-slate-100 px-3 py-2 text-[13px] text-slate-600">Aucun frais cette année tant que le résultat n'est pas connu. Les arriérés se paient par « Paiement anciens élèves ».</p>
      <ul className="min-w-0">
        {students.map((student) => (
          <li key={student.id} className="grid min-w-0 gap-2 border-b border-slate-100 px-3 py-2 last:border-b-0">
            <p className="min-w-0 break-words text-sm"><span className="font-bold">{student.nom}</span> {student.postnom} {student.prenom}
              <span className="block text-[13px] text-slate-500">{[student.matricule, examPendingClass(student)].filter(Boolean).join(" · ")}</span></p>
            <ButtonBar className="grid min-w-0 grid-cols-2 gap-2" data-exam-pending-actions>
              <button type="button" className="secondary-button w-full justify-center whitespace-normal px-2 text-center leading-tight" disabled={busy} onClick={() => onChoose(student, "passed")}>Réussi : fin de scolarité</button>
              <button type="button" className="primary-button w-full justify-center whitespace-normal px-2 text-center leading-tight" disabled={busy} onClick={() => onChoose(student, "resume")}>Reprend l'année</button>
            </ButtonBar>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ConfirmExamDecision({ choice, busy, onCancel, onConfirm }: { choice: { student: ExamPendingStudent; decision: ExamPendingDecision }; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const { student, decision } = choice;
  const name = fullName(student);
  // ✕ du tiroir, Retour du téléphone et « Annuler » : ferment cette confirmation seule (un niveau).
  const cancel = useBackLevel(true, () => { if (!busy) onCancel(); });
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center rounded bg-ink/40 p-3">
      <div role="alertdialog" aria-label="Confirmer la décision de l'Examen d'État" className="grid max-h-full w-full max-w-lg min-w-0 grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-lg bg-white shadow-2xl">
        <h3 className="border-b border-slate-200 px-4 py-3 text-[17px] font-bold text-ink">{decision === "passed" ? `${name} : réussi, fin de scolarité ?` : `${name} reprend l'année en ${examPendingClass(student)} ?`}</h3>
        <div className="grid min-w-0 content-start gap-2 overflow-y-auto px-4 py-3 text-sm">
          {decision === "passed" ? <>
            <p>Sa fiche de l'ancienne année reste archivée avec le motif « Fin de scolarité ».</p>
            <p>Ses arriérés éventuels restent payables par « Paiement anciens élèves ».</p>
          </> : <>
            <p>Une fiche est créée dans l'année active, en {examPendingClass(student)}, sans sous-classe (à placer ensuite).</p>
            <p className="rounded border border-orange-300 bg-orange-50 p-3 text-orange-950">Les frais de cette année s'appliquent dès maintenant. Les paiements faits pendant l'attente restent comptés une seule fois dans ses arriérés.</p>
          </>}
          <p className="text-slate-600">Cette décision ne peut pas être refaite.</p>
        </div>
        <ButtonBar className="grid grid-cols-2 gap-2 border-t border-slate-200 px-4 py-3">
          <button type="button" className="secondary-button w-full justify-center" disabled={busy} onClick={cancel}>Annuler</button>
          <button type="button" className="primary-button w-full justify-center" disabled={busy} onClick={onConfirm}>Confirmer</button>
        </ButtonBar>
      </div>
    </div>
  );
}
