import { useEffect, useState } from "react";
import type { School, SchoolYear } from "../../types";
import { LoadingSkeleton } from "../../components/ui";
import { ChoiceList } from "../../components/ui/ChoiceList";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { Notice } from "../../components/ui/Notice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { dateHourText } from "../../utils/schoolTime.js";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { userFacingError } from "../../utils/userFacingError";
import { ConsolidatedGradesView } from "../teacher/ConsolidatedGradesView";
import { loadDirectorConsolidatedReport } from "../teacher/gradePublicationService";
import type { ConsolidatedClassReport } from "../teacher/consolidatedGrades";
import { editableGradingSlots, gradingSlotLabels, type EditableGradingSlot } from "../teacher/teacherGrading";
import { cancelGradeValidation, loadGradeValidationStatus, loadTitularClasses, loadTitularReport, missingCoursesText, validateGrades, type TitularClass, type TitularValidationStatus } from "./gradeValidation";
import { ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

const tones = {
  warning: "border-amber-200 bg-amber-50 text-amber-900",
  success: "border-green-200 bg-green-50 text-green-900",
  danger: "border-red-200 bg-red-50 text-red-800",
};
export function GradeNotice({ tone, title, children }: { tone: keyof typeof tones; title: string; children?: string }) {
  return <div role="status" className={`rounded border p-3 text-sm ${tones[tone]}`} data-grade-notice={tone}><p className="font-bold">{title}</p>{children && <p className="mt-1">{children}</p>}</div>;
}

// Écran du titulaire : il choisit sa classe et la période, voit les cours encodés ou manquants, puis valide.
// Le Préfet ou le Directeur des études ne publie qu'après cette validation (le serveur refuse sinon).
// `direction` : le Directeur de la section ou le Préfet valide une classe SANS titulaire (choix B, 15/12/2026).
export function GradeValidationContent({ school, year, direction, initialSlot = "period_1" }: { school: School; year: SchoolYear; direction?: { id: string; name: string }; initialSlot?: EditableGradingSlot }) {
  const [classes, setClasses] = useState<Array<Pick<TitularClass, "id" | "name">> | undefined>(() => direction && [direction]);
  const [classId, setClassId] = useState(direction?.id ?? "");
  const [slot, setSlot] = useState<EditableGradingSlot>(initialSlot);
  const [status, setStatus] = useState<TitularValidationStatus>();
  const [report, setReport] = useState<ConsolidatedClassReport>();
  const [showReport, setShowReport] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const retry = useLoadRetry(Boolean(loadError), () => setLoadError(""));
  const selected = classes?.find((item) => item.id === classId);

  const forDirection = Boolean(direction);
  useEffect(() => {
    if (forDirection) return undefined;
    let active = true;
    loadTitularClasses({ schoolId: school.id, schoolYearId: year.id }).then((value) => {
      if (!active) return;
      setClasses(value.classes);
      setClassId((current) => value.classes.some((item) => item.id === current) ? current : value.classes[0]?.id ?? "");
    }).catch((cause: unknown) => { if (active) setLoadError(loadErrorMessage(cause)); });
    return () => { active = false; };
  }, [school.id, year.id, forDirection, retry.token]);

  useEffect(() => {
    if (!classId) return undefined;
    let active = true;
    setStatus(undefined);
    loadGradeValidationStatus(school.id, year.id, classId)
      .then((value) => { if (active) setStatus(value); })
      .catch((cause: unknown) => { if (active) setLoadError(loadErrorMessage(cause)); });
    return () => { active = false; };
  }, [school.id, year.id, classId, attempt, retry.token]);

  async function openReport() {
    setShowReport(true);
    if (report) return;
    setError("");
    try { setReport((await (direction ? loadDirectorConsolidatedReport(school.id, year.id, classId) : loadTitularReport({ schoolId: school.id, schoolYearId: year.id, classId }))).report); }
    catch (cause) { setError(loadErrorMessage(cause)); }
  }
  async function act(kind: "validate" | "cancel") {
    const current = status?.validations[slot];
    if (busy || !current) return;
    setBusy(true); setError("");
    const scope = { schoolId: school.id, schoolYearId: year.id, classId, slot };
    try {
      if (kind === "validate") await validateGrades({ ...scope, expectedFingerprint: current.fingerprint });
      else await cancelGradeValidation(scope);
    } catch (cause) { setError(userFacingError(cause, "Validation impossible.")); }
    // Réussite ou refus : on relit l'état exact du serveur.
    setReport(undefined); setShowReport(false); setAttempt((value) => value + 1); setBusy(false);
  }

  const state = status?.validations[slot];
  const period = status?.periods?.[slot];
  const courses = period?.courses ?? [];
  const missing = courses.filter((course) => !course.encoded);
  const archived = year.status !== "active";
  return <div className="grid gap-4">
    <ErrorNotice error={loadError} onRetry={retry.retry} load={classes ? "L'état de la validation n'a pas pu être chargé" : "Vos classes n'ont pas pu être chargées"} /><ErrorNotice error={error} load={showReport && !report ? "La fiche n'a pas pu être chargée" : undefined} />
    {!classes && !loadError && <LoadingSkeleton label="Chargement des classes…" shape="rows" />}
    {classes?.length === 0 && <p role="status" className="rounded border border-slate-200 bg-white p-3 text-sm text-slate-600">Vous n'êtes titulaire d'aucune classe. Seul le titulaire valide les cotes de sa classe.</p>}
    {selected && <>
      {/* Téléphone (24/12/2026) : Classe et Période dans la barre commune, une ligne. Ordinateur : sur une ligne. */}
      <div className="grid gap-4" data-drawer-line><ButtonBar phoneOnly>
        {!direction && <ChoiceList label="Classe" floating value={classId} options={classes!.map((item) => ({ value: item.id, label: item.name }))} onChange={(value) => { setClassId(value); setReport(undefined); setShowReport(false); setError(""); }} />}
        <label className="grid content-start self-start gap-1 text-sm font-semibold" data-line="list">Période<select className="input font-normal" value={slot} onChange={(event) => { setSlot(event.target.value as EditableGradingSlot); setError(""); }}>
          {editableGradingSlots.map((item) => <option key={item} value={item}>{gradingSlotLabels[item]}</option>)}
        </select></label></ButtonBar>
      </div>
      {status && <p className="text-sm text-slate-600">{status.titular ? `${status.titular.name}, titulaire de la classe ${selected.name}` : `${selected.name} · classe sans titulaire`}</p>}
      {status && direction && status.titular && <GradeNotice tone="warning" title="Cette classe a maintenant un titulaire.">Lui seul valide les cotes.</GradeNotice>}
      {status && period && (state?.validated
        ? <GradeNotice tone="success" title="Cotes validées.">{state.withoutTitular
          ? `Validé sans titulaire, par ${state.validatedByName ?? "la Direction des études"}, ${dateHourText(state.validatedAt, school.timeZone)}. La publication est possible.`
          : `Validé par ${state.validatedByName ?? status.titular?.name ?? "le titulaire"}, titulaire, ${dateHourText(state.validatedAt, school.timeZone)}. Le Préfet des études ou le Directeur des études peut publier.`}</GradeNotice>
        : courses.length === 0 ? <GradeNotice tone="warning" title="Aucun cours n'est affecté à cette classe.">La Direction des études doit d'abord faire les affectations.</GradeNotice>
        : missing.length > 0 && !status.singleTeacher ? <GradeNotice tone="warning" title={missingCoursesText(missing.map((course) => course.name))}>La validation est possible quand tous les cours sont encodés.</GradeNotice>
        : !period.canValidate ? <GradeNotice tone="warning" title="Aucun élève n'a toutes ses cotes pour cette période.">La validation est possible dès qu'un élève a un résultat complet.</GradeNotice>
        : state?.stale ? <GradeNotice tone="warning" title="Des cotes ont changé depuis votre validation.">Vérifiez la fiche, puis validez de nouveau.</GradeNotice>
        : <GradeNotice tone="warning" title="Cotes prêtes à valider.">Vérifiez la fiche, puis validez.</GradeNotice>)}
      {!status && !loadError && <LoadingSkeleton label="Chargement de l'état des cotes…" shape="rows" />}
      {status && courses.length > 0 && <section className="grid gap-2 rounded border border-slate-200 bg-white p-3 text-sm">
        <h3 className="font-bold">Cours de la classe · {courses.length - missing.length} sur {courses.length} encodés</h3>
        <ul className="grid gap-2 sm:grid-cols-2">{courses.map((course, index) => <li key={`${course.name}-${index}`} className="flex min-w-0 items-center justify-between gap-2 rounded border border-slate-200 p-2">
          <span className="min-w-0 break-words"><strong>{course.name}</strong>{course.teacherName && <span className="block text-xs text-slate-500">{course.teacherName}</span>}</span>
          <span className={`shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-xs font-bold ${course.encoded ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>{course.encoded ? "Encodé" : "Manquant"}</span>
        </li>)}</ul>
      </section>}
      {status?.singleTeacher && !direction && <p className="rounded border border-slate-200 bg-white p-3 text-sm text-slate-600">En Maternelle et au Primaire, l'enseignant de la classe est son titulaire d'office.</p>}
      {archived && <Notice tone="wait">Année archivée : consultation uniquement.</Notice>}
      {status && period && <ButtonBar className="button-pair">
        <button type="button" className="secondary-button" onClick={() => void openReport()}>Voir la fiche</button>
        {state?.validated
          ? <button type="button" className="secondary-button" disabled={busy || archived} onClick={() => void act("cancel")}>Annuler la validation</button>
          : <button type="button" className="primary-button" disabled={busy || archived || !state || !period?.canValidate} onClick={() => void act("validate")}><ButtonLoading busy={busy} label="Validation des cotes…" shortLabel="Validation…">{"Valider"}</ButtonLoading></button>}
      </ButtonBar>}
      {showReport && (report ? <ConsolidatedGradesView report={report} school={school} year={year} className={selected.name} /> : !error && <LoadingSkeleton label="Chargement de la fiche…" shape="rows" />)}
    </>}
  </div>;
}
