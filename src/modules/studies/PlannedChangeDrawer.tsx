import { useMemo, useState } from "react";
import { AdminDrawer, ButtonLoading } from "../../components/ui";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ModifiedBy } from "../../components/ui/ModifiedBy";
import { Notice } from "../../components/ui/Notice";
import { countLabel } from "../../utils/plural";
import { userFacingError } from "../../utils/userFacingError";
import { longDay, shortDay } from "../../../api/_lib/timetableChangeDates.js";
import { timetableChanges } from "./publishedChange";
import { Sentences } from "./Sentences";
import { cancelTimetableChange } from "./timetableChangeClient";
import type { SchedulePeriod, Timetable, TimetableEntry } from "./studyTypes";

/** « Changement prévu » : date, messages envoyés, annulation, et comment revenir en arrière après la date de départ. */
export function PlannedChangeDrawer({ base, planned, scope, baseEntries, entries, basePeriods, periods, canCancel, cancelError, onClose, onCancelled }: {
  base: Timetable; planned: readonly Timetable[]; scope: string;
  baseEntries: readonly TimetableEntry[]; entries: readonly TimetableEntry[];
  basePeriods: SchedulePeriod[]; periods: SchedulePeriod[]; canCancel: boolean; /** Une autre section compte sur ce changement. */ cancelError?: string | null; onClose: () => void; onCancelled: () => void;
}) {
  const [confirm, setConfirm] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const change = base.nextChange, sent = planned[0]?.changeNotices;
  const count = useMemo(() => timetableChanges({ before: baseEntries, after: entries, beforePeriods: basePeriods, afterPeriods: periods }).length, [baseEntries, entries, basePeriods, periods]);
  if (!change) return null;
  async function cancel() {
    setBusy(true); setError("");
    try { await cancelTimetableChange(base, change!.changeId); onCancelled(); }
    catch (cause) { setError(userFacingError(cause, "Le changement n’a pas pu être annulé. Réessayez.")); setConfirm(false); setBusy(false); }
  }
  const card = "grid min-w-0 gap-3 rounded border border-slate-200 bg-white p-3", text = "note-titre";
  return <><AdminDrawer title="Changement prévu" closeLabel="Fermer le changement prévu" onClose={onClose} locked={busy}
    footer={<ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center disabled:cursor-not-allowed disabled:opacity-50" disabled={!canCancel || Boolean(cancelError) || busy} onClick={() => setConfirm(true)}>Annuler le changement</button><button type="button" className="primary-button justify-center" disabled={busy} onClick={onClose}>Garder</button></ButtonBar>}>
    <div><h3>À partir du {longDay(change.effectiveFrom)}</h3><p className="note-titre">Version {change.version} · {scope} · {countLabel(count, "cours change", "cours changent")}</p>
      {planned[0]?.validatedBy && <ModifiedBy userId={planned[0].validatedBy} schoolId={base.schoolId} at={planned[0].validatedAt} verb="Publié" />}</div>
    {(error || cancelError) && <Notice tone={error ? "error" : "wait"} role={error ? "alert" : "status"}><Sentences text={error || cancelError || ""} /></Notice>}
    <div className={card}><h3>Messages envoyés</h3><p className={text}>{sent ? `${countLabel(sent.teachers, "enseignant")} et ${countLabel(sent.parents, "parent")} ont reçu le message dans Acadéa.` : "Les messages partent dans quelques minutes."}</p></div>
    <div className={card}><h3>Annuler avant le {shortDay(change.effectiveFrom)}</h3><p className={text}>L’horaire actuel (version {base.version}) reste en place. Les personnes déjà prévenues reçoivent un message&nbsp;: «&nbsp;Le changement d’horaire prévu le {shortDay(change.effectiveFrom)} est annulé.&nbsp;»</p></div>
    <div className={card}><h3>Revenir en arrière après le {shortDay(change.effectiveFrom)}</h3><p className={text}>Choisissez la version {base.version} dans la liste des versions, puis «&nbsp;Reprendre cet horaire&nbsp;». Acadéa refait les mêmes contrôles, avec une nouvelle date de départ. Aucune version n’est effacée.</p></div>
  </AdminDrawer>
    {confirm && <AdminDrawer title="Annuler ce changement&nbsp;?" closeLabel="Fermer" onClose={() => setConfirm(false)} locked={busy} footer={<ButtonBar className="grid grid-cols-2 gap-2"><button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setConfirm(false)}>Garder</button><button type="button" className="primary-button justify-center" disabled={busy} onClick={() => void cancel()}><ButtonLoading busy={busy} label="Annulation du changement…" shortLabel="Annulation…">Annuler le changement</ButtonLoading></button></ButtonBar>}><p className={text}>Le nouvel horaire ne commencera pas le {longDay(change.effectiveFrom)}. Les personnes déjà prévenues reçoivent un message.</p></AdminDrawer>}
  </>;
}
