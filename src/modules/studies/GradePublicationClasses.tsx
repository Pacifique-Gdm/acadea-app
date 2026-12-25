import { useEffect, useMemo, useState } from "react";
import type { School, SchoolSection, SchoolYear } from "../../types";
import { LoadingSkeleton } from "../../components/ui";
import { ChoiceList } from "../../components/ui/ChoiceList";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import { Notice } from "../../components/ui/Notice";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { schoolSectionOrder } from "../../utils/schoolConfig";
import { schoolOptionDisplayName } from "../../utils/schoolOptions";
import { dateHourText } from "../../utils/schoolTime.js";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { userFacingError } from "../../utils/userFacingError";
import { editableGradingSlots, gradingSlotLabels, type EditableGradingSlot } from "../teacher/teacherGrading";
import { GradeNotice } from "./GradeValidationContent";
import { designateTitular, loadClassesStatus, loadTitularCandidates, type ClassPublicationStatus } from "./gradeValidation";
import type { StudyClass, StudySubject } from "./studyTypes";
import { studyClassSection } from "./teacherAssignmentScope";
import { ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";

/** Période et section gardées quand on revient de la fiche ou des options. */
export type PublicationPlace = { slot: EditableGradingSlot; section?: SchoolSection };

function classState(status: ClassPublicationStatus, subjects: StudySubject[]) {
  if (status.validated && status.withoutTitular) return { tone: "bg-green-100 text-green-800", chip: "Validé sans titulaire", detail: `Validé sans titulaire, par ${status.validatedByName ?? "la Direction des études"}` };
  if (!status.titular) return { tone: "bg-red-100 text-red-800", chip: "Sans titulaire", detail: "Vous pouvez valider les cotes à sa place, ou désigner un titulaire." };
  if (status.validated) return { tone: "bg-green-100 text-green-800", chip: "Validé par le titulaire", detail: `Titulaire : ${status.titular.name}` };
  if (status.emptySubjectIds.length) {
    const names = status.emptySubjectIds.map((id) => subjects.find((item) => item.id === id)?.name ?? "Cours non renseigné").sort((a, b) => a.localeCompare(b, "fr"));
    return { tone: "bg-amber-100 text-amber-800", chip: names.length > 1 ? `${names.length} cours manquants` : "1 cours manquant", detail: names.join(", ") };
  }
  return { tone: "bg-amber-100 text-amber-800", chip: "À valider par le titulaire", detail: `Titulaire : ${status.titular.name}` };
}

/** Publication des cotes : les classes d'une section, avec l'état de la période. */
export function GradePublicationClasses({ school, year, classes, subjects, place, onPlace, onReport, onPublish, onTitular, onValidate }: {
  school: School; year: SchoolYear; classes: StudyClass[]; subjects: StudySubject[]; place: PublicationPlace; onPlace: (place: PublicationPlace) => void;
  onReport: (classId: string) => void; onPublish: (classId: string) => void; onTitular: (classId: string) => void; onValidate: (classId: string) => void;
}) {
  const [statuses, setStatuses] = useState<Map<string, ClassPublicationStatus>>();
  const [error, setError] = useState("");
  const retry = useLoadRetry(Boolean(error), () => setError(""));
  const bySection = useMemo(() => {
    const open = classes.filter((item) => item.active !== false).map((item) => ({ item, section: studyClassSection(item, classes) }));
    return schoolSectionOrder.map((section) => ({ section, items: open.filter((entry) => entry.section === section).map((entry) => entry.item) })).filter((group) => group.items.length);
  }, [classes]);
  const group = bySection.find((item) => item.section === place.section) ?? bySection[0];
  const classIds = group?.items.map((item) => item.id).join("\n") ?? "";
  const archived = year.status !== "active";

  useEffect(() => {
    if (!classIds) return undefined;
    let active = true;
    setStatuses(undefined);
    loadClassesStatus({ schoolId: school.id, schoolYearId: year.id, slot: place.slot, classIds: classIds.split("\n") })
      .then((value) => { if (active) setStatuses(new Map(value.classes.map((item) => [item.id, item]))); })
      .catch((cause: unknown) => { if (active) setError(loadErrorMessage(cause)); });
    return () => { active = false; };
  }, [school.id, year.id, place.slot, classIds, retry.token]);

  if (!group) return <p>Aucune classe opérationnelle disponible.</p>;
  return <div className="grid gap-3">
    <ErrorNotice error={error} onRetry={retry.retry} load="L'état des classes n'a pas pu être chargé" />
    {bySection.length > 1 && <ButtonBar className="equal-row" role="group" aria-label="Section">{bySection.map(({ section }) => <button key={section} type="button" aria-pressed={section === group.section} className={section === group.section ? "primary-button" : "secondary-button"} onClick={() => onPlace({ ...place, section })}>{section}</button>)}</ButtonBar>}
    <label className="grid gap-1 text-sm font-semibold">Période<select className="input font-normal" value={place.slot} onChange={(event) => onPlace({ ...place, slot: event.target.value as EditableGradingSlot })}>{editableGradingSlots.map((item) => <option key={item} value={item}>{gradingSlotLabels[item]}</option>)}</select></label>
    {archived && <Notice tone="wait">Année archivée : consultation uniquement.</Notice>}
    <div className="grid gap-3 sm:grid-cols-2">{group.items.map((item) => {
      const status = statuses?.get(item.id);
      const state = status && classState(status, subjects);
      const published = status?.publication;
      return <article key={item.id} className="grid min-w-0 content-between gap-3 rounded border border-slate-200 bg-white p-4">
        <div className="grid min-w-0 gap-1">
          <h3 className="break-words font-bold">{item.name}</h3>
          {item.option && <p className="text-sm text-slate-600">Option : {schoolOptionDisplayName(school, item.option)}</p>}
          <div className="grid min-h-14 content-start gap-1">{state ? <><span className={`w-fit max-w-full rounded px-2 py-0.5 text-xs font-bold ${state.tone}`}>{state.chip}</span><p className="text-xs text-slate-500">{state.detail}</p></> : !error && !statuses && <LoadingSkeleton label="Chargement de l'état de la classe…" shape="line" />}</div>
          {published && <p className="text-xs text-slate-500">Publié{published.publishedByName ? ` par ${published.publishedByName}${published.publishedByFunction ? `, ${published.publishedByFunction}` : ""}` : ""} {dateHourText(published.publishedAt, school.timeZone)}</p>}
        </div>
        <div className="grid gap-2">
          {/* Les boutons arrivent avec l'état de la classe, à leur taille définitive (25/12/2026) ; leur place est gardée. */}
          {!statuses && !error ? <div className="h-10" aria-hidden /> : <ButtonBar className={status && !status.titular ? "flex gap-2" : "button-pair"}><button type="button" className="secondary-button" onClick={() => onReport(item.id)}>Voir la fiche</button>{status && !status.titular && !status.validated
            ? <button type="button" className="primary-button" disabled={archived} onClick={() => onValidate(item.id)}>Valider</button>
            : <button type="button" className="primary-button" disabled={!status?.validated || archived} onClick={() => onPublish(item.id)}>Publier</button>}
          {status && !status.titular && <button type="button" className="secondary-button" disabled={archived} onClick={() => onTitular(item.id)}>Désigner le titulaire</button>}</ButtonBar>}
        </div>
      </article>;
    })}</div>
  </div>;
}

/** Désigner le titulaire d'une classe qui n'en a pas. */
export function TitularChoice({ school, year, schoolClass, onCancel, onDone }: { school: School; year: SchoolYear; schoolClass: { id: string; name: string }; onCancel: () => void; onDone: () => void }) {
  const [candidates, setCandidates] = useState<Array<{ id: string; name: string }>>();
  const [teacherId, setTeacherId] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const retry = useLoadRetry(Boolean(loadError), () => setLoadError(""));
  useEffect(() => {
    let active = true;
    loadTitularCandidates({ schoolId: school.id, schoolYearId: year.id, classId: schoolClass.id }).then((value) => { if (active) setCandidates(value.candidates); })
      .catch((cause: unknown) => { if (active) setLoadError(loadErrorMessage(cause)); });
    return () => { active = false; };
  }, [school.id, year.id, schoolClass.id, retry.token]);
  async function save() {
    if (busy || !teacherId) return;
    setBusy(true); setError("");
    try { await designateTitular({ schoolId: school.id, schoolYearId: year.id, classId: schoolClass.id, teacherId }); onDone(); }
    catch (cause) { setError(userFacingError(cause, "Désignation impossible.")); setBusy(false); }
  }
  return <div className="grid gap-4">
    <ErrorNotice error={loadError} onRetry={retry.retry} load="Les enseignants de la classe n'ont pas pu être chargés" /><ErrorNotice error={error} />
    <GradeNotice tone="warning" title="Cette classe n'a pas de titulaire.">Dès qu'un titulaire est désigné, lui seul valide les cotes.</GradeNotice>
    <section className="grid gap-2 rounded border border-slate-200 bg-white p-3 text-sm">
      <h3 className="break-words font-bold">{schoolClass.name}</h3>
      {!candidates ? !loadError && <LoadingSkeleton label="Chargement des enseignants de la classe…" shape="rows" count={1} />
        : candidates.length ? <><ChoiceList label="Titulaire" placeholder="Choisir parmi les enseignants de la classe" value={teacherId} options={candidates.map((item) => ({ value: item.id, label: item.name }))} onChange={setTeacherId} /><p className="text-xs text-slate-500">Seuls les enseignants qui ont un cours dans cette classe sont proposés.</p></>
        : <p className="text-slate-600">Aucun enseignant n'a encore de cours dans cette classe. Faites d'abord les affectations.</p>}
    </section>
    <ButtonBar className="button-pair"><button type="button" className="secondary-button" onClick={onCancel}>Annuler</button><button type="button" className="primary-button" disabled={busy || !teacherId} onClick={() => void save()}><ButtonLoading busy={busy} label="Enregistrement du titulaire…" shortLabel="Enregistrement…">{"Désigner le titulaire"}</ButtonLoading></button></ButtonBar>
  </div>;
}
