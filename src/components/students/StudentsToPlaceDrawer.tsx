import { useEffect, useMemo, useState } from "react";
import { AdminDrawer } from "../ui";
import type { SchoolClassRecord, SchoolSection, Student } from "../../types";
import { loadAllStudentResults } from "../../services/studentPagination";
import { placeStudentsInSubclass } from "../../services/provisioning";
import { studentsToPlace, type StudentsToPlaceGroup } from "../../utils/studentPlacement.js";
import { userFacingError } from "../../utils/userFacingError";

// Liste « Élèves à placer » (11/12/2026) : élèves restés dans une classe parent qui a des sous-classes,
// ou en Humanités sans option. Aucun déplacement automatique : l'école choisit la sous-classe.
// Aucun montant n'est affiché ni modifié (seule la sous-classe change, jamais la classe ni l'option).

const MAX_PER_REQUEST = 100;
const fullName = (student: Student) => [student.nom, student.postnom, student.prenom].filter(Boolean).join(" ") || "Élève sans nom";
const plural = (count: number, one: string, many: string) => (count >= 2 ? many : one);

export function StudentsToPlaceDrawer({ schoolId, schoolYearId, classes, classesLoaded, allowedSections, fallbackStudents, onClose, onPlaced }: {
  schoolId: string;
  schoolYearId: string;
  classes: SchoolClassRecord[];
  classesLoaded: boolean;
  allowedSections?: readonly SchoolSection[];
  fallbackStudents: Student[];
  onClose: () => void;
  onPlaced?: (message: string) => void;
}) {
  const [students, setStudents] = useState<Student[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [groupChoice, setGroupChoice] = useState<Record<string, string>>({});
  const [rowChoice, setRowChoice] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    setStudents(null);
    setLoadError("");
    loadAllStudentResults({ schoolId, schoolYearId, search: "", archive: "active", section: "all", className: "", option: "", allowedSections }, fallbackStudents)
      .then((items) => { if (!cancelled) setStudents(items); })
      .catch((cause) => { if (!cancelled) setLoadError(userFacingError(cause, "Chargement des élèves impossible. Veuillez réessayer.")); });
    return () => { cancelled = true; };
    // Le chargement se fait à l'ouverture ; la flèche de l'en-tête recharge l'écran.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolId, schoolYearId, (allowedSections ?? []).join("|")]);

  const groups = useMemo(() => {
    if (!students || !classesLoaded) return [];
    return studentsToPlace(classes, students, schoolId, schoolYearId)
      .filter((group) => !allowedSections?.length || allowedSections.includes(group.section as SchoolSection));
  }, [allowedSections, classes, classesLoaded, schoolId, schoolYearId, students]);
  const total = groups.reduce((sum, group) => sum + group.students.length, 0);

  async function place(group: StudentsToPlaceGroup<Student>, studentIds: string[], subclassId: string) {
    if (busy) return;
    const subclass = group.subclasses.find((item) => item.id === subclassId);
    if (!subclass) { setError(`Choisissez la sous-classe de la ${group.label}.`); return; }
    if (!studentIds.length) { setError("Cochez au moins un élève."); return; }
    setBusy(true);
    setError("");
    setMessage("");
    const placed: string[] = [];
    try {
      for (let start = 0; start < studentIds.length; start += MAX_PER_REQUEST) {
        const chunk = studentIds.slice(start, start + MAX_PER_REQUEST);
        await placeStudentsInSubclass({ schoolId, schoolYearId, subclassId, studentIds: chunk });
        placed.push(...chunk);
      }
    } catch (cause) {
      setError(userFacingError(cause, "Placement impossible. Veuillez réessayer."));
    } finally {
      if (placed.length) {
        const done = new Set(placed);
        setStudents((current) => (current ?? []).map((student) => done.has(student.id) ? { ...student, subClassId: subclassId } : student));
        setSelected((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !done.has(id))));
        const text = `${placed.length} ${plural(placed.length, "élève placé", "élèves placés")} en ${group.label} ${subclass.label}.`;
        setMessage(text);
        onPlaced?.(text);
      }
      setBusy(false);
    }
  }

  return (
    <AdminDrawer title="Élèves à placer" onClose={onClose} closeLabel="Fermer la liste des élèves à placer" locked={busy}>
      <div className="grid min-w-0 gap-3">
        <p className="text-sm text-slate-600">
          Ces élèves sont dans une classe qui a des sous-classes, sans sous-classe, ou en Humanités sans option.
          Choisissez leur sous-classe : seule la sous-classe change, la classe, l'option et les frais restent les mêmes.
        </p>
        {message && <p role="status" className="rounded border border-mint/30 bg-mint/10 p-3 text-sm font-semibold text-mint">{message}</p>}
        {(error || loadError) && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700">{error || loadError}</p>}
        {!loadError && (students === null || !classesLoaded) && <p className="text-sm text-slate-500">Chargement des élèves…</p>}
        {students !== null && classesLoaded && total === 0 && <p className="rounded border border-slate-200 bg-white p-3 text-sm text-slate-600">Aucun élève à placer : tous les élèves sont dans leur sous-classe et leur option.</p>}
        {total > 0 && <p className="text-sm font-semibold text-ink">{total} {plural(total, "élève à placer", "élèves à placer")}</p>}
        {groups.map((group) => {
          const ids = group.students.map((student) => student.id);
          const checked = ids.filter((id) => selected[id]);
          const allChecked = checked.length === ids.length && ids.length > 0;
          return (
            <section key={group.key} aria-label={`À placer : ${group.label}`} className="grid min-w-0 gap-2 rounded border border-slate-200 bg-white p-3">
              <h3 className="text-sm font-semibold text-ink">
                {group.label} — {group.students.length} {group.code === "missing-option"
                  ? plural(group.students.length, "élève sans option", "élèves sans option")
                  : plural(group.students.length, "élève sans sous-classe", "élèves sans sous-classe")}
              </h3>
              {group.code === "missing-option" ? (
                <p className="text-xs text-slate-600">Choisissez l'option de chaque élève depuis sa fiche (l'option peut changer ses frais ; s'il a déjà payé, c'est le caissier qui la change).</p>
              ) : (
                <div className="grid min-w-0 gap-2 sm:grid-cols-[auto_1fr_auto] sm:items-center">
                  <label className="flex min-w-0 items-center gap-2 text-sm">
                    <input type="checkbox" checked={allChecked} disabled={busy}
                      onChange={(event) => setSelected((current) => ({ ...current, ...Object.fromEntries(ids.map((id) => [id, event.target.checked])) }))} />
                    Tout cocher
                  </label>
                  <select className="input min-w-0" aria-label={`Sous-classe pour la sélection de ${group.label}`} value={groupChoice[group.key] ?? ""} disabled={busy}
                    onChange={(event) => setGroupChoice((current) => ({ ...current, [group.key]: event.target.value }))}>
                    <option value="">Choisir la sous-classe</option>
                    {group.subclasses.map((item) => <option key={item.id} value={item.id}>{group.label} {item.label}</option>)}
                  </select>
                  <button type="button" className="primary-button justify-center whitespace-normal" disabled={busy || !checked.length || !groupChoice[group.key]}
                    onClick={() => void place(group, checked, groupChoice[group.key] ?? "")}>
                    Placer la sélection ({checked.length})
                  </button>
                </div>
              )}
              <ul className="grid min-w-0 gap-1">
                {group.students.map((student) => (
                  <li key={student.id} className="grid min-w-0 gap-2 border-t border-slate-100 pt-2 sm:grid-cols-[1fr_auto_auto] sm:items-center">
                    <label className="flex min-w-0 items-center gap-2 text-sm">
                      {group.code === "missing-subclass" && <input type="checkbox" checked={Boolean(selected[student.id])} disabled={busy}
                        onChange={(event) => setSelected((current) => ({ ...current, [student.id]: event.target.checked }))} />}
                      <span className="min-w-0 break-words"><span className="font-medium">{fullName(student)}</span>{student.matricule ? <span className="text-slate-500"> · {student.matricule}</span> : null}</span>
                    </label>
                    {group.code === "missing-subclass" && <>
                      <select className="input min-w-0" aria-label={`Sous-classe de ${fullName(student)}`} value={rowChoice[student.id] ?? ""} disabled={busy}
                        onChange={(event) => setRowChoice((current) => ({ ...current, [student.id]: event.target.value }))}>
                        <option value="">Sous-classe</option>
                        {group.subclasses.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                      </select>
                      <button type="button" className="secondary-button justify-center" disabled={busy || !rowChoice[student.id]}
                        onClick={() => void place(group, [student.id], rowChoice[student.id] ?? "")}>Placer</button>
                    </>}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </AdminDrawer>
  );
}
