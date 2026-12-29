// « Réunions » (F2) : Directeur des études, Préfet, Directeur primaire et Directrice maternelle, chacun pour ses sections (maquettes R1 à R5).
import { useCallback, useEffect, useState } from "react";
import { dayText, hoursText, previousText } from "../../../api/_lib/meetingRules.js";
import { AdminDrawer } from "../../components/ui/AdminDrawer";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { BackLevel } from "../../components/ui/drawerLevel";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import type { MenuToolTrigger } from "../../components/ui/MenuFamilies";
import { Notice } from "../../components/ui/Notice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { cancelMeetingRequest, requestDirectionMeetings, saveMeetingRequest, type DirectionMeeting, type DirectionMeetings, type MeetingCourse, type MeetingInput } from "../../services/staffMeetings";
import type { School } from "../../types";
import { espacesInsecables } from "../../utils/espacesInsecables";
import { MeetingForm } from "./MeetingForm";
import { MeetingMark } from "./MeetingMark";
import { audienceText, meetingTrace } from "./meetingView";

/** Réunion changée par l'autre pendant la saisie, ou liste des enseignants plus à jour. */
const needsReload = (error: unknown) => ["stale-card", "not-found", "failed-precondition"].includes(String((error as { code?: unknown } | null)?.code));

function MeetingCard({ meeting, busy, timeZone, onEdit, onCancelMeeting }: { meeting: DirectionMeeting; busy: boolean; timeZone?: string; onEdit: () => void; onCancelMeeting: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const quiet = meeting.over || meeting.status === "cancelled", before = meeting.status === "cancelled" ? "" : previousText(meeting);
  const traces = [meetingTrace("Créée", meeting.createdBy, meeting.createdAt, timeZone), meetingTrace("Modifiée", meeting.updatedBy, meeting.updatedAt, timeZone), meetingTrace("Annulée", meeting.cancelledBy, meeting.cancelledAt, timeZone)].filter(Boolean);
  return <article className={`grid min-w-0 content-start gap-2 rounded border border-slate-300 p-3 text-sm sm:p-4 ${quiet ? "bg-slate-100 text-slate-600" : "bg-white text-ink"}`} data-meeting-card={meeting.id}>
    <div className="flex min-w-0 items-start justify-between gap-2"><h3 className="min-w-0">{meeting.title}</h3><MeetingMark meeting={meeting} /></div>
    {/* Grille : la marque invisible de fin de texte (textesJustifies.css) ne fait pas une ligne vide sous l'heure. */}
    <p data-texte-non className="grid min-w-0 break-words"><b>{dayText(meeting.date)}</b><span className="block whitespace-nowrap" data-meeting-hour>{hoursText(meeting)}</span>{before && <span className="block text-slate-600">Avant : {before}</span>}</p>
    <p data-texte-non className="break-words text-slate-600">{meeting.place && <span className="block">{meeting.place}</span>}{audienceText(meeting)}</p>
    {confirming ? <div className="grid gap-2" data-meeting-confirm><BackLevel close={() => setConfirming(false)} />
      <p className="font-semibold text-ink">{espacesInsecables(`Annuler la réunion « ${meeting.title} » ? Les enseignants concernés seront prévenus.`)}</p>
      <ButtonBar className="grid grid-cols-2 gap-2">
        <button type="button" className="secondary-button justify-center" disabled={busy} onClick={() => setConfirming(false)}>Non</button>
        <button type="button" className="inline-flex items-center justify-center rounded bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={onCancelMeeting}><ButtonLoading busy={busy} label="Annulation…" shortLabel="Annulation…">Oui, annuler</ButtonLoading></button>
      </ButtonBar>
    </div> : meeting.canEdit ? <ButtonBar className="grid grid-cols-2 gap-2">
      <button type="button" className="secondary-button justify-center" aria-label="Annuler la réunion" onClick={() => setConfirming(true)}><span className="sm:hidden">Annuler</span><span className="hidden sm:inline">Annuler la réunion</span></button>
      <button type="button" className="primary-button justify-center" onClick={onEdit}>Modifier</button>
    </ButtonBar> : !quiet && <p className="text-xs text-slate-600">Lecture seule : cette réunion touche aussi une section qui n'est pas dans votre compte.</p>}
    <div className="min-w-0 break-words border-t border-slate-200 pt-2 text-xs text-slate-600">{traces.map((text) => <p key={text} data-meeting-trace>{text}</p>)}</div>
  </article>;
}

export function StaffMeetingsDrawer({ school, onClose }: { school: School; onClose: () => void }) {
  const [view, setView] = useState<DirectionMeetings | null>(null);
  const [form, setForm] = useState<{ id?: string } | null>(null);
  const [warning, setWarning] = useState<{ teachers: number; courses: MeetingCourse[] } | null>(null);
  const [showOver, setShowOver] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    setLoadError(null);
    try { const next = await requestDirectionMeetings(school.id); setView(next); return next; }
    catch (failure) { setLoadError(failure); return null; }
  }, [school.id]);
  useEffect(() => { void load(); }, [load]);

  const editing = form?.id ? view?.meetings.find((item) => item.id === form.id) : undefined;
  const open = (next: { id?: string } | null) => { setError(null); setWarning(null); setForm(next); };
  async function run(key: string, action: () => Promise<boolean>) {
    setBusy(key); setError(null);
    try { if (await action()) { open(null); await load(); } }
    catch (failure) {
      setError(failure); setWarning(null);
      // L'autre personne vient de changer cette réunion : rien n'est écrasé, elle est relue et le message reste affiché.
      if (needsReload(failure)) { const next = await load(); if (form?.id && next && !next.meetings.some((item) => item.id === form.id && item.canEdit)) setForm(null); }
    } finally { setBusy(""); }
  }
  const save = (input: MeetingInput, confirmed: boolean) => void run("save", async () => {
    const result = await saveMeetingRequest({ schoolId: school.id, ...input, confirmed, ...(editing ? { id: editing.id, version: editing.version } : {}) });
    if (!result.saved) setWarning(result);
    return result.saved;
  });
  const cancel = (meeting: DirectionMeeting) => void run(`cancel:${meeting.id}`, async () => { await cancelMeetingRequest({ schoolId: school.id, id: meeting.id, version: meeting.version }); return true; });

  const upcoming = view?.meetings.filter((item) => !item.over) ?? [], over = view?.meetings.filter((item) => item.over) ?? [];
  const cards = (items: DirectionMeeting[]) => <div className="grid min-w-0 gap-3 md:grid-cols-2 lg:grid-cols-3">{items.map((item) => <MeetingCard key={`${item.id}:${item.version}`} meeting={item} timeZone={school.timeZone} busy={busy === `cancel:${item.id}`} onEdit={() => open({ id: item.id })} onCancelMeeting={() => cancel(item)} />)}</div>;
  return <AdminDrawer title={form ? (form.id ? "Modifier la réunion" : "Ajouter une réunion") : "Réunions"} width="full" onClose={onClose} closeLabel="Fermer les réunions">
    {!view ? loadError ? <ErrorNotice error={loadError} load="Les réunions n'ont pas pu être chargées" onRetry={load} /> : <LoadingSkeleton label="Chargement des réunions…" shape="cards" count={3} />
      : form ? <MeetingForm key={`${form.id}:${editing?.version}`} meeting={editing} view={view} busy={busy === "save"} error={error} warning={warning} onCancel={() => open(null)} onChange={() => { setWarning(null); setError(null); }} onSave={save} />
      : <div className="grid min-w-0 gap-3" data-staff-meetings>
        {view.sections.length > 0 ? <button type="button" className="primary-button w-full justify-center sm:w-auto sm:justify-self-start" onClick={() => open({})}>+ Ajouter une réunion</button>
          : <Notice tone="info">Aucune section n'est attribuée à votre compte. Demandez à l'Administrateur de la régler.</Notice>}
        <ErrorNotice error={error} />
        {loadError ? <ErrorNotice error={loadError} load="Les réunions n'ont pas pu être rechargées" onRetry={load} /> : null}
        {upcoming.length ? cards(upcoming) : <p className="text-sm text-slate-600">Aucune réunion prévue.</p>}
        {upcoming.some((item) => item.status === "cancelled") && <Notice tone="info">{espacesInsecables("Une réunion annulée reste visible, avec la mention « Annulée », pour que les enseignants soient au courant.")}</Notice>}
        {over.length > 0 && <button type="button" className="secondary-button w-full justify-center sm:w-auto sm:justify-self-start" aria-expanded={showOver} onClick={() => setShowOver(!showOver)}>{showOver ? "Cacher les réunions passées" : `Voir les réunions passées (${over.length})`}</button>}
        {showOver && over.length > 0 && cards(over)}
      </div>}
  </AdminDrawer>;
}

export function StaffMeetingsEntry({ school, trigger }: { school: School; trigger: MenuToolTrigger }) {
  const [open, setOpen] = useState(false);
  return <>{trigger(() => setOpen(true))}{open && <StaffMeetingsDrawer school={school} onClose={() => setOpen(false)} />}</>;
}
