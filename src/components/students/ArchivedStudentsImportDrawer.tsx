import { countLabel, isPluralCount, plural } from "../../utils/plural";
import { useEffect, useRef, useState } from "react";
import { AdminDrawer } from "../ui";
import { requestArchivedStudentsImport, type AnnualDecision, type AnnualDecisionGroup, type AnnualClassSummaryRow, type AnnualRosterStudent, type ArchivedStudentsImportStatus } from "../../services/provisioning";
import { annualExitReason } from "../../utils/studentYearTransition.js";
import { loadFirestoreYearData } from "../../services/firestoreData";
import type { AppData, AppUser, School, SchoolYear } from "../../types";
import { orderSchoolYears } from "../../utils/schoolYears";
import { userFacingError } from "../../utils/userFacingError";
import { ErrorNotice } from "../ui/ErrorNotice";
import { withoutRealtimeCollections } from "../../utils/realtimeManagedCollections";
import { useLoadRetry } from "../../hooks/useLoadRetry";
import { confirmationMatches } from "../../../api/_lib/confirmationPhrase.js";
import { loadErrorMessage } from "../../utils/refreshErrors";
import { Notice } from "../ui/Notice";
import { traceLabel } from "./yearPassageTrace";
import { yearWithPassageProgress } from "../../utils/yearPassageCard";
import { YearPassageConsultation } from "./YearPassageConsultation";
import { Matricule } from "../ui/Matricule";
import "./passageExplication.css";
import { ButtonBar } from "../ui/ButtonBar";
export { traceLabel };

/** Phrase à saisir, identique au bouton final (1.74.0). */
const YEAR_PASSAGE_PHRASE = "CONFIRMER LE PASSAGE D'ANNÉE";

/** Étapes de l'écran, dans l'ordre de la maquette validée le 13/12. */
const STEPS = ["Redoublants", "Classes suivantes", "Résumé", "Confirmation"] as const;

/** 4ème Humanité qui ne redouble pas : en attente de l'Examen d'État, gardée dans l'ancienne année (aucun frais).
 * Jamais un élève déjà décidé (fin de scolarité confirmée, ou déjà réinscrit) : son sort ne change plus. */
export function pendingFinalistIds(status: ArchivedStudentsImportStatus | undefined, repeaters: Set<string>) {
  const finalists = status?.roster ? status.roster.filter((student) => student.terminal && !student.terminalDecision) : status?.finalists ?? [];
  return finalists.map((student) => student.id).filter((id) => !repeaters.has(id));
}

export function ArchivedStudentsImportDrawer({ open, onClose, user, data, school, year, updateData }: {
  open: boolean; onClose: () => void; user: AppUser; data: AppData; school: School; year: SchoolYear;
  updateData: (next: Partial<AppData>, options?: { persist?: boolean }) => void;
}) {
  const [sourceYearId, setSourceYearId] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [status, setStatus] = useState<ArchivedStudentsImportStatus>();
  const [error, setError] = useState("");
  const [errorLoad, setErrorLoad] = useState("");
  const errorLoadRetry = useLoadRetry(Boolean(errorLoad), () => setErrorLoad(""));
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [finished, setFinished] = useState(false);
  const [decisions, setDecisions] = useState<Record<string, AnnualDecision>>({});
  const [retained, setRetained] = useState<Set<string>>(new Set());
  const [repeaters, setRepeaters] = useState<Set<string>>(new Set());
  const [step, setStep] = useState(0);
  const [resumed, setResumed] = useState(false);
  // Réouverture (16/12/2026) : les données déjà lues restent affichées, mais aucun bouton n'agit avant la nouvelle
  // lecture du serveur (sinon « Reprendre » partait d'une étape et d'un repère périmés).
  const [refreshing, setRefreshing] = useState(false);
  const [view, setView] = useState<"passage" | "consult">("passage");
  const inFlight = useRef(false);
  const contextVersion = useRef(0);
  // Données déjà lues gardées entre deux ouvertures (16/12/2026) : pas de page vide, mise à jour discrète.
  const lastContext = useRef("");
  const statusRef = useRef(status);
  statusRef.current = status;
  // Étape 4 (1.74.0) : Secrétaire ET Administrateur ; le serveur vérifie de nouveau le rôle et le compte.
  const canImport = (user.role === "secretary" || user.role === "school_admin") && user.status === "active" && user.schoolId === school.id
    && year.status === "active" && school.activeSchoolYearId === year.id;
  const archivedYears = orderSchoolYears(data.schoolYears.filter((item) => item.schoolId === school.id && item.status === "archived" && item.id !== year.id));

  useEffect(() => {
    const version = ++contextVersion.current;
    const context = `${school.id}|${year.id}|${sourceYearId}|${canImport}`;
    // Les choix non enregistrés repartent de zéro à chaque ouverture, comme avant ; seule la lecture du serveur est gardée.
    setErrorLoad(""); setFinished(false); setDecisions({}); setRetained(new Set()); setRepeaters(new Set()); setStep(0); setResumed(false);
    if (context !== lastContext.current) { setStatus(undefined); statusRef.current = undefined; }
    lastContext.current = context;
    if (!open || !sourceYearId || !canImport) { setChecking(false); setRefreshing(false); return; }
    const known = statusRef.current;
    if (known?.decisionsLocked) { setDecisions(known.decisions ?? {}); setRetained(new Set(known.retainedStudentIds ?? [])); setRepeaters(new Set(known.repeaterStudentIds ?? [])); }
    setChecking(!known); setRefreshing(Boolean(known));
    void requestArchivedStudentsImport({ schoolId: school.id, schoolYearId: year.id, sourceYearId, mode: "inspect" })
      .then((next) => {
        if (version !== contextVersion.current) return;
        setStatus(next);
        // Import déjà commencé : les décisions enregistrées s'appliquent et ne changent plus.
        if (next.decisionsLocked) { setDecisions(next.decisions ?? {}); setRetained(new Set(next.retainedStudentIds ?? [])); setRepeaters(new Set(next.repeaterStudentIds ?? [])); }
      })
      .catch((caught) => { if (version === contextVersion.current) setErrorLoad(loadErrorMessage(caught)); })
      .finally(() => { if (version === contextVersion.current) { setChecking(false); setRefreshing(false); } });
    return () => { contextVersion.current += 1; };
  }, [canImport, open, school.id, sourceYearId, year.id, errorLoadRetry.token]);

  // Carte de l'Accueil : l'année déjà chargée suit ce que dit le serveur (commencé, confirmé, terminé). Rien n'est écrit ni relu.
  useEffect(() => {
    if (!open || !status) return;
    const current = data.schoolYears.find((item) => item.id === year.id);
    const next = current && yearWithPassageProgress(current, status);
    if (next && next !== current) updateData({ schoolYears: data.schoolYears.map((item) => item.id === next.id ? next : item) }, { persist: false });
  }, [data.schoolYears, open, status, updateData, year.id]);

  /** Reprise d'un passage en cours (commencé par le Secrétaire ou l'Administrateur) : ses choix reviennent tels quels. */
  function resumeDraft() {
    if (!status || checking || refreshing) return;
    setDecisions(status.decisions ?? {}); setRepeaters(new Set(status.repeaterStudentIds ?? [])); setRetained(new Set(status.retainedStudentIds ?? []));
    setStep(Math.min(STEPS.length - 1, Math.max(0, status.draft?.step ?? 0))); setResumed(true);
  }

  /** Chaque changement d'étape est enregistré et tracé au serveur (qui, quand, quelle étape).
   * `revision` : dernière étape lue par cet écran ; le serveur refuse si une autre personne a enregistré depuis. */
  async function saveStep(nextStep: number, values: { repeaters?: Set<string>; retained?: Set<string> } = {}) {
    if (status?.decisionsLocked) return true;
    const saved = await requestArchivedStudentsImport({ schoolId: school.id, schoolYearId: year.id, sourceYearId, mode: "save", step: nextStep, decisions,
      repeaterStudentIds: [...(values.repeaters ?? repeaters)], retainedStudentIds: [...(values.retained ?? retained)], revision: status?.revision });
    setStatus((current) => current ? { ...current, startedBy: saved.startedBy, history: saved.history, revision: saved.revision ?? current.revision } : current);
    return true;
  }

  async function goToStep(nextStep: number) {
    if (busy || checking || refreshing) return;
    const version = contextVersion.current;
    setError(""); setChecking(true);
    try {
      await saveStep(nextStep);
      if (version !== contextVersion.current) return;
      // Résumé par classe : recalculé par le serveur avec les décisions prises à l'étape « Classes suivantes ».
      if (step === 1 && nextStep === 2 && !status?.decisionsLocked) {
        const next = await requestArchivedStudentsImport({ schoolId: school.id, schoolYearId: year.id, sourceYearId, mode: "inspect", decisions, retainedStudentIds: [...retained], repeaterStudentIds: [...repeaters] });
        if (version !== contextVersion.current) return;
        showRecalculated(next);
      }
      setStep(nextStep);
    } catch (caught) { if (version === contextVersion.current) setError(userFacingError(caught, "Étape non enregistrée. Réessayez.")); }
    finally { if (version === contextVersion.current) setChecking(false); }
  }

  /** Nouveau calcul du serveur. Le repère reste celui de NOTRE dernier enregistrement : un choix fait entre-temps
   * par une autre personne sera donc bien refusé à l'étape suivante. */
  function showRecalculated(next: ArchivedStudentsImportStatus) {
    setStatus((current) => ({ ...next, roster: next.roster ?? current?.roster, startedBy: current?.startedBy ?? next.startedBy, history: current?.history ?? next.history, revision: current?.revision ?? next.revision }));
    setResumed(true);
  }

  /** Après l'étape Redoublants : le serveur recalcule les classes suivantes sans les redoublants. */
  async function continueAfterRepeaters() {
    if (!canImport || !sourceYearId || checking || refreshing || busy) return;
    if (status?.decisionsLocked) { setStep(1); return; }
    const version = contextVersion.current;
    const nextRetained = new Set(pendingFinalistIds(status, repeaters));
    setChecking(true); setError("");
    try {
      const next = await requestArchivedStudentsImport({ schoolId: school.id, schoolYearId: year.id, sourceYearId, mode: "inspect", retainedStudentIds: [...nextRetained], repeaterStudentIds: [...repeaters] });
      if (version !== contextVersion.current) return;
      await saveStep(1, { retained: nextRetained });
      if (version !== contextVersion.current) return;
      showRecalculated(next);
      setRetained(nextRetained); setStep(1);
    } catch (caught) {
      if (version === contextVersion.current) setError(userFacingError(caught, "Vérification du passage d'année impossible."));
    } finally { if (version === contextVersion.current) setChecking(false); }
  }

  async function importStudents() {
    if (!canImport || !confirmationMatches(confirmation, YEAR_PASSAGE_PHRASE) || !sourceYearId || checking || refreshing || inFlight.current || status?.complete || !status?.sourceCount || review.missing.length) return;
    inFlight.current = true; setBusy(true); setError("");
    const version = contextVersion.current;
    try {
      let next: ArchivedStudentsImportStatus;
      // Continuation requests perform actual bounded transactions; this is not
      // polling. A failed call stops here and can be resumed safely by the user.
      do {
        next = await requestArchivedStudentsImport({ schoolId: school.id, schoolYearId: year.id, sourceYearId, mode: "import", confirmation, decisions, retainedStudentIds: [...retained], repeaterStudentIds: [...repeaters], revision: status.revision });
        if (version !== contextVersion.current) return;
        setStatus(next);
      } while (!next.complete && next.remaining > 0);
      if (!next.complete) throw new Error("Passage d'année incomplet. Vous pouvez le reprendre sans doublon.");
      const refreshed = await loadFirestoreYearData(user, year.id);
      if (version !== contextVersion.current) return;
      if (!refreshed) throw new Error("Passage d'année terminé, mais actualisation des élèves indisponible. Rouvrez l'outil pour vérifier.");
      // Élèves, frais, paiements… : le temps réel seul les met à jour (une relecture en retard les effacerait).
      updateData(withoutRealtimeCollections(refreshed, user.role), { persist: false });
      setFinished(true);
    } catch (caught) {
      if (version === contextVersion.current) setError(userFacingError(caught, "Passage d'année interrompu. Vous pouvez le reprendre sans doublon."));
    } finally { inFlight.current = false; setBusy(false); }
  }

  function close() {
    if (inFlight.current) return;
    setConfirmation(""); setError(""); setFinished(false); setDecisions({}); setRetained(new Set()); setRepeaters(new Set()); setStep(0); setResumed(false); onClose();
  }
  const locked = Boolean(status?.decisionsLocked) || busy;
  const toggleRepeater = (id: string) => setRepeaters((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const review = summarize(status, decisions, retained, repeaters);
  const waitingResume = Boolean(status?.draft && !status.decisionsLocked && !resumed);
  const working = Boolean(status && !status.complete && status.sourceCount > 0 && !waitingResume);
  if (!open) return null;
  return <AdminDrawer title="Passage d'année" onClose={close} closeLabel="Fermer le passage d'année">
    <div className="grid min-w-0 gap-4">
      <ButtonBar className="grid grid-cols-2 gap-1 rounded border border-slate-200 p-1 text-sm" role="tablist" aria-label="Passage d'année">
        <button type="button" role="tab" aria-selected={view === "passage"} className={`rounded px-2 py-1.5 font-semibold ${view === "passage" ? "bg-blue-600 text-white" : "text-slate-700"}`} onClick={() => setView("passage")}>Faire le passage</button>
        <button type="button" role="tab" aria-selected={view === "consult"} className={`rounded px-2 py-1.5 font-semibold ${view === "consult" ? "bg-blue-600 text-white" : "text-slate-700"}`} onClick={() => setView("consult")} disabled={busy}>Consulter</button>
      </ButtonBar>
      {view === "consult" && <YearPassageConsultation school={school} years={data.schoolYears.filter((item) => item.schoolId === school.id)} />}
      {view === "passage" && <>
      <Notice tone="info" className="passage-explication-justifiee">Le passage d'année reprend les élèves éligibles, leurs fiches médicales et les configurations de frais et pédagogiques. Paiements, reçus, présences, notes, cotes, sanctions, messages et historiques restent dans leur année d'origine.</Notice>
      {!canImport ? <Notice tone="error" role="alert">Le passage d'année nécessite un Secrétaire ou un Administrateur actif et l'année active de son école. Les archives restent en lecture seule.</Notice>
        : archivedYears.length === 0 ? <p>Aucune année archivée disponible pour le passage d'année.</p>
          : <>
            <label className="grid gap-1 text-sm font-semibold">Année qui se termine
              <select className="input" value={sourceYearId} disabled={busy} onChange={(event) => { setSourceYearId(event.target.value); setConfirmation(""); }}>
                <option value="" disabled>Sélectionner une année</option>
                {archivedYears.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            {checking && <p role="status">Vérification des élèves et du passage d'année…</p>}
            {status && <PassageCards available={status.sourceCount} cards={passageCards(status, decisions, retained, repeaters)} />}
            {status && <CollectionCards status={status} />}
            {status?.status === "empty" && <p>Aucun élève dans l'année source archivée.</p>}
            {waitingResume && status && <div className="grid gap-2 rounded border border-amber-200 bg-amber-50 p-3 text-sm" role="status">
              <p>Passage d'année en cours par {traceLabel(status.startedBy)}.</p>
              {(status.history?.length ?? 0) > 1 && <p className="text-xs">Dernière étape enregistrée par {traceLabel(status.history?.at(-1))}.</p>}
              <button className="primary-button justify-center" type="button" disabled={checking || refreshing} onClick={resumeDraft}>Reprendre ce passage</button>
            </div>}
            {status?.complete && status.completedBy && <Notice tone="info" role="status">Passage d'année déjà fait par {traceLabel(status.completedBy)}. Il ne peut pas être refait.</Notice>}
            {working && <ol className="equal-row text-xs" aria-label="Étapes du passage d'année">
              {STEPS.map((label, index) => <li key={label} aria-current={index === step ? "step" : undefined} className={`rounded px-2 py-1 text-center ${index === step ? "bg-blue-600 font-semibold text-white" : index < step ? "bg-blue-100 text-blue-800" : "bg-slate-100 text-slate-600"}`}>{index + 1}. {label}</li>)}
            </ol>}
            {working && step === 0 && status && <AnnualRepeaters status={status} repeaters={repeaters} locked={locked} onToggle={toggleRepeater} decisions={decisions} retained={retained} />}
            {working && step === 1 && status && <AnnualDecisions status={status} decisions={decisions} locked={locked}
              onDecide={(key, value) => setDecisions((current) => ({ ...current, [key]: value }))} />}
            {working && step === 2 && status && <AnnualClassSummary rows={status.classSummary ?? []} />}
            {working && step >= 2 && <AnnualSummary review={review} />}
            {status?.complete || !working ? status?.complete && <p role="status" className="rounded bg-mint/10 p-3 text-sm">{finished ? `Passage d'année terminé : ${countLabel(status.promotedCount ?? status.importedCount ?? 0, "élève promu", "élèves promus")}, ${countLabel(status.repeatedCount ?? 0, "redoublant")}, ${countLabel(status.examPendingCount ?? status.terminalExitCount ?? 0, "élève")} en attente de l'Examen d'État, ${countLabel(status.schoolCycleExitCount ?? 0, "fin")} de cycle dans l'école, ${countLabel(status.skippedCount ?? 0, "élève non réimporté", "élèves non réimportés")}.` : `Passage d'année déjà fait vers ${year.name}.`}</p> : <>
              {(status?.status === "legacy-incomplete" || status?.status === "partial") && <p role="status">Passage d'année commencé mais pas terminé. La reprise garde les élèves déjà présents et leurs données.</p>}
              {step < STEPS.length - 1 && <ButtonBar className="grid grid-cols-2 gap-2">
                <button className="secondary-button justify-center px-3 disabled:opacity-50" type="button" disabled={step === 0 || busy || checking || refreshing} onClick={() => void goToStep(Math.max(0, step - 1))}>Retour</button>
                <button className="primary-button justify-center px-3 disabled:opacity-50" type="button" disabled={busy || checking || refreshing || (step === 1 && review.missing.length > 0)} onClick={() => { if (step === 0) void continueAfterRepeaters(); else void goToStep(step + 1); }}>Continuer</button>
              </ButtonBar>}
              {step === STEPS.length - 1 && <>
              <label className="grid min-w-0 gap-1 text-sm font-semibold">Phrase de confirmation
                <span className="break-words text-xs font-normal text-slate-600">Saisissez : {YEAR_PASSAGE_PHRASE}</span>
                {/* Deux lignes possibles : la phrase entière reste lisible même à 320 px. */}
                <textarea className="input min-h-0 resize-none whitespace-pre-wrap break-words leading-snug" rows={2} spellCheck={false} aria-label="Phrase de confirmation" placeholder="CONFIRMER LE PASSAGE D'ANNÉE" value={confirmation} disabled={busy || checking || refreshing}
                  onChange={(event) => setConfirmation(event.target.value.replace(/[\r\n]+/g, " "))}
                  onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />
              </label>
              <ButtonBar className="grid grid-cols-2 gap-2">
              <button className="secondary-button justify-center px-3 disabled:opacity-50" type="button" disabled={busy || checking || refreshing} onClick={() => void goToStep(step - 1)}>Annuler</button>
              <button className="primary-button justify-center px-3 disabled:opacity-50" type="button" aria-label="Confirmer le passage d'année" onClick={() => void importStudents()} disabled={busy || checking || refreshing || !status?.sourceCount || review.missing.length > 0 || !confirmationMatches(confirmation, YEAR_PASSAGE_PHRASE)}>
                {busy ? "En cours…" : "Confirmer"}
              </button>
              </ButtonBar>
              {busy && <p role="status" className="text-xs">Passage d'année en cours… {status?.phase ?? "préparation"}</p>}
              </>}
            </>}
          </>}
      <ErrorNotice error={errorLoad} onRetry={errorLoadRetry.retry} load="Le passage d'année n'a pas pu être chargé" /><ErrorNotice error={error} />
      </>}
    </div>
  </AdminDrawer>;
}

export type PassageCardCounts = { promoted: number; repeated: number; pending: number; departures: number; undecided: number; skipped: number };

/** Cartes du haut (1.75.0) : chaque élève disponible est dans UNE seule carte, donc leur somme = « Élèves disponibles ».
 * Calcul à partir de la liste complète (roster) et des choix en cours : redoublants cochés, décisions par classe. */
export function passageCards(status: ArchivedStudentsImportStatus, decisions: Record<string, AnnualDecision>, retained: Set<string>, repeaters: Set<string>): PassageCardCounts {
  // Fiches en double ou inactives : jamais reprises.
  const skipped = (status.skippedCount ?? 0) + Math.max(0, status.sourceCount - (status.uniqueCount ?? status.sourceCount));
  if (!status.roster) {
    const pending = status.examPendingCount ?? 0, departures = status.schoolCycleExitCount ?? 0;
    const others = Math.max(0, status.sourceCount - skipped - (status.promotedCount ?? 0) - (status.repeatedCount ?? 0) - pending - departures);
    return { promoted: (status.promotedCount ?? 0) + others, repeated: status.repeatedCount ?? 0, pending, departures, undecided: 0, skipped };
  }
  // 1.75.0 : une seule source pour les cartes ET la liste des élèves (même sort, même carte).
  const counts = { promoted: 0, repeated: 0, pending: 0, departures: 0, undecided: 0 };
  for (const outcome of rosterOutcomes(status, decisions, retained, repeaters).values()) {
    if (outcome === "repeated") counts.repeated += 1;
    else if (outcome === "pending") counts.pending += 1;
    else if (outcome === "completed" || outcome === "leave") counts.departures += 1;
    else if (outcome === "undecided") counts.undecided += 1;
    else if (outcome === "promoted" || outcome === "opened") counts.promoted += 1;
  }
  return { ...counts, skipped };
}

/** Sort de chaque élève de la liste, tel que le serveur l'appliquera avec les choix actuels.
 * Classe suivante absente SANS choix : le serveur ne fait passer personne et refuse la confirmation
 * (décision obligatoire) ; seul le « cycle non organisé » a un choix par défaut (quittent l'école). */
export type RosterOutcome = "completed" | "reenrolled" | "repeated" | "pending" | "leave" | "undecided" | "opened" | "promoted";
export function rosterOutcomes(status: ArchivedStudentsImportStatus, decisions: Record<string, AnnualDecision>, retained: Set<string>, repeaters: Set<string>) {
  const groupOf = new Map<string, AnnualDecisionGroup>();
  for (const group of status.groups ?? []) for (const member of group.students) groupOf.set(member.id, group);
  const outcomes = new Map<string, RosterOutcome>();
  for (const student of status.roster ?? []) {
    const group = groupOf.get(student.id), decision = group ? effectiveDecision(group, decisions) : undefined;
    outcomes.set(student.id, student.terminalDecision ? (student.terminalDecision === "completed" ? "completed" : "reenrolled")
      : repeaters.has(student.id) ? "repeated"
        : student.terminal ? "pending"
          : !group ? "promoted"
            : decision === "open" ? "opened"
              : decision === "leave" ? (retained.has(student.id) ? "promoted" : "leave")
                : "undecided");
  }
  return outcomes;
}

function PassageCards({ available, cards }: { available: number; cards: PassageCardCounts }) {
  return <div className="grid min-w-0 gap-2">
  <p className="text-sm font-semibold">Élèves disponibles : <strong data-available-count>{available}</strong></p>
  <div className="equal-row text-xs" aria-label="Répartition des élèves disponibles">
    <p className="rounded bg-green-50 p-2"><strong>{cards.promoted}</strong><br />{plural(cards.promoted, "promu", "promus")}</p>
    <p className="rounded bg-blue-50 p-2"><strong>{cards.repeated}</strong><br />{plural(cards.repeated, "redoublant", "redoublants")}</p>
    <p className="rounded bg-slate-100 p-2"><strong>{cards.pending}</strong><br />en attente de l'Examen d'État</p>
    <p className="rounded bg-amber-50 p-2"><strong>{cards.departures}</strong><br />{plural(cards.departures, "fin de cycle dans l'école", "fins de cycle dans l'école")}</p>
    {cards.undecided > 0 && <p className="rounded bg-red-50 p-2" data-card-undecided><strong>{cards.undecided}</strong><br />à confirmer : choisir la suite de la classe</p>}
    <p className="rounded bg-slate-100 p-2"><strong>{cards.skipped}</strong><br />{plural(cards.skipped, "non réimporté", "non réimportés")}</p>
  </div>
  </div>;
}

/** Avant la confirmation : ce qui SERA repris (déjà repris + à reprendre). Après : ce qui a été repris.
 * Avant 1.75.0, l'écran montrait « 0 types de frais » (rien encore copié) puis « 3 » (copiés à la confirmation). */
function CollectionCards({ status }: { status: ArchivedStudentsImportStatus }) {
  const counts = status.complete ? status.importedCollections : status.plannedCollections ?? status.importedCollections;
  const suffix = status.complete ? "" : " à reprendre";
  const card = (count: number, singular: string, pluralForm: string) => <p className="rounded border border-slate-200 p-2"><strong>{count}</strong><br />{plural(count, singular, pluralForm)}{suffix}</p>;
  return <div className="equal-row text-xs" aria-label="Données annuelles reconduites">
    {card(counts?.studentMedicalRecords ?? 0, "fiche médicale", "fiches médicales")}
    {card(counts?.feeTypes ?? 0, "type de frais", "types de frais")}
    {card(counts?.pedagogicalAssignments ?? 0, "affectation", "affectations")}
    {card(counts?.timetableEntries ?? 0, "créneau d’horaire", "créneaux d’horaire")}
  </div>;
}

type Review = {
  promoted: number;
  repeated: number;
  pending: Array<{ id: string; name: string }>;
  departures: Array<{ id: string; name: string; className: string; reason: string }>;
  openedClasses: string[];
  withoutOption: Array<{ id: string; name: string }>;
  missing: AnnualDecisionGroup[];
};

const effectiveDecision = (group: AnnualDecisionGroup, decisions: Record<string, AnnualDecision>) => decisions[group.key] ?? group.defaultDecision;

/** Résumé avant confirmation, recalculé à chaque choix de la Secrétaire.
 * Le serveur refait le même calcul et refuse toute décision manquante.
 * 1.74.0 : plus de case « Garder ». Les 4ème Humanité qui ne redoublent pas sont en attente
 * de l'Examen d'État (gardées dans l'ancienne année, aucun frais) ; elles ne partent jamais ici. */
export function summarize(status: ArchivedStudentsImportStatus | undefined, decisions: Record<string, AnnualDecision>, retained: Set<string>, repeaters: Set<string> = new Set()): Review {
  const groups = (status?.groups ?? []).map((group) => ({ ...group, students: group.students.filter((student) => !repeaters.has(student.id)) })).filter((group) => group.students.length > 0);
  const serverOpened = groups.filter((group) => group.decision === "open").reduce((total, group) => total + group.students.length, 0);
  const opened = groups.filter((group) => effectiveDecision(group, decisions) === "open");
  // Le résumé n'est montré qu'après une vérification du serveur faite AVEC les redoublants : ses nombres les excluent déjà.
  const promoted = status?.roster ? passageCards(status, decisions, retained, repeaters).promoted
    : Math.max(0, (status?.promotedCount ?? 0) - serverOpened) + opened.reduce((total, group) => total + group.students.length, 0);
  const pending = (status?.roster ? status.roster.filter((student) => student.terminal && !student.terminalDecision) : status?.finalists ?? []).filter((student) => !repeaters.has(student.id));
  const finished = (status?.roster ?? []).filter((student) => student.terminalDecision === "completed").map((student) => ({ ...student, reason: annualExitReason("finalist").exitReasonDetails }));
  const departures = [...finished, ...groups.filter((group) => effectiveDecision(group, decisions) === "leave").flatMap((group) => group.students
    .filter((student) => !retained.has(student.id))
    .map((student) => ({ ...student, reason: annualExitReason(group.kind, group.section).exitReasonDetails })))];
  const openedClasses = [...new Set(opened.map((group) => `${group.targetClassName}${group.kind !== "missing-cycle" && group.option ? ` (option ${group.option})` : ""}`))];
  const withoutOption = [...(status?.withoutOption ?? []).filter((student) => !repeaters.has(student.id)), ...opened.filter((group) => group.sourceClassName === "8ème CTEB" && group.decision !== "open").flatMap((group) => group.students)];
  const missing = groups.filter((group) => !effectiveDecision(group, decisions) && group.students.some((student) => !retained.has(student.id)));
  return { promoted, repeated: status?.roster ? status.roster.filter((student) => !student.terminalDecision && repeaters.has(student.id)).length : repeaters.size, pending, departures, openedClasses, withoutOption, missing };
}

const KIND_LABELS: Record<AnnualDecisionGroup["kind"], string> = {
  "missing-class": "classe suivante non organisée",
  "missing-option": "option non organisée dans la classe suivante",
  "missing-cycle": "cycle non organisé dans l'école",
};

const PENDING_LABEL = "4ème Humanité : en attente des résultats de l'Examen d'État";
const normalizedSearch = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Phrase de la liste : la même décision que les cartes du haut. */
export function outcomeLabel(outcome: RosterOutcome, student: AnnualRosterStudent) {
  switch (outcome) {
    case "completed": return "Fin de scolarité déjà confirmée";
    case "reenrolled": return "Déjà réinscrit dans la nouvelle année";
    case "repeated": return `Redouble : reste en ${student.className}`;
    case "pending": return "En attente de l'Examen d'État";
    case "leave": return "Quitte l'école : suite non organisée dans l'école";
    case "undecided": return `À confirmer : ${student.nextClassName ?? "la classe suivante"} n'est pas organisée, choisir la suite de la classe à l'étape 2`;
    case "opened": return `Passe en ${student.nextClassName} (classe suivante ouverte)`;
    default: return `Passe en ${student.nextClassName}`;
  }
}

/** Étape « Redoublants » : tous passent en classe supérieure, sauf les élèves cochés.
 * Un redoublant garde sa classe, son option et sa sous-classe. Rien n'est coché au départ. */
export function AnnualRepeaters({ status, repeaters, locked, onToggle, decisions = {}, retained = new Set() }: {
  status: ArchivedStudentsImportStatus; repeaters: Set<string>; locked: boolean; onToggle: (id: string) => void;
  decisions?: Record<string, AnnualDecision>; retained?: Set<string>;
}) {
  const [search, setSearch] = useState("");
  const outcomes = rosterOutcomes(status, decisions, retained, repeaters);
  const roster = status.roster ?? [];
  const query = normalizedSearch(search);
  const shown = roster.filter((student) => !query || normalizedSearch(`${student.name} ${student.matricule} ${student.className}`).includes(query));
  const byClass = new Map<string, AnnualRosterStudent[]>();
  for (const student of shown) byClass.set(student.className, [...(byClass.get(student.className) ?? []), student]);
  return <div className="grid min-w-0 gap-3 text-sm" aria-label="Redoublants">
    <p className="font-semibold">Tous les élèves passent en classe supérieure, sauf :</p>
    <p className="text-xs text-slate-600">Cochez les redoublants. Un redoublant garde sa classe, son option et sa sous-classe. {countLabel(repeaters.size, "redoublant")} coché{isPluralCount(repeaters.size) ? "s" : ""}.</p>
    {status.decisionsLocked && <p role="status">Le passage d'année a déjà commencé : la liste des redoublants ne peut plus être modifiée.</p>}
    <input className="input" type="search" placeholder="Rechercher un élève (nom, matricule, classe)" aria-label="Rechercher un élève" value={search} onChange={(event) => setSearch(event.target.value)} />
    {roster.length === 0 && <p>Aucun élève à afficher.</p>}
    {roster.length > 0 && shown.length === 0 && <p>Aucun élève ne correspond à la recherche.</p>}
    {[...byClass].map(([className, students]) => <fieldset key={className} className="grid min-w-0 gap-1 rounded border border-slate-200 p-2">
      <legend className="px-1 font-semibold">{className} ({students.length})</legend>
      {students.map((student) => <label key={student.id} className="flex min-w-0 items-start gap-2 py-1">
        <input type="checkbox" className="mt-1" checked={!student.terminalDecision && repeaters.has(student.id)} disabled={locked || Boolean(student.terminalDecision)} onChange={() => onToggle(student.id)} />
        <span className="min-w-0 break-words">{student.name} <span className="text-xs text-slate-500"><Matricule value={student.matricule} />{student.option ? ` · ${student.option}` : ""}{student.subClassLabel ? ` · ${student.subClassLabel}` : ""}</span>
          <br /><span className="text-xs text-slate-600">{outcomeLabel(outcomes.get(student.id) ?? "promoted", student)}</span></span>
      </label>)}
    </fieldset>)}
  </div>;
}

export function AnnualDecisions({ status, decisions, locked, onDecide }: {
  status: ArchivedStudentsImportStatus; decisions: Record<string, AnnualDecision>; locked: boolean;
  onDecide: (key: string, value: AnnualDecision) => void;
}) {
  const groups = status.groups ?? [];
  const finalists = status.finalists ?? [];
  if (!groups.length && !finalists.length) return <p className="text-sm">Toutes les classes suivantes existent déjà. Rien à décider ici.</p>;
  return <div className="grid gap-3" aria-label="Décisions du passage d'année">
    {status.decisionsLocked && <p role="status" className="text-sm">Le passage d'année a déjà commencé : les décisions enregistrées s'appliquent et ne peuvent plus être modifiées.</p>}
    {groups.map((group) => {
      const decision = effectiveDecision(group, decisions);
      return <fieldset key={group.key} className="grid min-w-0 gap-2 rounded border border-amber-200 bg-amber-50 p-3 text-sm">
        <legend className="font-semibold">{group.sourceClassName}{group.option ? ` (option ${group.option})` : ""} → {group.targetClassName} : {KIND_LABELS[group.kind]}{group.kind === "missing-cycle" ? ` (${group.section})` : ""}</legend>
        <p>{countLabel(group.students.length, "élève")}. {group.kind === "missing-cycle" ? "Sans décision, les élèves quittent l'école." : "Décision obligatoire."}</p>
        <label className="flex items-center gap-2"><input type="radio" name={`decision-${group.key}`} checked={decision === "open"} disabled={locked || !group.canOpen} onChange={() => onDecide(group.key, "open")} />Ouvrir la classe suivante{group.kind === "missing-option" ? " (et son option)" : ""}</label>
        {!group.canOpen && group.openBlockedReason && <p className="text-xs">{group.openBlockedReason}</p>}
        <label className="flex items-center gap-2"><input type="radio" name={`decision-${group.key}`} checked={decision === "leave"} disabled={locked} onChange={() => onDecide(group.key, "leave")} />Les élèves quittent l'école</label>
        <ul className="grid gap-1">{group.students.map((student) => <li key={student.id} className="min-w-0 break-words">
          {student.name} <span className="text-xs text-slate-500"><Matricule value={student.matricule} /></span>
        </li>)}</ul>
      </fieldset>;
    })}
    {finalists.length > 0 && <div className="grid min-w-0 gap-2 rounded border border-slate-200 p-3 text-sm">
      <p className="font-semibold">{PENDING_LABEL} ({finalists.length})</p>
      <p className="text-xs text-slate-600">Ils restent dans l'ancienne année, sans aucun frais, et apparaissent dans « Élèves à placer » jusqu'aux résultats.</p>
      <ul className="grid gap-1">{finalists.map((student) => <li key={student.id} className="min-w-0 break-words">
        {student.name} <span className="text-xs text-slate-500"><Matricule value={student.matricule} /></span>
      </li>)}</ul>
    </div>}
  </div>;
}

/** Une phrase par classe de l'année qui se termine, comme l'écran e6 de la maquette. */
export function classSummarySentence(row: AnnualClassSummaryRow) {
  const parts: string[] = [];
  if (row.pending) parts.push(`${row.pending} en attente de l'Examen d'État`);
  if (row.promoted) {
    const target = row.targets.join(", ");
    parts.push(row.withoutOption ? `${row.promoted} ${isPluralCount(row.promoted) ? "passent" : "passe"} en ${target}, à placer dans une option`
      : `${row.promoted} ${isPluralCount(row.promoted) ? "passent" : "passe"} → ${target} (sous-classe à confirmer dans « Élèves à placer »)${row.opened ? " (classe suivante ouverte)" : ""}`);
  }
  if (row.repeated || row.promoted) parts.push(`${row.repeated} ${isPluralCount(row.repeated) ? "redoublent" : "redouble"}`);
  if (row.left) parts.push(`${row.left} ${isPluralCount(row.left) ? "quittent" : "quitte"} l'école`);
  if (row.kept) parts.push(`${row.kept} ${isPluralCount(row.kept) ? "restent" : "reste"} inchangé${isPluralCount(row.kept) ? "s" : ""}`);
  return `${row.label} : ${parts.join(", ")}`;
}

export function AnnualClassSummary({ rows }: { rows: AnnualClassSummaryRow[] }) {
  if (!rows.length) return null;
  const total = (field: "promoted" | "repeated" | "left" | "pending") => rows.reduce((sum, row) => sum + row[field], 0);
  return <div className="grid min-w-0 gap-2 text-sm" aria-label="Résumé par classe">
    <p className="font-semibold">Résumé par classe</p>
    <ul className="grid gap-1">{rows.map((row) => <li key={row.label} className="min-w-0 break-words rounded border border-slate-200 p-2">{classSummarySentence(row)}</li>)}</ul>
    <div className="equal-row text-xs" aria-label="Totaux du résumé par classe">
      <p className="rounded bg-green-50 p-2"><strong>{total("promoted")}</strong><br />{plural(total("promoted"), "passe", "passent")}</p>
      <p className="rounded bg-blue-50 p-2"><strong>{total("repeated")}</strong><br />{plural(total("repeated"), "redouble", "redoublent")}</p>
      <p className="rounded bg-amber-50 p-2"><strong>{total("left")}</strong><br />{plural(total("left"), "quitte", "quittent")} l'école</p>
      <p className="rounded bg-slate-100 p-2"><strong>{total("pending")}</strong><br />en attente</p>
    </div>
  </div>;
}

export function AnnualSummary({ review }: { review: Review }) {
  return <div className="grid min-w-0 gap-2 rounded border border-blue-100 bg-blue-50 p-3 text-sm" aria-label="Résumé avant confirmation">
    <p className="font-semibold">Résumé avant confirmation</p>
    <p><strong>{review.promoted}</strong> {isPluralCount(review.promoted) ? "élèves montent" : "élève monte"} dans la classe suivante.</p>
    <p><strong>{review.repeated}</strong> {isPluralCount(review.repeated) ? "redoublants restent dans leur classe, leur option et leur sous-classe" : "redoublant reste dans sa classe, son option et sa sous-classe"}.</p>
    {review.pending.length > 0 && <>
      <p>{PENDING_LABEL} ({review.pending.length}) : vers « Élèves à placer », sans frais.</p>
      <ul className="grid gap-1 text-xs">{review.pending.map((student) => <li key={student.id}>{student.name}</li>)}</ul>
    </>}
    {review.openedClasses.length > 0 && <p>Classes ouvertes : {review.openedClasses.join(", ")}.</p>}
    <p><strong>{review.departures.length}</strong> {isPluralCount(review.departures.length) ? "élèves archivés (quittent l'école)" : "élève archivé (quitte l'école)"}.</p>
    {review.departures.length > 0 && <ul className="grid gap-1 text-xs">{review.departures.map((student) => <li key={student.id}>{student.name} ({student.className}) : {student.reason}</li>)}</ul>}
    {review.withoutOption.length > 0 && <>
      <p>Élèves entrant en 1ère Humanité sans option ({review.withoutOption.length}) : vers « Élèves à placer ».</p>
      <ul className="grid gap-1 text-xs">{review.withoutOption.map((student) => <li key={student.id}>{student.name}</li>)}</ul>
    </>}
    {review.missing.length > 0 && <p role="alert" className="font-semibold text-red-700">Décision requise pour : {review.missing.map((group) => `${group.sourceClassName}${group.option ? ` (${group.option})` : ""} → ${group.targetClassName}`).join(", ")}.</p>}
  </div>;
}
