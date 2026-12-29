// « Réunions » (F2) : Administrateur et Secrétaire pour toute l'école ; Directeur des études, Préfet, Directeur primaire et Directrice
// maternelle, chacun pour ses sections (maquettes acceptées par Pacifique, 15 et 29/12/2026).
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { AdminDrawer } from "../../components/ui/AdminDrawer";
import { ButtonBar } from "../../components/ui/ButtonBar";
import { ButtonLoading } from "../../components/ui/ButtonLoading";
import { BackLevel, useDrawerLevel } from "../../components/ui/drawerLevel";
import { ErrorNotice } from "../../components/ui/ErrorNotice";
import type { MenuToolTrigger } from "../../components/ui/MenuFamilies";
import { Notice } from "../../components/ui/Notice";
import { LoadingSkeleton } from "../../components/ui/Skeleton";
import { cancelMeetingRequest, requestDirectionMeetings, requestMeetingCourses, saveMeetingRequest, type DirectionMeeting, type DirectionMeetings, type MeetingInput } from "../../services/staffMeetings";
import type { School } from "../../types";
import { espacesInsecables } from "../../utils/espacesInsecables";
import { MeetingForm } from "./MeetingForm";
import { MeetingMark } from "./MeetingMark";
import { audienceText, meetingTrace } from "./meetingView";
import { MeetingWhen } from "./MeetingWhen";

/** Réunion changée par l'autre pendant la saisie, ou liste des enseignants plus à jour. */
const needsReload = (error: unknown) => ["stale-card", "not-found", "failed-precondition"].includes(String((error as { code?: unknown } | null)?.code));
const TWO_BUTTONS = { gridTemplateColumns: "repeat(2, minmax(max-content, 1fr))" };
type CardProps = { meeting: DirectionMeeting; busy: boolean; timeZone?: string; onEdit: () => void; onCancelMeeting: () => void };

function MeetingTraces({ meeting, timeZone }: Pick<CardProps, "meeting" | "timeZone">) {
  const traces = [meetingTrace("Créée", meeting.createdBy, meeting.createdAt, timeZone), meetingTrace("Modifiée", meeting.updatedBy, meeting.updatedAt, timeZone), meetingTrace("Annulée", meeting.cancelledBy, meeting.cancelledAt, timeZone)].filter(Boolean);
  return <div className="min-w-0 break-words border-t border-slate-200 pt-2 text-xs text-slate-600">{traces.map((text) => <p key={text} data-meeting-trace>{text}</p>)}</div>;
}
/** « Modifier » et « Annuler la réunion », avec sa confirmation. Annuler n'efface jamais la réunion. */
function MeetingActions({ meeting, busy, onEdit, onCancelMeeting }: CardProps) {
  const [confirming, setConfirming] = useState(false);
  if (confirming) return <div className="grid gap-2" data-meeting-confirm><BackLevel close={() => setConfirming(false)} />
    <p className="sans-coupure font-semibold">{espacesInsecables(`Annuler la réunion « ${meeting.title} » ? Les enseignants seront prévenus et elle restera visible.`)}</p>
    <ButtonBar className="grid gap-2" style={TWO_BUTTONS}>
      <button type="button" className="secondary-button justify-center px-2" disabled={busy} onClick={() => setConfirming(false)}>Non</button>
      <button type="button" className="inline-flex items-center justify-center rounded bg-red-700 px-2 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={onCancelMeeting}><ButtonLoading busy={busy} label="Annulation…" shortLabel="Annulation…">Annuler la réunion</ButtonLoading></button>
    </ButtonBar>
  </div>;
  if (!meeting.canEdit) return meeting.over || meeting.status === "cancelled" ? null : <p className="sans-coupure text-xs text-slate-600">Lecture seule : cette réunion touche aussi une section qui n'est pas dans votre compte.</p>;
  return <ButtonBar className="grid gap-2" style={TWO_BUTTONS}>
    <button type="button" className="secondary-button justify-center px-2" onClick={onEdit}>Modifier</button>
    <button type="button" className="secondary-button justify-center px-2" onClick={() => setConfirming(true)}>Annuler la réunion</button>
  </ButtonBar>;
}

function MeetingCard({ onOpen, ...props }: CardProps & { onOpen: () => void }) {
  const { meeting } = props, quiet = meeting.over || meeting.status === "cancelled";
  return <article className={`grid min-w-0 content-start gap-2 rounded border border-slate-300 p-3 text-sm sm:p-4 ${quiet ? "bg-slate-100 text-slate-600" : "bg-white text-ink"}`} data-meeting-card={meeting.id}>
    <div className="flex min-w-0 items-start justify-between gap-2"><h3 className="min-w-0">{meeting.title}</h3><MeetingMark meeting={meeting} /></div>
    <MeetingWhen meeting={meeting} />
    <p data-texte-non className="break-words text-slate-600">{audienceText(meeting)}</p>
    <button type="button" className="secondary-button w-full justify-center" onClick={onOpen}>Voir le détail</button>
    <MeetingActions {...props} />
    <MeetingTraces {...props} />
  </article>;
}

/** Détail : la même réunion, avec la liste des enseignants invités pour qui peut la modifier. */
function MeetingDetail({ people, onBack, ...props }: CardProps & { people: DirectionMeetings["people"]; onBack: () => void }) {
  const { meeting } = props, invited = people.filter((person) => meeting.teacherUserIds?.includes(person.userId));
  useDrawerLevel({ back: onBack });
  return <article className="mx-auto grid w-full min-w-0 max-w-2xl gap-4 text-sm text-ink" data-meeting-detail>
    <div className="flex min-w-0 items-start justify-between gap-2"><h3 className="min-w-0">{meeting.title}</h3><MeetingMark meeting={meeting} /></div>
    <MeetingWhen meeting={meeting} />
    <p data-texte-non className="break-words text-slate-600">{audienceText(meeting)}</p>
    {invited.length > 0 && <section className="min-w-0 rounded border border-slate-300 p-3"><h3>Enseignants invités ({invited.length})</h3>
      <ul className="mt-2 grid min-w-0 gap-x-6 sm:grid-cols-2">{invited.map((person) => <li key={person.userId} className="min-w-0 break-words border-t border-slate-100 py-2"><b className="block">{person.name}</b>{person.sections.length > 0 && <span className="text-slate-600">{person.sections.join(", ")}</span>}</li>)}</ul></section>}
    <MeetingActions {...props} />
    <MeetingTraces {...props} />
  </article>;
}

type Tab = "new" | "list";
const TABS: { key: Tab; label: string }[] = [{ key: "new", label: "Nouvelle réunion" }, { key: "list", label: "Réunions" }];
/** Au téléphone, les deux onglets restent à 50/50 dès 320, même en gras (comme « Vacances et congés »). */
const TAB_ROOM = { "--bar-room": "-0.25rem" } as CSSProperties;
type Shown = { id: string; as: "detail" | "edit" } | null;

export function StaffMeetingsDrawer({ school, onClose }: { school: School; onClose: () => void }) {
  const [view, setView] = useState<DirectionMeetings | null>(null);
  const [tab, setTab] = useState<Tab>("list");
  const [shown, setShown] = useState<Shown>(null);
  /** Change après chaque enregistrement ou retour : formulaire vide la fois suivante. */
  const [draft, setDraft] = useState(0);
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

  const current = shown ? view?.meetings.find((item) => item.id === shown.id) : undefined;
  const show = (next: Shown) => { setError(null); setShown(next); };
  const choose = (next: Tab) => { setError(null); setTab(next); };
  async function run(key: string, action: () => Promise<unknown>, done: () => void) {
    setBusy(key); setError(null);
    try { await action(); done(); await load(); }
    catch (failure) {
      setError(failure);
      // L'autre personne vient de changer cette réunion : rien n'est écrasé, elle est relue et le message reste affiché.
      if (needsReload(failure)) { const next = await load(); if (shown?.as === "edit" && next && !next.meetings.some((item) => item.id === shown.id && item.canEdit)) setShown(null); }
    } finally { setBusy(""); }
  }
  const save = (input: MeetingInput, meeting?: DirectionMeeting) => void run("save", () => saveMeetingRequest({ schoolId: school.id, ...input, ...(meeting ? { id: meeting.id, version: meeting.version } : {}) }),
    () => { setShown(null); setTab("list"); if (!meeting) setDraft((count) => count + 1); });
  const cancel = (meeting: DirectionMeeting) => void run(`cancel:${meeting.id}`, () => cancelMeetingRequest({ schoolId: school.id, id: meeting.id, version: meeting.version }), () => undefined);
  const courses = (meeting?: DirectionMeeting) => (input: Omit<MeetingInput, "title" | "place">) => requestMeetingCourses({ schoolId: school.id, ...input, ...(meeting ? { id: meeting.id, version: meeting.version } : {}) });
  const actions = (meeting: DirectionMeeting) => ({ meeting, timeZone: school.timeZone, busy: busy === `cancel:${meeting.id}`, onEdit: () => show({ id: meeting.id, as: "edit" }), onCancelMeeting: () => cancel(meeting) });

  const upcoming = view?.meetings.filter((item) => !item.over) ?? [], over = view?.meetings.filter((item) => item.over) ?? [];
  const cards = (items: DirectionMeeting[]) => <div className="grid min-w-0 gap-3 md:grid-cols-2 lg:grid-cols-3">{items.map((item) => <MeetingCard key={`${item.id}:${item.version}`} {...actions(item)} onOpen={() => show({ id: item.id, as: "detail" })} />)}</div>;
  const canAdd = Boolean(view?.sections.length), listed = !current && tab === "list";
  // Petits onglets, comme « Vacances et congés » : sous le titre, au-dessus du formulaire.
  const tabs = canAdd && !current && <div className="-my-3 sm:max-w-sm"><ButtonBar role="tablist" aria-label="Réunions" className="grid grid-cols-2 !gap-0" data-meeting-tabs>
    {TABS.map((item) => <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} style={TAB_ROOM} disabled={busy === "save"} onClick={() => choose(item.key)}
      className={`-mb-px min-h-11 min-w-0 border-b-[3px] px-1 py-2 text-center text-sm ${tab === item.key ? "border-ink font-bold text-ink" : "border-transparent text-slate-600"}`}>{item.label}</button>)}
  </ButtonBar></div>;
  return <AdminDrawer title={!current ? "Réunions" : shown?.as === "edit" ? "Modifier la réunion" : "Détail de la réunion"} width="full" onClose={onClose} closeLabel="Fermer les réunions" toolbar={tabs || undefined}>
    {!view ? loadError ? <ErrorNotice error={loadError} load="Les réunions n'ont pas pu être chargées" onRetry={load} /> : <LoadingSkeleton label="Chargement des réunions…" shape="cards" count={3} /> : <>
      {current && shown?.as === "edit" && <MeetingForm key={`${current.id}:${current.version}`} meeting={current} view={view} busy={busy === "save"} error={error} onCancel={() => show(null)} onChange={() => setError(null)} onCourses={courses(current)} onSave={(input) => save(input, current)} />}
      {current && shown?.as === "detail" && <><ErrorNotice error={error} /><MeetingDetail key={`${current.id}:${current.version}`} {...actions(current)} people={view.people} onBack={() => show(null)} /></>}
      {/* La saisie commencée est gardée quand on regarde l'autre onglet. */}
      {canAdd && <MeetingForm key={draft} view={view} hidden={Boolean(current) || tab !== "new"} busy={busy === "save"} error={current ? null : error} onCancel={() => { choose("list"); setDraft((count) => count + 1); }} onChange={() => setError(null)} onCourses={courses()} onSave={(input) => save(input)} />}
      {listed && <div className="grid min-w-0 gap-3" data-staff-meetings>
        {!canAdd && <Notice tone="info">Aucune section n'est attribuée à votre compte. Demandez à l'Administrateur de la régler.</Notice>}
        <ErrorNotice error={error} />
        {loadError ? <ErrorNotice error={loadError} load="Les réunions n'ont pas pu être rechargées" onRetry={load} /> : null}
        {upcoming.some((item) => item.status === "cancelled") && <p className="note-titre sans-coupure" data-meeting-note>{espacesInsecables("Une réunion annulée reste visible, avec la mention « Annulée ».")}</p>}
        {upcoming.length ? cards(upcoming) : <p className="text-sm text-slate-600">Aucune réunion prévue.</p>}
        {over.length > 0 && <button type="button" className="secondary-button w-full justify-center sm:w-auto sm:justify-self-start" aria-expanded={showOver} onClick={() => setShowOver(!showOver)}>{showOver ? "Cacher les réunions passées" : `Voir les réunions passées (${over.length})`}</button>}
        {showOver && over.length > 0 && cards(over)}
      </div>}
    </>}
  </AdminDrawer>;
}

export function StaffMeetingsEntry({ school, trigger }: { school: School; trigger: MenuToolTrigger }) {
  const [open, setOpen] = useState(false);
  return <>{trigger(() => setOpen(true))}{open && <StaffMeetingsDrawer school={school} onClose={() => setOpen(false)} />}</>;
}
